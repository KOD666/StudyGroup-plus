import { NextRequest, NextResponse } from "next/server";
import { WebhookReceiver } from "livekit-server-sdk";
import { getLiveKitConfig } from "@/lib/livekit";
import { getGroupMembership } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { fail, UUID_RE } from "@/lib/study-api";
import { closeRoom, recordJoin, recordLeave } from "@/lib/study-data";

const MAX_BODY_CHARS = 64 * 1024;

const fromSeconds = (s: bigint | number | undefined) =>
  s ? new Date(Number(s) * 1000) : new Date();

// POST - LiveKit server events. Authenticated by the signed Authorization header, not Clerk.
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = await checkRateLimit(`livekit_webhook:${ip}`, {
    windowMs: 60_000,
    maxRequests: 600,
  });
  if (!limit.success) return rateLimitExceededResponse(limit);

  const body = await req.text();
  if (body.length > MAX_BODY_CHARS) return fail(413, "Payload too large");

  let event;
  try {
    const { apiKey, apiSecret } = getLiveKitConfig();
    event = await new WebhookReceiver(apiKey, apiSecret).receive(
      body,
      req.headers.get("authorization") ?? undefined
    );
  } catch {
    return fail(401, "Invalid signature");
  }

  // Token issuance uses roomName = lounge id and identity = user id.
  const groupId = event.room?.name ?? "";
  if (!UUID_RE.test(groupId)) return NextResponse.json({ ignored: true });

  if (event.event === "room_finished") {
    await closeRoom(groupId, fromSeconds(event.createdAt));
  } else if (event.event === "participant_joined" || event.event === "participant_left") {
    const participant = event.participant;
    const userId = participant?.identity ?? "";
    if (!participant?.sid || !UUID_RE.test(userId)) return NextResponse.json({ ignored: true });
    const connection = {
      groupId,
      userId,
      participantSid: participant.sid,
      joinedAt: fromSeconds(participant.joinedAt || event.createdAt),
    };
    // Members only. A removed member's open record is closed by room_finished.
    if (await getGroupMembership(userId, groupId)) {
      if (event.event === "participant_joined") await recordJoin(connection);
      else await recordLeave(connection, fromSeconds(event.createdAt));
    }
  }
  return NextResponse.json({ received: true });
}
