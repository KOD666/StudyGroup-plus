import { NextRequest, NextResponse } from "next/server";
import { eq, and, desc, isNull } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { sessions, assets, groups } from "@/models";
import { isGroupMember } from "@/lib/permissions";
import { generateRandomR2Key, putR2Blob } from "@/lib/r2";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";

const MAX_TRANSCRIPT_CHARS = 2_000_000;
const MAX_CHAT_MESSAGES = 2000;
const SAFE_SESSION_KEY_RE = /^(chat|transcripts)\/[a-zA-Z0-9._-]+$/;

interface CreateSessionRequest {
  roomName?: string;
  idempotencyKey?: string;
  startedAt?: string;
  endedAt?: string;
  chatMessages?: unknown[];
  chatR2Key?: string;
  transcriptText?: string;
  transcriptR2Key?: string;
  summary?: string;
  assetId?: string;
}

const errRes = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

function isSafeSessionKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    !key.includes("..") &&
    !key.includes("\\") &&
    SAFE_SESSION_KEY_RE.test(key)
  );
}

type SessionValidationResult =
  | { error: NextResponse; ok: false }
  | { ok: true; startedAt: Date; endedAt: Date; trimmedKey: string };

function validateSessionBody(body: CreateSessionRequest): SessionValidationResult {
  if (body.idempotencyKey !== undefined && typeof body.idempotencyKey !== "string") {
    return { ok: false, error: errRes("Validation Error: idempotencyKey must be a string", 400) };
  }

  const startedAt = body.startedAt ? new Date(body.startedAt) : new Date();
  const endedAt = body.endedAt ? new Date(body.endedAt) : new Date();
  if (isNaN(startedAt.getTime()) || isNaN(endedAt.getTime())) {
    return { ok: false, error: errRes("Validation Error: Invalid startedAt or endedAt date", 400) };
  }

  if (body.transcriptText !== undefined && (typeof body.transcriptText !== "string" || body.transcriptText.length > MAX_TRANSCRIPT_CHARS)) {
    return { ok: false, error: errRes(`Validation Error: transcriptText exceeds ${MAX_TRANSCRIPT_CHARS} characters`, 400) };
  }

  if (body.chatMessages !== undefined && (!Array.isArray(body.chatMessages) || body.chatMessages.length > MAX_CHAT_MESSAGES)) {
    return { ok: false, error: errRes(`Validation Error: chatMessages must be an array of at most ${MAX_CHAT_MESSAGES} items`, 400) };
  }

  if (body.chatR2Key != null && !isSafeSessionKey(body.chatR2Key)) {
    return { ok: false, error: errRes("Validation Error: Invalid chatR2Key", 400) };
  }
  if (body.transcriptR2Key != null && !isSafeSessionKey(body.transcriptR2Key)) {
    return { ok: false, error: errRes("Validation Error: Invalid transcriptR2Key", 400) };
  }

  const trimmedKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  return { ok: true, startedAt, endedAt, trimmedKey };
}

// GET /api/groups/[groupId]/sessions - List meeting sessions for a group
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId } = await params;
  if (!groupId) return errRes("Bad Request: Missing groupId parameter", 400);

  const currentUserId = authResult.context.userId;

  try {
    // 1. Permission check: Caller must be a member of the group
    const isMember = await isGroupMember(currentUserId, groupId);
    if (!isMember) {
      return errRes("Forbidden: You are not a member of this study group", 403);
    }

    // 2. Fetch sessions
    const sessionList = await db
      .select()
      .from(sessions)
      .where(eq(sessions.groupId, groupId))
      .orderBy(desc(sessions.startedAt));

    return NextResponse.json({ sessions: sessionList }, { status: 200 });
  } catch (error) {
    console.error("Failed to fetch sessions:", error);
    return errRes("Internal Server Error: Could not fetch sessions", 500);
  }
}

