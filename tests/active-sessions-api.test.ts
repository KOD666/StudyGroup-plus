import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { GET as getActiveSession } from "@/app/api/groups/[groupId]/sessions/active/route";
import { POST as startSession } from "@/app/api/groups/[groupId]/sessions/start/route";
import { POST as endSession } from "@/app/api/groups/[groupId]/sessions/[sessionId]/end/route";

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
      update: vi.fn(),
    },
  };
});

import { db } from "@/lib/db";

describe("Active Session Lifecycle API Routes (Bug 3 Fix)", () => {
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

  describe("GET /api/groups/[groupId]/sessions/active", () => {
    it("returns active: false when no session is active", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserA],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [],
              }),
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/active"
      );
      const res = await getActiveSession(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.active).toBe(false);
      expect(json.session).toBeNull();
    });

    it("returns active: true with session details when meeting is in progress", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_b" } as any);
      const activeSessionRecord = {
        id: "session-uuid-1",
        groupId: "group-uuid-1",
        roomName: "group-uuid-1",
        startedAt: new Date(),
        endedAt: null,
      };

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserB],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [activeSessionRecord],
              }),
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/active"
      );
      const res = await getActiveSession(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.active).toBe(true);
      expect(json.session.id).toBe("session-uuid-1");
      expect(json.session.roomName).toBe("group-uuid-1");
    });
  });

  describe("POST /api/groups/[groupId]/sessions/start (Idempotency & Multi-User Join)", () => {
    it("creates a new session when none is active", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserA],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockGroup],
              }),
            }),
          } as any;
        }
        // no existing active session
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [],
              }),
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const newSessionRecord = {
        id: "session-new-1",
        groupId: "group-uuid-1",
        roomName: "group-uuid-1",
        startedAt: new Date(),
        endedAt: null,
      };

      vi.mocked(db.insert).mockReturnValue({
        values: () => ({
          returning: async () => [newSessionRecord],
        }),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/start",
        {
          method: "POST",
        }
      );

      const res = await startSession(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.isNew).toBe(true);
      expect(json.session.id).toBe("session-new-1");
    });

    it("idempotently joins existing active session when User B starts/joins", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_b" } as any);
      const existingSession = {
        id: "session-new-1",
        groupId: "group-uuid-1",
        roomName: "group-uuid-1",
        startedAt: new Date(),
        endedAt: null,
      };

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUserB],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockGroup],
              }),
            }),
          } as any;
        }
        // existing active session found
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [existingSession],
              }),
            }),
          }),
        } as any;
      });

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/start",
        {
          method: "POST",
        }
      );

      const res = await startSession(req, {
        params: Promise.resolve({ groupId: "group-uuid-1" }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.isNew).toBe(false);
      expect(json.session.id).toBe("session-new-1");
    });
  });

  describe("POST /api/groups/[groupId]/sessions/[sessionId]/end", () => {
    it("returns 400 when sessionId is not 'active' or a valid UUID", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUserA],
          }),
        }),
      } as any);
      vi.mocked(isGroupMember).mockResolvedValue(true);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/not-a-uuid/end",
        { method: "POST" }
      );
      const res = await endSession(req, {
        params: Promise.resolve({
          groupId: "group-uuid-1",
          sessionId: "not-a-uuid",
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Invalid sessionId");
    });

    it("marks active session ended", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUserA],
          }),
        }),
      } as any);

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const endedSession = {
        id: "00000000-0000-4000-8000-000000000001",
        groupId: "group-uuid-1",
        endedAt: new Date(),
      };

      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: () => ({
            returning: async () => [endedSession],
          }),
        }),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/00000000-0000-4000-8000-000000000001/end",
        {
          method: "POST",
        }
      );

      const res = await endSession(req, {
        params: Promise.resolve({
          groupId: "group-uuid-1",
          sessionId: "00000000-0000-4000-8000-000000000001",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.message).toContain("Session ended successfully");
    });

    it("marks active session ended when sessionId is 'active'", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_user_a" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUserA],
          }),
        }),
      } as any);

      vi.mocked(isGroupMember).mockResolvedValue(true);

      const endedSession = {
        id: "session-active-123",
        groupId: "group-uuid-1",
        endedAt: new Date(),
      };

      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: () => ({
            returning: async () => [endedSession],
          }),
        }),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-uuid-1/sessions/active/end",
        {
          method: "POST",
        }
      );

      const res = await endSession(req, {
        params: Promise.resolve({
          groupId: "group-uuid-1",
          sessionId: "active",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.message).toContain("Session ended successfully");
      expect(json.session.id).toBe("session-active-123");
    });
  });
});
