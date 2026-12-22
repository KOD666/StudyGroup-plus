import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  consumeLoungeAiDailyQuota,
  dailyCapExceededResponse,
} from "@/lib/exam-prep/challenges/daily-cap";
import { MAX_BULLET_LENGTH } from "@/lib/exam-prep/grader/constants";
import { jsonError } from "../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MULTIPART_OVERHEAD_BYTES = 65_536;
const GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

const ALLOWED_AUDIO_MIME_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/wave": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

/**
 * Transcribes short dictated audio clips via Groq Whisper for exam-prep modes.
 */
export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId } = await params;
  const trimmedGroupId = groupId?.trim();
  if (!trimmedGroupId) {
    return jsonError("Bad Request: Missing groupId parameter", 400);
  }

  const userId = authResult.context.userId;

  try {
    if (!(await isGroupMember(userId, trimmedGroupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rateLimit = await checkRateLimit(`exam_transcribe:${userId}`, {
      windowMs: 60_000,
      maxRequests: 20,
    });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const rawContentLength = req.headers.get("content-length");
    if (rawContentLength !== null && rawContentLength.trim() !== "") {
      const contentLength = Number(rawContentLength);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_AUDIO_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        return jsonError("Validation Error: Audio payload exceeds 5 MB limit", 413);
      }
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return jsonError("Bad Request: Invalid multipart/form-data payload", 400);
    }

    const entry = formData.get("audio");
    if (
      !entry ||
      typeof entry === "string" ||
      typeof (entry as Blob).arrayBuffer !== "function" ||
      typeof (entry as Blob).size !== "number"
    ) {
      return jsonError("Validation Error: audio file is required", 400);
    }

    const audioBlob = entry as Blob;
    if (audioBlob.size <= 0 || audioBlob.size > MAX_AUDIO_BYTES) {
      return jsonError(
        "Validation Error: audio file must be between 1 byte and 5 MB",
        400
      );
    }

    const rawType = typeof audioBlob.type === "string" ? audioBlob.type : "";
    const baseMime = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
    const ext = ALLOWED_AUDIO_MIME_EXT[baseMime];
    if (!ext) {
      return jsonError("Validation Error: Unsupported audio MIME type", 400);
    }

    const apiKey =
      process.env.GROQ_API_KEY?.trim() || process.env.LLM_API_KEY?.trim() || "";
    if (!apiKey) {
      return jsonError(
        "Server speech transcription is not configured. Use a browser supporting Web Speech API or type your answer.",
        503
      );
    }

    const quota = await consumeLoungeAiDailyQuota(trimmedGroupId);
    if (!quota.allowed) return dailyCapExceededResponse(quota.limit);

    const model =
      process.env.GROQ_WHISPER_MODEL?.trim() || "whisper-large-v3-turbo";
    const outboundForm = new FormData();
    const audioBytes = await audioBlob.arrayBuffer();
    outboundForm.append(
      "file",
      new Blob([audioBytes], { type: baseMime }),
      `audio.${ext}`
    );
    outboundForm.append("model", model);
    outboundForm.append("response_format", "json");
    outboundForm.append("language", "en");

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(GROQ_TRANSCRIBE_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: outboundForm,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return jsonError("Speech transcription service is temporarily unavailable.", 502);
    }

    if (!upstreamRes.ok) {
      if (upstreamRes.status === 429) {
        return jsonError(
          "Speech transcription is temporarily rate-limited. Please wait a moment and try again.",
          429
        );
      }
      return jsonError("Speech transcription service is temporarily unavailable.", 502);
    }

    let data: unknown;
    try {
      data = await upstreamRes.json();
    } catch {
      return jsonError(
        "Speech transcription service returned an invalid response.",
        502
      );
    }

    const rawText = (data as { text?: unknown } | null)?.text;
    if (typeof rawText !== "string") {
      return jsonError(
        "Speech transcription service returned an invalid response.",
        502
      );
    }

    const text = rawText.trim().slice(0, MAX_BULLET_LENGTH * 2);
    return NextResponse.json({ text, provider: "groq", model }, { status: 200 });
  } catch {
    return jsonError("Internal Server Error: Failed to transcribe audio", 500);
  }
}
