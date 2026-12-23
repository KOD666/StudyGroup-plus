import { AccessToken, RoomServiceClient, ServerError } from "livekit-server-sdk";

// 15 minutes — limits window of stale tokens after membership revocation
export const LIVEKIT_TOKEN_TTL_SECONDS = 900;

export interface GenerateLiveKitTokenParams {
  roomName: string;
  identity: string;
  name?: string;
  metadata?: string;
  ttlSeconds?: number;
}

export function getLiveKitConfig() {
  const envUrl = process.env.LIVEKIT_URL?.trim();
  const envApiKey = process.env.LIVEKIT_API_KEY?.trim();
  const envApiSecret = process.env.LIVEKIT_API_SECRET?.trim();
  const nodeEnv = process.env.NODE_ENV;
  const allowDevFallback =
    nodeEnv === "development" || nodeEnv === "test";

  if (!envApiKey || !envApiSecret) {
    if (!allowDevFallback) {
      throw new Error(
        nodeEnv === "production"
          ? "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured in production"
          : "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured outside development/test"
      );
    }
  }

  if (!envUrl && !allowDevFallback) {
    throw new Error(
      nodeEnv === "production"
        ? "LIVEKIT_URL must be configured in production"
        : "LIVEKIT_URL must be configured outside development/test"
    );
  }

  const url = envUrl || "http://localhost:7880";
  const apiKey = envApiKey || "devkey";
  const apiSecret = envApiSecret || "secret";

  return { url, apiKey, apiSecret };
}

/**
 * Normalizes a LiveKit WebSocket URL (ws:// or wss://) to HTTP(S) for RoomServiceClient Twirp calls.
 */
export function toLiveKitHttpUrl(url: string): string {
  return url.replace(/^ws(s?):\/\//i, "http$1://");
}

/**
 * Creates a signed JWT AccessToken for a LiveKit room
 * Scoped to roomJoin, publishing audio/video, subscribing, and data-channel chat.
 */
export async function createLiveKitToken(
  params: GenerateLiveKitTokenParams
): Promise<string> {
  const { apiKey, apiSecret } = getLiveKitConfig();

  const token = new AccessToken(apiKey, apiSecret, {
    identity: params.identity,
    name: params.name,
    metadata: params.metadata,
    ttl: params.ttlSeconds ?? LIVEKIT_TOKEN_TTL_SECONDS,
  });

  token.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true, // Enables in-call chat over WebRTC data channels
  });

  return await token.toJwt();
}

function createRoomServiceClient(): RoomServiceClient {
  const { url, apiKey, apiSecret } = getLiveKitConfig();
  return new RoomServiceClient(toLiveKitHttpUrl(url), apiKey, apiSecret);
}

function handleRoomServiceError(
  message: string,
  details: Record<string, string>,
  error: unknown
): void {
  if (
    error instanceof ServerError &&
    (error.status === 404 || error.code === "not_found")
  ) {
    return;
  }

  const status = error instanceof ServerError ? error.status : undefined;
  const code =
    error instanceof ServerError
      ? error.code
      : error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code)
        : undefined;

  console.warn(message, {
    ...details,
    ...(status !== undefined ? { status } : {}),
    ...(code !== undefined ? { code } : {}),
  });
}

/**
 * Disconnects a participant from an active LiveKit room.
 * Tolerates missing rooms/participants (404 / not_found) and LiveKit outages so
 * membership removal in the database still succeeds.
 */
export async function removeLiveKitParticipant(
  roomName: string,
  identity: string
): Promise<void> {
  try {
    await createRoomServiceClient().removeParticipant(roomName, identity);
  } catch (error: unknown) {
    handleRoomServiceError(
      "Failed to disconnect participant from LiveKit room",
      { roomName, identity },
      error
    );
  }
}

/**
 * Deletes an active LiveKit room when a study group is deleted.
 * Tolerates missing rooms (404 / not_found) and LiveKit outages so
 * group deletion in the database still succeeds.
 */
export async function deleteLiveKitRoom(roomName: string): Promise<void> {
  try {
    await createRoomServiceClient().deleteRoom(roomName);
  } catch (error: unknown) {
    handleRoomServiceError(
      "Failed to delete LiveKit room",
      { roomName },
      error
    );
  }
}
