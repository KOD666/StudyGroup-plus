import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { getConfiguredProviders } from "@/lib/ai/router";
import {
  LOUNGE_DAILY_AI_CAP,
  consumeLoungeAiDailyQuota,
  dailyCapExceededResponse,
} from "@/lib/exam-prep/challenges/daily-cap";
import {
  detectImageMimeType,
  extractImageText,
  SupportedImageMimeType,
} from "@/lib/ocr/extract-text";
import type { OcrImageResult } from "@/lib/ocr/types";

export const maxDuration = 60;

const MAX_IMAGES = 3;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // 4 MB (under Vercel 4.5 MB limit)

interface OcrRoutePage {
  index: number;
  text: string;
  source: OcrImageResult["source"];
  model?: string;
}

export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const userId = authResult.context.userId;
  const rateLimitResult = await checkRateLimit(`ocr:${userId}`, { windowMs: 60_000, maxRequests: 10 });
  if (!rateLimitResult.success) return rateLimitExceededResponse(rateLimitResult);

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Bad Request: Invalid multipart/form-data payload" }, { status: 400 });
  }

  const groupId = formData.get("groupId");
  if (!groupId || typeof groupId !== "string" || !groupId.trim()) {
    return NextResponse.json({ error: "Validation Error: groupId is required" }, { status: 400 });
  }

  const trimmedGroupId = groupId.trim();
  if (!(await isGroupMember(userId, trimmedGroupId))) {
    return NextResponse.json({ error: "Forbidden: Not a member of this study lounge" }, { status: 403 });
  }

  const rawEntries = formData.getAll("images");
  if (rawEntries.length === 0) {
    return NextResponse.json({ error: "Validation Error: At least one image is required" }, { status: 400 });
  }
  if (rawEntries.length > MAX_IMAGES) {
    return NextResponse.json({ error: `Validation Error: Maximum ${MAX_IMAGES} images allowed` }, { status: 400 });
  }

  const decodedImages: Array<{ bytes: Uint8Array; mimeType: SupportedImageMimeType }> = [];
  let totalBytes = 0;

  for (const entry of rawEntries) {
    if (typeof entry === "string" || typeof entry.arrayBuffer !== "function") {
      return NextResponse.json({ error: "Validation Error: Each images entry must be a file" }, { status: 400 });
    }
    if (entry.size <= 0) {
      return NextResponse.json({ error: "Validation Error: Image file cannot be empty" }, { status: 400 });
    }

    totalBytes += entry.size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return NextResponse.json({ error: "Validation Error: Total image size exceeds 4 MB limit" }, { status: 400 });
    }

    const bytes = new Uint8Array(await entry.arrayBuffer());
    const mimeType = detectImageMimeType(bytes);
    if (!mimeType) {
      return NextResponse.json({ error: "Validation Error: Unsupported or invalid image format" }, { status: 400 });
    }
    decodedImages.push({ bytes, mimeType });
  }

  const mode = formData.get("mode") === "local-only" ? "local-only" : "auto";
  const providers = getConfiguredProviders();
  if (mode !== "local-only" && (providers.gemini || providers.groq)) {
    const quota = await consumeLoungeAiDailyQuota(
      trimmedGroupId,
      LOUNGE_DAILY_AI_CAP,
      undefined,
      decodedImages.length
    );
    if (!quota.allowed) return dailyCapExceededResponse(quota.limit);
  }

  try {
    const pages: OcrRoutePage[] = [];
    for (let i = 0; i < decodedImages.length; i++) {
      const item = decodedImages[i];
      if (!item) continue;
      const result = await extractImageText(item.bytes, item.mimeType, { mode });
      const page: OcrRoutePage = { index: i, text: result.text, source: result.source };
      if (result.model !== undefined) page.model = result.model;
      pages.push(page);
    }

    const combinedText = pages.map((p) => p.text).filter((t) => t.length > 0).join("\n\n");
    return NextResponse.json({ pages, combinedText });
  } catch (err) {
    console.error("OCR processing failed:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal Server Error: Failed to process OCR" }, { status: 500 });
  }
}
