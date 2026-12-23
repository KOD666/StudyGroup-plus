import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockRemoveParticipant, mockDeleteRoom, mockRoomServiceClientCtor } =
  vi.hoisted(() => ({
    mockRemoveParticipant: vi.fn(),
    mockDeleteRoom: vi.fn(),
    mockRoomServiceClientCtor: vi.fn(),
  }));

vi.mock("livekit-server-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("livekit-server-sdk")>();
  class MockRoomServiceClient {
    constructor(
      host: string,
      apiKey?: string,
      secret?: string
    ) {
      mockRoomServiceClientCtor(host, apiKey, secret);
    }
    removeParticipant = mockRemoveParticipant;
    deleteRoom = mockDeleteRoom;
  }
  return {
    ...actual,
    RoomServiceClient: MockRoomServiceClient,
  };
});

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { POST as createGroup, GET as listGroups } from "@/app/api/groups/route";
import { POST as joinGroup } from "@/app/api/groups/join/route";
import {
  GET as getGroup,
  PATCH as updateGroup,
  DELETE as deleteGroup,
} from "@/app/api/groups/[groupId]/route";
import { DELETE as removeMember } from "@/app/api/groups/[groupId]/members/[memberUserId]/route";

// Mock DB
vi.mock("@/lib/db", () => {
  return {
    db: {
      insert: vi.fn(),
      select: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
});

import { db } from "@/lib/db";

describe("Groups API Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRemoveParticipant.mockResolvedValue(undefined);
    mockDeleteRoom.mockResolvedValue(undefined);
  });

  const mockUser = {
    id: "user-creator-1",
    clerkId: "clerk_123",
    name: "Arya Creator",
    email: "creator@example.com",
    avatarUrl: null,
  };

  describe("POST /api/groups", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const req = new NextRequest("http://localhost/api/groups", {
        method: "POST",
        body: JSON.stringify({ name: "Algorithms Group" }),
      });

      const res = await createGroup(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toContain("Unauthorized");
    });

    it("returns 400 when group name is missing or empty", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/groups", {
        method: "POST",
        body: JSON.stringify({ name: "   " }),
      });

      const res = await createGroup(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Group name is required");
    });

    it("successfully creates group and creator membership", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const createdGroup = {
        id: "group-uuid-1",
        name: "Algorithms Group",
        description: "Leetcode practice",
        code: "ALG123",
        creatorId: "user-creator-1",
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      };

      const createdMembership = {
        id: "mem-uuid-1",
        userId: "user-creator-1",
        groupId: "group-uuid-1",
        role: "creator",
        assetAccess: [],
        joinedAt: new Date(),
      };

      let insertCallCount = 0;
      vi.mocked(db.insert).mockImplementation(() => {
        insertCallCount++;
        return {
          values: () => ({
            returning: async () => [
              insertCallCount === 1 ? createdGroup : createdMembership,
            ],
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/groups", {
        method: "POST",
        body: JSON.stringify({
          name: "Algorithms Group",
          description: "Leetcode practice",
        }),
      });

      const res = await createGroup(req);
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.group.name).toBe("Algorithms Group");
      expect(json.membership.role).toBe("creator");
    });
  });

  describe("GET /api/groups", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);
      const res = await listGroups();
      expect(res.status).toBe(401);
    });

    it("returns 200 with list of user groups", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // requireAuth lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        // groups list query
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                orderBy: async () => [
                  {
                    id: "group-1",
                    name: "Math 101",
                    role: "creator",
                  },
                ],
              }),
            }),
          }),
        } as any;
      });

      const res = await listGroups();
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.groups).toHaveLength(1);
      expect(json.groups[0].name).toBe("Math 101");
    });
  });

  describe("POST /api/groups/join", () => {
    it("returns 404 if group join code does not exist", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        return {
          from: () => ({
            where: () => ({
              limit: async () => (selectCount === 1 ? [mockUser] : []),
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/groups/join", {
        method: "POST",
        body: JSON.stringify({ code: "NONEXIST" }),
      });

      const res = await joinGroup(req);
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/groups/[groupId]", () => {
    it("returns 403 if caller is not a member of the group", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => (selectCount === 1 ? [mockUser] : []),
              }),
            }),
            where: () => ({
              limit: async () => (selectCount === 1 ? [mockUser] : []), // Not a member
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/groups/grp-1");
      const res = await getGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Forbidden");
    });

    it("omits member emails when callerRole is not creator and includes them for creator", async () => {
      const members = [
        {
          membershipId: "m-1",
          userId: "user-creator-1",
          name: "Creator",
          email: "creator@example.com",
          avatarUrl: null,
          role: "creator",
          assetAccess: [],
          joinedAt: new Date(),
        },
        {
          membershipId: "m-2",
          userId: "user-member-2",
          name: "Student",
          email: "student@example.com",
          avatarUrl: null,
          role: "member",
          assetAccess: [],
          joinedAt: new Date(),
        },
      ];

      const setupSelects = (callerRole: "member" | "creator") => {
        let selectCount = 0;
        vi.mocked(db.select).mockImplementation(() => {
          selectCount++;
          if (selectCount === 1) {
            return {
              from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
            } as any;
          }
          if (selectCount === 2) {
            return {
              from: () => ({
                innerJoin: () => ({
                  where: () => ({
                    limit: async () => [{ id: "m-caller", role: callerRole, assetAccess: [] }],
                  }),
                }),
              }),
            } as any;
          }
          if (selectCount === 3) {
            return {
              from: () => ({
                where: () => ({ limit: async () => [{ id: "grp-1", name: "CS 101" }] }),
              }),
            } as any;
          }
          return {
            from: () => ({
              innerJoin: () => ({
                where: async () => members,
              }),
            }),
          } as any;
        });
      };

      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      setupSelects("member");
      const memberRes = await getGroup(new NextRequest("http://localhost/api/groups/grp-1"), {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(memberRes.status).toBe(200);
      const memberJson = await memberRes.json();
      expect(memberJson.members[0].email).toBeUndefined();
      expect(memberJson.members[1].email).toBeUndefined();

      setupSelects("creator");
      const creatorRes = await getGroup(new NextRequest("http://localhost/api/groups/grp-1"), {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(creatorRes.status).toBe(200);
      const creatorJson = await creatorRes.json();
      expect(creatorJson.members[0].email).toBe("creator@example.com");
      expect(creatorJson.members[1].email).toBe("student@example.com");
    });
  });

  describe("DELETE /api/groups/[groupId]/members/[memberUserId]", () => {
    it("returns 403 when a non-creator attempts to remove another member", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // auth user
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // target membership
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-target", userId: "other-user", groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // isGroupCreator check (returns not creator)
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "different-user" }],
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/groups/grp-1/members/other-user",
        { method: "DELETE" }
      );
      const res = await removeMember(req, {
        params: Promise.resolve({
          groupId: "grp-1",
          memberUserId: "other-user",
        }),
      });

      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Forbidden");
      expect(mockRemoveParticipant).not.toHaveBeenCalled();
    });

    it("removes member from DB, disconnects them from LiveKit, and returns 200", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // auth user (creator)
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // target membership
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-target", userId: "other-user", groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        // isGroupCreator check (caller is creator)
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      const mockWhere = vi.fn().mockResolvedValue(undefined);
      vi.mocked(db.delete).mockReturnValue({
        where: mockWhere,
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/grp-1/members/other-user",
        { method: "DELETE" }
      );
      const res = await removeMember(req, {
        params: Promise.resolve({
          groupId: "grp-1",
          memberUserId: "other-user",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.message).toContain("Member removed");
      expect(db.delete).toHaveBeenCalledTimes(1);
      expect(mockRemoveParticipant).toHaveBeenCalledWith("grp-1", "other-user");
    });

    it("disconnects member from LiveKit when a non-creator leaves voluntarily", async () => {
      const memberUser = {
        ...mockUser,
        id: "member-self-1",
        clerkId: "clerk_member",
        name: "Student Member",
      };
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_member" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [memberUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-self", userId: "member-self-1", groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "user-creator-1" }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.delete).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/grp-1/members/member-self-1",
        { method: "DELETE" }
      );
      const res = await removeMember(req, {
        params: Promise.resolve({
          groupId: "grp-1",
          memberUserId: "member-self-1",
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.message).toContain("left the study group");
      expect(db.delete).toHaveBeenCalledTimes(1);
      expect(mockRemoveParticipant).toHaveBeenCalledWith(
        "grp-1",
        "member-self-1"
      );
    });

    it("still removes membership and returns 200 when LiveKit reports participant/room not found", async () => {
      const { ServerError } = await import("livekit-server-sdk");
      mockRemoveParticipant.mockRejectedValue(
        new ServerError("Not Found", "room does not exist", 404, "not_found")
      );

      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-target", userId: "other-user", groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.delete).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      } as any);

      const req = new NextRequest(
        "http://localhost/api/groups/grp-1/members/other-user",
        { method: "DELETE" }
      );
      const res = await removeMember(req, {
        params: Promise.resolve({
          groupId: "grp-1",
          memberUserId: "other-user",
        }),
      });

      expect(res.status).toBe(200);
      expect(db.delete).toHaveBeenCalledTimes(1);
      expect(mockRemoveParticipant).toHaveBeenCalledWith("grp-1", "other-user");
    });

    it("still removes membership and returns 200 when LiveKit server is unreachable", async () => {
      mockRemoveParticipant.mockRejectedValue(new TypeError("fetch failed"));

      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-target", userId: "other-user", groupId: "grp-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.delete).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      } as any);

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const req = new NextRequest(
          "http://localhost/api/groups/grp-1/members/other-user",
          { method: "DELETE" }
        );
        const res = await removeMember(req, {
          params: Promise.resolve({
            groupId: "grp-1",
            memberUserId: "other-user",
          }),
        });

        expect(res.status).toBe(200);
        expect(db.delete).toHaveBeenCalledTimes(1);
        expect(mockRemoveParticipant).toHaveBeenCalledWith(
          "grp-1",
          "other-user"
        );
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe("PATCH /api/groups/[groupId]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);
      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "PATCH",
        body: JSON.stringify({
          youtubeUrl: "https://www.youtube.com/watch?v=123",
        }),
      });
      const res = await updateGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 when user is not the group creator", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // user lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        // isGroupCreator check (returns another creator)
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "different-user" }],
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "PATCH",
        body: JSON.stringify({
          youtubeUrl: "https://www.youtube.com/watch?v=123",
        }),
      });
      const res = await updateGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Only the group creator");
    });

    it("returns 400 when an invalid YouTube URL is provided", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        // isGroupCreator check
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "PATCH",
        body: JSON.stringify({ youtubeUrl: "https://vimeo.com/123456" }),
      });
      const res = await updateGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("valid YouTube URL");
    });

    it("successfully sets a valid YouTube URL", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      const validUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: () => ({
            returning: async () => [
              {
                id: "grp-1",
                name: "Algorithms Study",
                youtubeUrl: validUrl,
                creatorId: mockUser.id,
              },
            ],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "PATCH",
        body: JSON.stringify({ youtubeUrl: validUrl }),
      });
      const res = await updateGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.group.youtubeUrl).toBe(validUrl);
      expect(json.message).toContain("successfully");
    });

    it("clears YouTube URL when null or empty string is provided", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: () => ({
            returning: async () => [
              {
                id: "grp-1",
                name: "Algorithms Study",
                youtubeUrl: null,
                creatorId: mockUser.id,
              },
            ],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "PATCH",
        body: JSON.stringify({ youtubeUrl: "" }),
      });
      const res = await updateGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.group.youtubeUrl).toBeNull();
    });
  });

  describe("DELETE /api/groups/[groupId]", () => {
    it("soft-deletes the group and calls LiveKit deleteRoom(groupId)", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: async () => undefined,
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/groups/grp-1", {
        method: "DELETE",
      });
      const res = await deleteGroup(req, {
        params: Promise.resolve({ groupId: "grp-1" }),
      });

      expect(res.status).toBe(200);
      expect(db.update).toHaveBeenCalledTimes(1);
      expect(mockDeleteRoom).toHaveBeenCalledWith("grp-1");
    });

    it("still succeeds when LiveKit deleteRoom fails or room is missing", async () => {
      mockDeleteRoom.mockRejectedValueOnce(new TypeError("fetch failed"));
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [mockUser],
              }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: mockUser.id }],
            }),
          }),
        } as any;
      });

      vi.mocked(db.update).mockReturnValue({
        set: () => ({
          where: async () => undefined,
        }),
      } as any);

      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const req = new NextRequest("http://localhost/api/groups/grp-1", {
          method: "DELETE",
        });
        const res = await deleteGroup(req, {
          params: Promise.resolve({ groupId: "grp-1" }),
        });

        expect(res.status).toBe(200);
        expect(mockDeleteRoom).toHaveBeenCalledWith("grp-1");
      } finally {
        warnSpy.mockRestore();
      }
    });
  });
});
