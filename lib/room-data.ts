/**
 * Pure helpers for parsing and verifying LiveKit WebRTC data-channel payloads.
 * Sender identity is derived exclusively from the authenticated LiveKit
 * RemoteParticipant metadata — never from spoofable fields inside the JSON payload.
 */

export interface LiveKitParticipantLike {
  identity?: string | null;
  name?: string | null;
}

export interface VerifiedDataChannelSender {
  senderId?: string;
  senderName: string;
  isSelf: boolean;
}

export interface ParsedInCallChatPacket {
  id: string;
  senderName: string;
  senderId?: string;
  text: string;
  time: string;
  isSelf: boolean;
}

export interface ParsedTranscriptPacket {
  id: string;
  speaker: string;
  text: string;
  time: string;
}

export interface ParsedRoomModePacket {
  mode: "quiet" | "discussion";
  actorId: string;
  actorName: string;
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function decodeJsonPayload(payload: Uint8Array): Record<string, unknown> | null {
  try {
    const text = new TextDecoder().decode(payload);
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Resolves sender identity exclusively from the LiveKit participant object.
 */
export function resolveDataChannelSender(
  participant?: LiveKitParticipantLike | null,
  currentUserId?: string,
  fallbackName = "Member"
): VerifiedDataChannelSender {
  const identity = nonEmptyString(participant?.identity);
  const name = nonEmptyString(participant?.name);
  return {
    senderId: identity,
    senderName: name ?? identity ?? fallbackName,
    isSelf: Boolean(currentUserId && identity && identity === currentUserId),
  };
}

/**
 * Parses an incoming `chat` data-channel packet while ignoring spoofable
 * `data.senderId` and `data.senderName` fields.
 */
export function parseInCallChatDataPacket(
  payload: Uint8Array,
  participant?: LiveKitParticipantLike | null,
  currentUserId?: string,
  options?: { requireId?: boolean; now?: Date }
): ParsedInCallChatPacket | null {
  const data = decodeJsonPayload(payload);
  if (!data || data.type !== "chat") return null;

  if (typeof data.text !== "string" || data.text.length === 0) return null;

  const id = nonEmptyString(data.id);
  if (options?.requireId && !id) return null;

  const now = options?.now ?? new Date();
  const timeStr =
    nonEmptyString(data.time) ??
    now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const { senderId, senderName, isSelf } = resolveDataChannelSender(
    participant,
    currentUserId,
    "Member"
  );

  return {
    id:
      id ??
      `incall-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    senderName,
    senderId,
    text: data.text,
    time: timeStr,
    isSelf,
  };
}

/**
 * Parses an incoming `transcript` data-channel packet while ignoring spoofable
 * `data.speaker` fields.
 */
export function parseTranscriptDataPacket(
  payload: Uint8Array,
  participant?: LiveKitParticipantLike | null,
  now = new Date()
): ParsedTranscriptPacket | null {
  const data = decodeJsonPayload(payload);
  if (!data || data.type !== "transcript") return null;
  if (typeof data.text !== "string" || data.text.length === 0) return null;

  const { senderName } = resolveDataChannelSender(
    participant,
    undefined,
    "Participant"
  );

  const timeStr =
    nonEmptyString(data.time) ??
    now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

  return {
    id:
      nonEmptyString(data.id) ??
      `transcript-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    speaker: senderName,
    text: data.text,
    time: timeStr,
  };
}

/**
 * Parses a `room_mode` packet and requires a verified LiveKit participant identity.
 */
export function parseRoomModeDataPacket(
  payload: Uint8Array,
  participant?: LiveKitParticipantLike | null
): ParsedRoomModePacket | null {
  const data = decodeJsonPayload(payload);
  if (!data || data.type !== "room_mode") return null;
  if (data.mode !== "quiet" && data.mode !== "discussion") return null;

  const { senderId, senderName } = resolveDataChannelSender(
    participant,
    undefined,
    "Participant"
  );
  if (!senderId) return null;

  return {
    mode: data.mode,
    actorId: senderId,
    actorName: senderName,
  };
}
