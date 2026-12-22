import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { PATCH as updateAccess } from "@/app/api/groups/[groupId]/access/route";

// Mock DB
vi.mock("@/lib/db", () => {
  return {
    db: {
      select: vi.fn(),
      update: vi.fn(),
    },
  };
});

import { db } from "@/lib/db";

describe("PATCH /api/groups/[groupId]/access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockCreatorUser = {
    id: "user-creator-1",
    clerkId: "clerk_creator_1",
    name: "Creator User",
    email: "creator@example.com",
    avatarUrl: null,
  };

  const mockMemberUser = {
    id: "user-member-1",
    clerkId: "clerk_member_1",
    name: "Member User",
    email: "member@example.com",
    avatarUrl: null,
  };

  const mockAsset = {
    id: "asset-uuid-1",
    groupId: "group-uuid-1",
    uploaderId: "user-creator-1",
    title: "Exam Review Notes.pdf",
    fileType: "pdf",
    sizeBytes: 1024,
    r2Key: "random-key-1",
    mimeType: "application/pdf",
    deletedAt: null,
  };

  it("returns 401 when caller is unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);

    const req = new NextRequest(
      "http://localhost/api/groups/group-uuid-1/access",
      {
        method: "PATCH",
        body: JSON.stringify({
          memberUserId: "user-member-1",
          assetId: "asset-uuid-1",
          granted: true,
        }),
      }
    );

    const res = await updateAccess(req, {
      params: Promise.resolve({ groupId: "group-uuid-1" }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 403 when caller is not the group creator", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_member_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        // auth lookup
        return {
          from: () => ({
            where: () => ({
              limit: async () => [mockMemberUser],
            }),
          }),
        } as any;
      }
      // isGroupCreator lookup (creatorId is different)
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ creatorId: "user-creator-1" }],
          }),
        }),
      } as any;
    });

    const req = new NextRequest(
      "http://localhost/api/groups/group-uuid-1/access",
      {
        method: "PATCH",
        body: JSON.stringify({
          memberUserId: "user-member-1",
          assetId: "asset-uuid-1",
          granted: true,
        }),
      }
    );

    const res = await updateAccess(req, {
      params: Promise.resolve({ groupId: "group-uuid-1" }),
    });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toContain("Forbidden");
  });

  it("successfully grants asset access to a member", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_creator_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        // auth user
        return {
          from: () => ({
            where: () => ({
              limit: async () => [mockCreatorUser],
            }),
          }),
        } as any;
      }
      if (selectCount === 2) {
        // isGroupCreator check
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "user-creator-1" }],
            }),
          }),
        } as any;
      }
      if (selectCount === 3) {
        // asset lookup
        return {
          from: () => ({
            where: () => ({
              limit: async () => [mockAsset],
            }),
          }),
        } as any;
      }
      // target member membership lookup
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: "mem-member-1",
                  userId: "user-member-1",
                  groupId: "group-uuid-1",
                  role: "member",
                  assetAccess: [],
                },
              ],
            }),
          }),
        }),
      } as any;
    });

    let updatedPayload: any = null;
    vi.mocked(db.update).mockImplementation(() => {
      return {
        set: (payload: any) => {
          updatedPayload = payload;
          return {
            where: async () => [{ id: "mem-member-1" }],
          };
        },
      } as any;
    });

    const req = new NextRequest(
      "http://localhost/api/groups/group-uuid-1/access",
      {
        method: "PATCH",
        body: JSON.stringify({
          memberUserId: "user-member-1",
          assetId: "asset-uuid-1",
          granted: true,
        }),
      }
    );

    const res = await updateAccess(req, {
      params: Promise.resolve({ groupId: "group-uuid-1" }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.granted).toBe(true);
    expect(json.assetAccess).toContain("asset-uuid-1");
    expect(updatedPayload.assetAccess).toContain("asset-uuid-1");
  });

  it("successfully revokes asset access from a member", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_creator_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1)
        return {
          from: () => ({
            where: () => ({ limit: async () => [mockCreatorUser] }),
          }),
        } as any;
      if (selectCount === 2)
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "user-creator-1" }],
            }),
          }),
        } as any;
      if (selectCount === 3)
        return {
          from: () => ({ where: () => ({ limit: async () => [mockAsset] }) }),
        } as any;
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: "mem-member-1",
                  userId: "user-member-1",
                  groupId: "group-uuid-1",
                  role: "member",
                  assetAccess: ["asset-uuid-1", "other-asset"],
                },
              ],
            }),
          }),
        }),
      } as any;
    });

    let updatedPayload: any = null;
    vi.mocked(db.update).mockImplementation(() => {
      return {
        set: (payload: any) => {
          updatedPayload = payload;
          return {
            where: async () => [{ id: "mem-member-1" }],
          };
        },
      } as any;
    });

    const req = new NextRequest(
      "http://localhost/api/groups/group-uuid-1/access",
      {
        method: "PATCH",
        body: JSON.stringify({
          memberUserId: "user-member-1",
          assetId: "asset-uuid-1",
          granted: false,
        }),
      }
    );

    const res = await updateAccess(req, {
      params: Promise.resolve({ groupId: "group-uuid-1" }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.granted).toBe(false);
    expect(json.assetAccess).not.toContain("asset-uuid-1");
    expect(updatedPayload.assetAccess).not.toContain("asset-uuid-1");
    expect(updatedPayload.assetAccess).toContain("other-asset");
  });
});
