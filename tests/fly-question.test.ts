import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const sendData = vi.fn();
vi.mock("livekit-server-sdk", () => ({
  AccessToken: class {},
  ServerError: class extends Error {},
  DataPacket_Kind: { RELIABLE: 0 },
  RoomServiceClient: class {
    sendData = sendData;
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

const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/groups/grp-1/questions", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId: "grp-1" }) }
  );

const encode = (data: unknown) =>
  new TextEncoder().encode(JSON.stringify(data));

describe("POST /api/groups/[groupId]/questions", () => {
  beforeEach(() => {
    sendData.mockReset();
    vi.mocked(isGroupMember).mockResolvedValue(true);
    vi.mocked(checkRateLimit).mockResolvedValue({ success: true } as never);
  });

  it("rejects non-members without sending", async () => {
    vi.mocked(isGroupMember).mockResolvedValue(false);
    expect((await post({ text: "hi" })).status).toBe(403);
    expect(sendData).not.toHaveBeenCalled();
  });

  it("rate limits per user without sending", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ success: false } as never);
    expect((await post({ text: "hi" })).status).toBe(429);
    expect(checkRateLimit).toHaveBeenCalledWith(
      "fly_question:user-1",
      expect.anything()
    );
    expect(sendData).not.toHaveBeenCalled();
  });

  it("rejects empty, oversized and non-string text", async () => {
    for (const text of ["  ", "x".repeat(201), 5]) {
      expect((await post({ text })).status).toBe(400);
    }
    expect(sendData).not.toHaveBeenCalled();
  });

  it("sends to the group's room with server-derived identity", async () => {
    const res = await post({ text: " Why? ", askerName: "Mallory" });
    expect(res.status).toBe(201);
    const [room, bytes] = sendData.mock.calls[0] ?? [];
    expect(room).toBe("grp-1");
    expect(parseQuestionPacket(bytes)).toMatchObject({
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

  it("ignores packets published by a participant", () => {
    expect(parseQuestionPacket(encode(good), { identity: "u" })).toBeNull();
  });

  it("rejects malformed payloads", () => {
    expect(parseQuestionPacket(new TextEncoder().encode("{"))).toBeNull();
    for (const bad of [
      null,
      { ...good, type: "chat" },
      { ...good, id: "<x>" },
      { ...good, text: "x".repeat(201) },
      { ...good, askerName: 4 },
    ]) {
      expect(parseQuestionPacket(encode(bad))).toBeNull();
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
