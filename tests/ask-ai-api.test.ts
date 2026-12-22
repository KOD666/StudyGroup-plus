import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { isGroupMember } from "@/lib/permissions";
import { db } from "@/lib/db";
import { POST as askAiPost } from "@/app/api/groups/[groupId]/ask-ai/route";

vi.mock("@/lib/permissions", () => ({
  isGroupMember: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
  },
}));

vi.mock("@/lib/groq", () => ({
  streamGroqCompletion: vi.fn(),
}));

import { streamGroqCompletion } from "@/lib/groq";

describe("Ask AI Study Assistant API (/api/groups/[groupId]/ask-ai)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "user-123",
    clerkId: "clerk_123",
    name: "Arya Patel",
  };

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/ask-ai",
      {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", content: "Hi" }] }),
      }
    );

    const res = await askAiPost(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 403 when user is not a lounge member", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(false);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/ask-ai",
      {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", content: "Hi" }] }),
      }
    );

    const res = await askAiPost(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(403);
  });

  it("returns 400 when messages array is missing or empty", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/ask-ai",
      {
        method: "POST",
        body: JSON.stringify({ messages: [] }),
      }
    );

    const res = await askAiPost(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns friendly error when Groq returns 429 rate limit", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    vi.mocked(streamGroqCompletion).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "rate limit" }), { status: 429 })
    );

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/ask-ai",
      {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", content: "Explain BFS" }],
        }),
      }
    );

    const res = await askAiPost(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(429);
    const data = await res.json();
    expect(data.error).toContain("busy with high demand");
  });
});