// POST /api/groups/[groupId]/sessions - Save meeting session with chat/transcript and summary (idempotent)
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const currentUserId = authResult.context.userId;
  const rateLimitResult = await checkRateLimit(`session_save:${currentUserId}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rateLimitResult.success) return rateLimitExceededResponse(rateLimitResult);

  const { groupId } = await params;
  if (!groupId) return errRes("Bad Request: Missing groupId parameter", 400);

  let body: CreateSessionRequest;
  try {
    body = await req.json();
  } catch {
    return errRes("Bad Request: Invalid JSON body", 400);
  }

  const validated = validateSessionBody(body);
  if (!validated.ok) return validated.error;
  const { startedAt, endedAt, trimmedKey } = validated;

  try {
    // 1. Permission check: Caller must be a member of the group
    const isMember = await isGroupMember(currentUserId, groupId);
    if (!isMember) {
      return errRes("Forbidden: You are not a member of this study group", 403);
    }

    // 2. Verify group exists and is not soft-deleted
    const [group] = await db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .where(and(eq(groups.id, groupId), isNull(groups.deletedAt)))
      .limit(1);

    if (!group) return errRes("Not Found: Study group not found", 404);

    // 3. Idempotency check: If an idempotencyKey was supplied, check if already recorded in this group
    if (trimmedKey) {
      const [existing] = await db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.groupId, groupId),
            eq(sessions.idempotencyKey, trimmedKey)
          )
        )
        .limit(1);

      if (existing) {
        return NextResponse.json(
          {
            session: existing,
            idempotent: true,
            message: "Session already recorded",
          },
          { status: 200 }
        );
      }
    }

    // Verify client-supplied assetId belongs to this group if provided
    let providedAssetId: string | null = null;
    if (body.assetId !== undefined && body.assetId !== null) {
      if (typeof body.assetId !== "string" || !body.assetId.trim()) {
        return errRes("Validation Error: Invalid assetId", 400);
      }
      const [ownedAsset] = await db
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.id, body.assetId.trim()),
            eq(assets.groupId, groupId),
            isNull(assets.deletedAt)
          )
        )
        .limit(1);

      if (!ownedAsset) {
        return errRes("Not Found: Asset does not belong to this study group", 404);
      }
      providedAssetId = ownedAsset.id;
    }

    // 4. Handle Chat Log Blob Storage (prefer server-generated key when saving payload)
    let chatKey: string | null = null;
    if (body.chatMessages && Array.isArray(body.chatMessages)) {
      chatKey = generateRandomR2Key("chat", ".json");
      await putR2Blob(
        chatKey,
        JSON.stringify(body.chatMessages, null, 2),
        "application/json"
      );
    } else if (body.chatR2Key) {
      chatKey = body.chatR2Key;
    }

    // 5. Handle Transcript Blob Storage (prefer server-generated key when saving payload)
    let transcriptKey: string | null = null;
    let transcriptSizeBytes = 0;
    if (body.transcriptText) {
      transcriptKey = generateRandomR2Key("transcripts", ".txt");
      transcriptSizeBytes = Buffer.byteLength(body.transcriptText, "utf-8");
      await putR2Blob(
        transcriptKey,
        body.transcriptText,
        "text/plain; charset=utf-8"
      );
    } else if (body.transcriptR2Key) {
      transcriptKey = body.transcriptR2Key;
    }

    // 6. Automatically register an Asset record in the group for the meeting notes / transcript
    let linkedAssetId: string | null = providedAssetId;
    if (transcriptKey || chatKey) {
      const primaryKey = transcriptKey || chatKey!;
      const title = `Meeting Session Notes (${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })})`;

      const [newAsset] = await db
        .insert(assets)
        .values({
          groupId,
          uploaderId: currentUserId,
          title,
          fileType: "transcript",
          sizeBytes: transcriptSizeBytes > 0 ? transcriptSizeBytes : 1024,
          r2Key: primaryKey,
          mimeType: transcriptKey
            ? "text/plain; charset=utf-8"
            : "application/json",
        })
        .returning({ id: assets.id });

      linkedAssetId = newAsset?.id ?? providedAssetId;
    }

    // 7. Insert session record
    const [sessionRecord] = await db
      .insert(sessions)
      .values({
        groupId,
        roomName: body.roomName || groupId,
        startedAt,
        endedAt,
        chatR2Key: chatKey,
        transcriptR2Key: transcriptKey,
        summary: body.summary || null,
        assetId: linkedAssetId,
        idempotencyKey: trimmedKey || null,
      })
      .returning();

    return NextResponse.json({ session: sessionRecord }, { status: 201 });
  } catch (error) {
    console.error("Failed to record session:", error);
    return errRes("Internal Server Error: Could not save session record", 500);
  }
}
