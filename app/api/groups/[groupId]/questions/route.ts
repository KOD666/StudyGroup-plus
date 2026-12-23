import { NextRequest, NextResponse } from "next/server";
import { RoomServiceClient } from "livekit-server-sdk";
import { requireAuth } from "@/lib/auth";
import { getLiveKitConfig, toLiveKitHttpUrl } from "@/lib/livekit";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { QUESTION_MAX_LENGTH, QUESTION_RATE_LIMIT } from "@/lib/question-packet";
import { UUID_RE, fail } from "@/lib/study-api";
import { parseJsonObject } from "@/lib/utils";

// POST /api/groups/[groupId]/questions - relay a question to the lounge's live room
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { userId, user } = authResult.context;
  const { groupId } = await params;

  if (!UUID_RE.test(groupId)) return fail(400, "Invalid lounge id");

  const limit = await checkRateLimit(
    `fly_question:${userId}`,
    QUESTION_RATE_LIMIT
  );
  if (!limit.success) return rateLimitExceededResponse(limit);

  if (!(await isGroupMember(userId, groupId))) {
    return NextResponse.json(
      { error: "Forbidden: You are not a member of this study group" },
      { status: 403 }
    );
  }

  const body = await parseJsonObject<{ text?: unknown }>(req);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > QUESTION_MAX_LENGTH) {
    return NextResponse.json(
      { error: `Question must be 1 to ${QUESTION_MAX_LENGTH} characters` },
      { status: 400 }
    );
  }

  try {
    const { url, apiKey, apiSecret } = getLiveKitConfig();
    const packet = {
      type: "fly_question",
      id: crypto.randomUUID(),
      askerId: userId,
      askerName: user.name || "Member",
      text,
    };
    // Room name is the group id, and only members are ever issued a token for it.
    await new RoomServiceClient(
      toLiveKitHttpUrl(url),
      apiKey,
      apiSecret
    ).updateRoomMetadata(groupId, JSON.stringify(packet));
    return NextResponse.json({ id: packet.id }, { status: 201 });
  } catch (error) {
    console.error("Failed to send question to room:", error);
    return NextResponse.json(
      { error: "Could not send your question" },
      { status: 502 }
    );
  }
}
