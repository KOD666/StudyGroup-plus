import { generateSessionSummary } from "./summarize";
import { generateRandomR2Key, putR2Blob } from "@/lib/r2";
import { db } from "@/lib/db";
import { sessions, assets } from "@/models";
import { eq } from "drizzle-orm";

export interface ChatMessage {
  sender: string;
  text: string;
  timestamp: string;
}

export interface TranscriptSegment {
  speaker: string;
  text: string;
  timestamp: string;
}

export interface RoomSessionState {
  roomName: string;
  groupId: string;
  startedAt: Date;
  lastChatTimestamp: number;
  chatIdleThresholdMs: number;
  chatLog: ChatMessage[];
  transcriptSegments: TranscriptSegment[];
  isTranscribing: boolean;
  isFinalized: boolean;
}

export const DEFAULT_CHAT_IDLE_THRESHOLD_MS = 60 * 1000; // 60 seconds

/**
 * Creates an initial session state for a LiveKit room
 */
export function createRoomSessionState(
  roomName: string,
  groupId: string,
  options?: { chatIdleThresholdMs?: number; startedAt?: Date }
): RoomSessionState {
  const now = options?.startedAt ?? new Date();
  return {
    roomName,
    groupId,
    startedAt: now,
    lastChatTimestamp: now.getTime(),
    chatIdleThresholdMs:
      options?.chatIdleThresholdMs ?? DEFAULT_CHAT_IDLE_THRESHOLD_MS,
    chatLog: [],
    transcriptSegments: [],
    isTranscribing: false,
    isFinalized: false,
  };
}

/**
 * Checks if in-call chat has been idle beyond the threshold
 */
export function isChatIdle(
  state: RoomSessionState,
  currentTime = Date.now()
): boolean {
  return currentTime - state.lastChatTimestamp >= state.chatIdleThresholdMs;
}

/**
 * Processes an in-call text chat message received over the LiveKit data channel.
 * Updates lastChatTimestamp and updates transcription active state.
 */
export function handleInCallChatMessage(
  state: RoomSessionState,
  msg: { sender: string; text: string; timestamp?: string }
): void {
  const message: ChatMessage = {
    sender: msg.sender,
    text: msg.text,
    timestamp: msg.timestamp || new Date().toISOString(),
  };

  state.chatLog.push(message);
  state.lastChatTimestamp = Date.now();

  // Active chat resets transcription mode
  state.isTranscribing = false;
}

/**
 * Checks and updates transcription active status based on chat idle timer.
 */
export function checkChatIdleAndUpdateStatus(
  state: RoomSessionState,
  currentTime = Date.now()
): boolean {
  if (isChatIdle(state, currentTime)) {
    state.isTranscribing = true;
    return true;
  }
  return false;
}

/**
 * Records an incoming audio transcription segment (from WhisperLiveKit or speech stream)
 */
export function handleAudioTranscription(
  state: RoomSessionState,
  segment: { speaker: string; text: string; timestamp?: string }
): void {
  // Only append if transcription is active
  if (!state.isTranscribing) return;

  state.transcriptSegments.push({
    speaker: segment.speaker,
    text: segment.text,
    timestamp: segment.timestamp || new Date().toISOString(),
  });
}

/**
 * Finalizes the session exactly once when the last participant leaves the room.
 * Idempotently saves chat log and transcript to R2, generates an LLM summary,
 * creates an Asset record, and stores the session record in the database.
 */
export async function finalizeSession(
  state: RoomSessionState,
  uploaderUserId?: string
): Promise<{
  sessionId: string;
  summary: string;
  transcriptKey: string | null;
  chatKey: string | null;
} | null> {
  // Exactly-once safeguard
  if (state.isFinalized) {
    console.warn(
      `Session for room ${state.roomName} has already been finalized.`
    );
    return null;
  }
  state.isFinalized = true;

  const endedAt = new Date();
  const idempotencyKey = `session-${state.roomName}-${state.startedAt.getTime()}`;

  // 1. Check if session already recorded in DB
  const [existingSession] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.idempotencyKey, idempotencyKey))
    .limit(1);

  if (existingSession) {
    return {
      sessionId: existingSession.id,
      summary: existingSession.summary || "",
      transcriptKey: existingSession.transcriptR2Key,
      chatKey: existingSession.chatR2Key,
    };
  }

  // 2. Format transcript and in-call chat
  const fullTranscript = state.transcriptSegments
    .map((s) => `[${s.timestamp}] ${s.speaker}: ${s.text}`)
    .join("\n");

  let chatKey: string | null = null;
  if (state.chatLog.length > 0) {
    chatKey = generateRandomR2Key("chat", ".json");
    await putR2Blob(
      chatKey,
      JSON.stringify(state.chatLog, null, 2),
      "application/json"
    );
  }

  let transcriptKey: string | null = null;
  if (fullTranscript.trim().length > 0) {
    transcriptKey = generateRandomR2Key("transcripts", ".txt");
    await putR2Blob(transcriptKey, fullTranscript, "text/plain; charset=utf-8");
  }

  // 3. Generate summary via LLM API
  const summary = await generateSessionSummary({
    transcript: fullTranscript,
    chatLog: state.chatLog,
    groupName: state.roomName,
  });

  // 4. Create an Asset record in the group
  let linkedAssetId: string | null = null;
  if (transcriptKey || chatKey) {
    const primaryKey = transcriptKey || chatKey!;
    const title = `Recap & Transcript — ${state.startedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;

    const [newAsset] = await db
      .insert(assets)
      .values({
        groupId: state.groupId,
        uploaderId: uploaderUserId || state.groupId, // defaults to system/group identity
        title,
        fileType: "transcript",
        sizeBytes: Buffer.byteLength(fullTranscript || "[]", "utf-8"),
        r2Key: primaryKey,
        mimeType: transcriptKey
          ? "text/plain; charset=utf-8"
          : "application/json",
      })
      .returning({ id: assets.id });

    linkedAssetId = newAsset?.id ?? null;
  }

  // 5. Insert final session record
  const [createdSession] = await db
    .insert(sessions)
    .values({
      groupId: state.groupId,
      roomName: state.roomName,
      startedAt: state.startedAt,
      endedAt,
      chatR2Key: chatKey,
      transcriptR2Key: transcriptKey,
      summary,
      assetId: linkedAssetId,
      idempotencyKey,
    })
    .returning();

  if (!createdSession) {
    throw new Error("Failed to create session record in database");
  }

  return {
    sessionId: createdSession.id,
    summary,
    transcriptKey,
    chatKey,
  };
}
