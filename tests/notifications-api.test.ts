import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
  },
}));

// Mock permissions
vi.mock("@/lib/permissions", () => ({
  canAccessAsset: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/permissions";
import { GET as getNotifications } from "@/app/api/notifications/route";
import { POST as markNotificationsRead } from "@/app/api/notifications/read/route";
import { notifySessionStarted, notifyAssetUploaded } from "@/lib/notifications";

describe("Notifications API Suite (Item 9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "00000000-0000-0000-0000-000000000001",
    clerkId: "clerk_test_user",
  };

  it("should return 401 for unauthenticated notifications request", async () => {
    (auth as any).mockResolvedValue({ userId: null });

    const res = await getNotifications();

    expect(res.status).toBe(401);
  });

  it("should return notifications and unread count for authenticated user", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });

    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    const mockNotifications = [
      {
        id: "notif-1",
        recipientId: mockUser.id,
        type: "session_started",
        groupId: "g-1",
        title: "Live Meeting Started",
        message: "Join room",
        link: "/lounges/g-1/room",
        readAt: null,
        createdAt: new Date(),
      },
    ];

    const mockSelectNotifications = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue(mockNotifications),
          }),
        }),
      }),
    };

    const mockSelectUnreadCount = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 1 }]),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectUser)
      .mockReturnValueOnce(mockSelectNotifications)
      .mockReturnValueOnce(mockSelectUnreadCount);

    const res = await getNotifications();

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.notifications).toHaveLength(1);
    expect(data.unreadCount).toBe(1);
  });

  it("should mark notifications as read", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });

    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    const mockUpdateWhere = vi.fn().mockResolvedValue([]);
    const mockUpdateSet = {
      where: mockUpdateWhere,
    };
    (db.update as any).mockReturnValue({
      set: vi.fn().mockReturnValue(mockUpdateSet),
    });

    (db.select as any).mockReturnValueOnce(mockSelectUser);

    const req = new NextRequest(
      "http://localhost:3000/api/notifications/read",
      {
        method: "POST",
        body: JSON.stringify({ notificationId: "notif-1" }),
      }
    );

    const res = await markNotificationsRead(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("notifySessionStarted should notify other members in group and exclude starter", async () => {
    // 1. group lookup
    const mockSelectGroup = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([{ id: "g-1", name: "Biology Lounge" }]),
        }),
      }),
    };

    // 2. members lookup (starter excluded)
    const mockSelectMembers = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ userId: "user-member-2" }]),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectGroup)
      .mockReturnValueOnce(mockSelectMembers);

    const mockInsertValues = vi.fn().mockResolvedValue([]);
    (db.insert as any).mockReturnValue({
      values: mockInsertValues,
    });

    await notifySessionStarted({
      groupId: "g-1",
      sessionId: "sess-123",
      starterUserId: "user-starter-1",
    });

    expect(mockInsertValues).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientId: "user-member-2",
        type: "session_started",
        groupId: "g-1",
        referenceId: "sess-123",
      }),
    ]);
  });

  it("notifyAssetUploaded should only notify members who can access asset and exclude uploader", async () => {
    // 1. group lookup
    const mockSelectGroup = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([{ id: "g-1", name: "CS Lounge" }]),
        }),
      }),
    };

    // 2. members lookup
    const mockSelectMembers = {
      from: vi.fn().mockReturnValue({
        where: vi
          .fn()
          .mockResolvedValue([
            { userId: "member-with-access" },
            { userId: "member-no-access" },
          ]),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectGroup)
      .mockReturnValueOnce(mockSelectMembers);

    // canAccessAsset returns true for member-with-access, false for member-no-access
    (canAccessAsset as any).mockImplementation(
      async (userId: string, _assetId: string) =>
        userId === "member-with-access"
    );

    const mockInsertValues = vi.fn().mockResolvedValue([]);
    (db.insert as any).mockReturnValue({
      values: mockInsertValues,
    });

    await notifyAssetUploaded({
      groupId: "g-1",
      assetId: "asset-456",
      assetTitle: "Algorithms.pdf",
      uploaderUserId: "uploader-user",
    });

    expect(mockInsertValues).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientId: "member-with-access",
        type: "asset_uploaded",
        groupId: "g-1",
        referenceId: "asset-456",
        message: expect.stringContaining("Algorithms.pdf"),
      }),
    ]);
  });
});
