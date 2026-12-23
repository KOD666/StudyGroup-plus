import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

// Mock lib/r2
vi.mock("@/lib/r2", () => ({
  generateRandomR2Key: vi.fn(
    (prefix: string, ext: string) => `${prefix}/random-uuid${ext}`
  ),
  putR2Blob: vi.fn(async () => {}),
  getPresignedDownloadUrl: vi.fn(
    async (key: string) => `https://r2.example.com/${key}?download=true`
  ),
}));

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
  },
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { putR2Blob } from "@/lib/r2";
import {
  POST as createSession,
  GET as listSessions,
} from "@/app/api/groups/[groupId]/sessions/route";
import { GET as getSession } from "@/app/api/groups/[groupId]/sessions/[sessionId]/route";

describe("Sessions API Suite (Item 10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "user-1",
    clerkId: "clerk_1",
    name: "Arya Stark",
    email: "arya@example.com",
    avatarUrl: null,
  };

  const mockGroup = {
    id: "group-1",
    name: "Operating Systems Group",
    creatorId: "user-1",
    deletedAt: null,
  };

  const mockSession = {
    id: "00000000-0000-4000-8000-000000000001",
    groupId: "group-1",
    roomName: "group-1",
    startedAt: new Date(),
    endedAt: new Date(),
    chatR2Key: "chat/random-uuid.json",
    transcriptR2Key: "transcripts/random-uuid.txt",
    summary: "Discussion on process scheduling and semaphores.",
    assetId: "asset-1",
    idempotencyKey: "idem-key-123",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe("GET /api/groups/[groupId]/sessions", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions"
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when caller is not a group member", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        // isGroupMember -> not a member
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({ limit: async () => [] }),
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions"
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Forbidden");
    });

    it("returns 200 with list of sessions when caller is a member", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // membership
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // sessions list
        return {
          from: () => ({
            where: () => ({
              orderBy: async () => [mockSession],
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions"
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.sessions).toHaveLength(1);
      expect(json.sessions[0].id).toBe("00000000-0000-4000-8000-000000000001");
    });
  });

  describe("POST /api/groups/[groupId]/sessions", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions",
        {
          method: "POST",
          body: JSON.stringify({ roomName: "group-1" }),
        }
      );
      const res = await createSession(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 404 when group is not found", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // membership exists
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // group does not exist
        return {
          from: () => ({
            where: () => ({ limit: async () => [] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions",
        {
          method: "POST",
          body: JSON.stringify({ roomName: "group-1" }),
        }
      );
      const res = await createSession(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(404);
    });

    it("returns 200 without duplicate creation when idempotencyKey already exists", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // membership
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // group exists
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockGroup] }),
            }),
          } as any;
        }
        // existing session with idempotencyKey
        return {
          from: () => ({
            where: () => ({ limit: async () => [mockSession] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions",
        {
          method: "POST",
          body: JSON.stringify({
            roomName: "group-1",
            idempotencyKey: "idem-key-123",
          }),
        }
      );
      const res = await createSession(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.idempotent).toBe(true);
      expect(json.session.id).toBe("00000000-0000-4000-8000-000000000001");
      expect(putR2Blob).not.toHaveBeenCalled();
    });

    it("saves session, buffers blobs to R2, and links asset when completed", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockGroup] }),
            }),
          } as any;
        }
        // no existing session with idempotencyKey
        return {
          from: () => ({
            where: () => ({ limit: async () => [] }),
          }),
        } as any;
      });

      let insertCount = 0;
      vi.mocked(db.insert).mockImplementation(() => {
        insertCount++;
        if (insertCount === 1) {
          // asset insertion
          return {
            values: () => ({
              returning: async () => [{ id: "asset-uuid-new" }],
            }),
          } as any;
        }
        // session insertion
        return {
          values: () => ({
            returning: async () => [mockSession],
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions",
        {
          method: "POST",
          body: JSON.stringify({
            roomName: "group-1",
            idempotencyKey: "new-session-key",
            chatMessages: [
              {
                sender: "Arya",
                text: "Hello everyone",
                timestamp: "2026-09-18T16:00:00Z",
              },
            ],
            transcriptText:
              "Arya: Hello everyone. Today we discuss semaphores.",
            summary: "Discussion on process scheduling and semaphores.",
          }),
        }
      );

      const res = await createSession(req, {
        params: Promise.resolve({ groupId: "group-1" }),
      });
      expect(res.status).toBe(201);
      expect(putR2Blob).toHaveBeenCalledTimes(2); // once for chat, once for transcript
    });
  });

  describe("GET /api/groups/[groupId]/sessions/[sessionId]", () => {
    it("returns 400 when sessionId is not a valid UUID", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  { id: "mem-1", userId: "user-1", groupId: "group-1" },
                ],
              }),
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions/not-a-uuid"
      );
      const res = await getSession(req, {
        params: Promise.resolve({
          groupId: "group-1",
          sessionId: "not-a-uuid",
        }),
      });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Invalid sessionId");
    });

    it("returns 404 when session does not exist", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // session lookup -> not found
        return {
          from: () => ({
            where: () => ({ limit: async () => [] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions/00000000-0000-4000-8000-000000000099"
      );
      const res = await getSession(req, {
        params: Promise.resolve({
          groupId: "group-1",
          sessionId: "00000000-0000-4000-8000-000000000099",
        }),
      });
      expect(res.status).toBe(404);
    });

    it("returns 200 with session details and download URLs", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // session exists
        return {
          from: () => ({
            where: () => ({ limit: async () => [mockSession] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/group-1/sessions/00000000-0000-4000-8000-000000000001"
      );
      const res = await getSession(req, {
        params: Promise.resolve({
          groupId: "group-1",
          sessionId: "00000000-0000-4000-8000-000000000001",
        }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.session.id).toBe("00000000-0000-4000-8000-000000000001");
      expect(json.chatDownloadUrl).toContain("download=true");
      expect(json.transcriptDownloadUrl).toContain("download=true");
    });
  });
});
