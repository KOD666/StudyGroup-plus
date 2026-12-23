import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { isGroupMember } from "@/lib/permissions";
import { db } from "@/lib/db";
import {
  POST as postLiveMessage,
  GET as getLiveMessages,
} from "@/app/api/groups/[groupId]/sessions/[sessionId]/messages/route";

vi.mock("@/lib/permissions", () => ({
  isGroupMember: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    insert: vi.fn(),
    select: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ success: true }),
  rateLimitExceededResponse: vi.fn(),
}));

describe("Live Session Messages API (/api/groups/[groupId]/sessions/[sessionId]/messages)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.select).mockReset();
    vi.mocked(db.insert).mockReset();
  });

  const mockUser = {
    id: "user-123",
    clerkId: "clerk_123",
    name: "Alice Scholar",
    email: "alice@example.com",
  };

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({ id: "msg-1", text: "Hello" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 403 when user is not a group member", async () => {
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
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({ id: "msg-1", text: "Hello" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });
    expect(res.status).toBe(403);
  });

  it("returns 400 when message id or text is missing or invalid", async () => {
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
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({ text: "Missing id" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });
    expect(res.status).toBe(400);
  });

  it("persists message with client id, server timestamp, and Clerk sender", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    // User query
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    // Session resolution query
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValueOnce({
            limit: vi.fn().mockResolvedValueOnce([{ id: "session-uuid-1" }]),
          }),
        }),
      }),
    } as any);

    // Insert query
    const savedRecord = {
      id: "client-msg-999",
      sessionId: "session-uuid-1",
      senderId: mockUser.id,
      senderName: mockUser.name,
      body: "Test persisted message",
      createdAt: new Date(),
    };

    vi.mocked(db.insert).mockReturnValueOnce({
      values: vi.fn().mockReturnValueOnce({
        onConflictDoNothing: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([savedRecord]),
        }),
      }),
    } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({
          id: "client-msg-999",
          text: "Test persisted message",
        }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.message.id).toBe("client-msg-999");
    expect(data.message.senderName).toBe("Alice Scholar");
  });

  it("fetches recent messages within replay window", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    // Session resolution
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValueOnce({
            limit: vi.fn().mockResolvedValueOnce([{ id: "session-uuid-1" }]),
          }),
        }),
      }),
    } as any);

    // Fetch messages query
    const mockDate = new Date();
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValueOnce({
            limit: vi.fn().mockResolvedValueOnce([
              {
                id: "msg-1",
                sessionId: "session-uuid-1",
                senderId: "user-123",
                senderName: "Alice Scholar",
                body: "Hello world",
                createdAt: mockDate,
              },
            ]),
          }),
        }),
      }),
    } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages"
    );
    const res = await getLiveMessages(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.messages).toHaveLength(1);
    expect(data.messages[0].id).toBe("msg-1");
    expect(data.messages[0].text).toBe("Hello world");
  });

  it("rejects ended explicit sessionId with 404 and filters by endedAt IS NULL", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    let capturedWhere: SQL | undefined;
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockImplementationOnce((clause: SQL) => {
          capturedWhere = clause;
          return {
            limit: vi.fn().mockResolvedValueOnce([]),
          };
        }),
      }),
    } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/00000000-0000-4000-8000-000000000099/messages",
      {
        method: "POST",
        body: JSON.stringify({ id: "msg-ended-1", text: "Hello" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({
        groupId: "grp-1",
        sessionId: "00000000-0000-4000-8000-000000000099",
      }),
    });

    expect(res.status).toBe(404);
    expect(capturedWhere).toBeDefined();
    const compiledSql = new PgDialect().sqlToQuery(capturedWhere!).sql;
    expect(compiledSql.toLowerCase()).toContain('"ended_at" is null');
  });

  it("returns 400 when sessionId is malformed (not 'active' or a valid UUID)", async () => {
    for (const method of ["POST", "GET"] as const) {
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
        "http://localhost:3000/api/groups/grp-1/sessions/not-a-uuid/messages",
        method === "POST"
          ? {
              method: "POST",
              body: JSON.stringify({ id: "msg-bad-sid", text: "Hello" }),
            }
          : undefined
      );

      const res =
        method === "POST"
          ? await postLiveMessage(req, {
              params: Promise.resolve({
                groupId: "grp-1",
                sessionId: "not-a-uuid",
              }),
            })
          : await getLiveMessages(req, {
              params: Promise.resolve({
                groupId: "grp-1",
                sessionId: "not-a-uuid",
              }),
            });

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Invalid sessionId");
    }
  });

  it("returns 400 when message id exceeds 128 chars or contains disallowed characters", async () => {
    for (const badId of ["a".repeat(129), "msg with spaces", "bad/id:1", "<script>"]) {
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
        "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
        {
          method: "POST",
          body: JSON.stringify({ id: badId, text: "Hello" }),
        }
      );

      const res = await postLiveMessage(req, {
        params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
      });
      expect(res.status).toBe(400);
    }
  });

  it("returns 409 Conflict when message id already exists for another session or sender", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    // Session resolution
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValueOnce({
            limit: vi.fn().mockResolvedValueOnce([{ id: "session-uuid-1" }]),
          }),
        }),
      }),
    } as any);

    // Insert conflicts -> returns []
    vi.mocked(db.insert).mockReturnValueOnce({
      values: vi.fn().mockReturnValueOnce({
        onConflictDoNothing: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    } as any);

    // Existing row lookup belongs to a different sender/session
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([
            {
              id: "colliding-id-1",
              sessionId: "other-session-uuid",
              senderId: "other-user-999",
              senderName: "Other User",
              body: "Original message",
              createdAt: new Date(),
            },
          ]),
        }),
      }),
    } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({ id: "colliding-id-1", text: "Hijack attempt" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });
    expect(res.status).toBe(409);
  });

  it("returns idempotent 200 with existing row when message id conflicts for same session and sender", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([mockUser]),
        }),
      }),
    } as any);
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);

    // Session resolution
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          orderBy: vi.fn().mockReturnValueOnce({
            limit: vi.fn().mockResolvedValueOnce([{ id: "session-uuid-1" }]),
          }),
        }),
      }),
    } as any);

    // Insert conflicts -> returns []
    vi.mocked(db.insert).mockReturnValueOnce({
      values: vi.fn().mockReturnValueOnce({
        onConflictDoNothing: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    } as any);

    const existingCreatedAt = new Date("2026-12-22T10:00:00.000Z");
    vi.mocked(db.select).mockReturnValueOnce({
      from: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          limit: vi.fn().mockResolvedValueOnce([
            {
              id: "idempotent-id-1",
              sessionId: "session-uuid-1",
              senderId: mockUser.id,
              senderName: mockUser.name,
              body: "Original text",
              createdAt: existingCreatedAt,
            },
          ]),
        }),
      }),
    } as any);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/grp-1/sessions/active/messages",
      {
        method: "POST",
        body: JSON.stringify({ id: "idempotent-id-1", text: "Retry text" }),
      }
    );

    const res = await postLiveMessage(req, {
      params: Promise.resolve({ groupId: "grp-1", sessionId: "active" }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.message.id).toBe("idempotent-id-1");
    expect(data.message.body).toBe("Original text");
  });
});
