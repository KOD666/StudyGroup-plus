/** "Question flies to the speaker" (H4): wire format shared by the API route and the room. */
export const QUESTION_MAX_LENGTH = 200;
export const QUESTION_RATE_LIMIT = { windowMs: 60 * 1000, maxRequests: 5 };
const MAX_PACKET_BYTES = 4096;

export interface FlyQuestion {
  id: string;
  askerId: string;
  askerName: string;
  text: string;
}

/**
 * Accepts only server-sent packets: LiveKit attaches a participant to anything a
 * client publishes, so a packet with one is a member bypassing the rate limit.
 */
export function parseQuestionPacket(
  payload: Uint8Array,
  participant?: unknown
): FlyQuestion | null {
  if (participant || payload.byteLength > MAX_PACKET_BYTES) return null;
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const { type, id, askerId, askerName, text } = data as Record<string, unknown>;
  if (type !== "fly_question") return null;
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) return null;
  if (typeof askerId !== "string" || !askerId || askerId.length > 128) return null;
  if (typeof askerName !== "string" || !askerName.trim()) return null;
  if (typeof text !== "string" || !text.trim()) return null;
  if (text.length > QUESTION_MAX_LENGTH) return null;
  return { id, askerId, askerName: askerName.slice(0, 80), text: text.trim() };
}
