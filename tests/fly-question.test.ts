import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const updateRoomMetadata = vi.fn();
vi.mock("livekit-server-sdk", () => ({
  AccessToken: class {},
  ServerError: class extends Error {},
  RoomServiceClient: class {
    updateRoomMetadata = updateRoomMetadata;
  },
}));
vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn(async () => ({
    success: true,
    context: { userId: "user-1", user: { name: "Alice" } },
  })),
}));
vi.mock("@/lib/permissions", () => ({ isGroupMember: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn(),
  rateLimitExceededResponse: vi.fn(() => new Response(null, { status: 429 })),
}));

import { POST } from "@/app/api/groups/[groupId]/questions/route";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/ratelimit";
import { parseQuestionPacket } from "@/lib/question-packet";
import { magnifyScale } from "@/components/room/useDockMagnify";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";

const post = (body: unknown, groupId = GROUP_ID) =>
  POST(
    new NextRequest(`http://localhost/api/groups/${groupId}/questions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId }) }
  );

describe("POST /api/groups/[groupId]/questions", () => {
  beforeEach(() => {
    updateRoomMetadata.mockReset();
    vi.mocked(isGroupMember).mockResolvedValue(true);
    vi.mocked(checkRateLimit).mockResolvedValue({ success: true } as never);
  });

  it("rejects non-UUID lounge ids with 400", async () => {
    expect((await post({ text: "hi" }, "not-a-uuid")).status).toBe(400);
    expect(isGroupMember).not.toHaveBeenCalled();
    expect(updateRoomMetadata).not.toHaveBeenCalled();
  });

  it("rejects non-members without sending", async () => {
    vi.mocked(isGroupMember).mockResolvedValue(false);
    expect((await post({ text: "hi" })).status).toBe(403);
    expect(updateRoomMetadata).not.toHaveBeenCalled();
  });

  it("rate limits per user without sending", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ success: false } as never);
    expect((await post({ text: "hi" })).status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      "fly_question:user-1",
      expect.anything()
    );
    expect(updateRoomMetadata).not.toHaveBeenCalled();
  });

  it("rejects empty, oversized and non-string text", async () => {
    for (const text of ["  ", "x".repeat(201), 5]) {
      expect((await post({ text })).status).toBe(400);
    }
    expect(updateRoomMetadata).not.toHaveBeenCalled();
  });

  it("sends to the group's room with server-derived identity", async () => {
    const res = await post({ text: " Why? ", askerName: "Mallory" });
    expect(res.status).toBe(201);
    const [room, metadata] = updateRoomMetadata.mock.calls[0] ?? [];
    expect(room).toBe(GROUP_ID);
    expect(parseQuestionPacket(metadata)).toMatchObject({
      askerId: "user-1",
      askerName: "Alice",
      text: "Why?",
    });
  });
});

describe("parseQuestionPacket", () => {
  const good = {
    type: "fly_question",
    id: "a-1",
    askerId: "u",
    askerName: "Al",
    text: "Why?",
  };

  it("rejects malformed payloads", () => {
    expect(parseQuestionPacket("{")).toBeNull();
    for (const bad of [
      null,
      { ...good, type: "chat" },
      { ...good, id: "<x>" },
      { ...good, text: "x".repeat(201) },
      { ...good, askerName: 4 },
    ]) {
      expect(parseQuestionPacket(JSON.stringify(bad))).toBeNull();
    }
  });
});

describe("magnifyScale", () => {
  it("peaks under the pointer and is 1 out of reach", () => {
    expect(magnifyScale(0)).toBeCloseTo(1.3);
    expect(magnifyScale(-60)).toBeGreaterThan(1);
    expect(magnifyScale(500)).toBe(1);
  });
});
