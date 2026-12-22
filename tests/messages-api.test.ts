import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import {
  GET as getMessages,
  POST as postMessage,
} from "@/app/api/groups/[groupId]/messages/route";

// Mock permissions
vi.mock("@/lib/permissions", () => ({
  isGroupMember: vi.fn(),
}));

import { isGroupMember } from "@/lib/permissions";

// Mock DB
vi.mock("@/lib/db", () => {
  return {
    db: {
      insert: vi.fn(),
      select: vi.fn(),
    },
  };
});

import { db } from "@/lib/db";

describe("Group Messages API Routes (Bug 1 Fix)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUserA = {
    id: "user-uuid-a",
    clerkId: "clerk_user_a",
    name: "User Alice",
    email: "alice@example.com",
    avatarUrl: null,
  };

  const mockUserB = {
    id: "user-uuid-b",
    clerkId: "clerk_user_b",
    name: "User Bob",
    email: "bob@example.com",
    avatarUrl: null,
  };

  const mockGroup = {
    id: "group-uuid-1",
    name: "Distributed Systems",
    deletedAt: null,
  };

  describe("POST /api/groups/[groupId]/messages", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/messages",
        {
          method: "POST",
          body: JSON.stringify({ text: "Hello team!" }),
        }
      );

      const res = await postMessage(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 400 when message text is missing or empty", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUserA],
          }),
        }),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/messages",
        {
          method: "POST",
          body: JSON.stringify({ text: "   " }),
        }
      );

      const res = await postMessage(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("text is required");
    });

    it("returns 403 when caller is not a member of the group", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUserA],
          }),
        }),
      } as any);
      vi.mocked(isGroupMember).mockResolvedValue(false);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/messages",
        {
          method: "POST",
          body: JSON.stringify({ text: "Unauthorized message" }),
        }
      );

      const res = await postMessage(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });
      expect(res.status).toBe(403);
    });

    it("successfully creates and returns a message when sender is a member", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // auth user lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserA],
              }),
            }),
          } as any;
        }
        // group existence lookup
        return {
          from: () => ({
            where: () => ({
              limit: async () => [mockGroup],
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const insertedMsg = {
        id: "msg-uuid-1",
        groupId: "group-uuid-1",
        senderId: mockUserA.id,
        text: "Hello everyone, did we finish Chapter 2?",
        createdAt: new Date(),
      };

      vi.mocked(db.insert).mockReturnValue({
        values: () => ({
          returning: async () => [insertedMsg],
        }),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/messages",
        {
          method: "POST",
          body: JSON.stringify({
            text: "Hello everyone, did we finish Chapter 2?",
          }),
        }
      );

      const res = await postMessage(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.message.text).toBe(
        "Hello everyone, did we finish Chapter 2?"
      );
      expect(json.message.senderName).toBe("User Alice");
    });
  });

  describe("GET /api/groups/[groupId]/messages (Multi-User Visibility)", () => {
    it("allows User B in the same group to see User A's sent message", async () => {
      // Authenticate as User B
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_b" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // auth user lookup for User B
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserB],
              }),
            }),
          } as any;
        }
        // messages list joined with users
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: async () => [
                    {
                      id: "msg-uuid-1",
                      groupId: "group-uuid-1",
                      senderId: mockUserA.id,
                      senderName: mockUserA.name,
                      senderAvatar: null,
                      text: "Hello everyone, did we finish Chapter 2?",
                      createdAt: new Date("2026-09-25T12:00:00Z"),
                    },
                  ],
                }),
              }),
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/messages",
        {
          method: "GET",
        }
      );

      const res = await getMessages(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.messages).toHaveLength(1);
      expect(json.messages[0].senderName).toBe("User Alice");
      expect(json.messages[0].text).toBe(
        "Hello everyone, did we finish Chapter 2?"
      );
    });
  });
});
