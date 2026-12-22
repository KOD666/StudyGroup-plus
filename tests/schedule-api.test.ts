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
  isGroupCreator: vi.fn(),
  isGroupMember: vi.fn(),
}));

// Mock notifications
vi.mock("@/lib/notifications", () => ({
  notifySessionScheduled: vi.fn(),
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { isGroupCreator } from "@/lib/permissions";
import { notifySessionScheduled } from "@/lib/notifications";
import {
  POST as scheduleSession,
  GET as getGroupSchedule,
} from "@/app/api/groups/[groupId]/schedule/route";
import {
  PATCH as updateScheduledSession,
  DELETE as cancelScheduledSession,
} from "@/app/api/groups/[groupId]/schedule/[sessionId]/route";
import { GET as getUpcomingSessions } from "@/app/api/sessions/upcoming/route";

describe("Schedule Meeting API Suite (Item 10)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "00000000-0000-0000-0000-000000000001",
    clerkId: "clerk_test_creator",
  };

  it("should return 403 if non-owner tries to schedule a meeting", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    });
    (isGroupCreator as any).mockResolvedValue(false);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Test Meeting",
          scheduledAt: new Date(Date.now() + 86400000).toISOString(),
        }),
      }
    );

    const res = await scheduleSession(req, {
      params: Promise.resolve({ groupId: "g-1" }),
    });

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toContain("Only the lounge owner");
  });

  it("should reject times in the past on the server", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    });
    (isGroupCreator as any).mockResolvedValue(true);

    const pastTime = new Date(Date.now() - 3600000).toISOString();
    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Past Meeting",
          scheduledAt: pastTime,
        }),
      }
    );

    const res = await scheduleSession(req, {
      params: Promise.resolve({ groupId: "g-1" }),
    });

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Cannot schedule a session in the past");
  });

  it("should create scheduled session in UTC and trigger notification", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (isGroupCreator as any).mockResolvedValue(true);

    // 1. requireAuth user lookup
    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    // 2. group existence check
    const mockSelectGroup = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([{ id: "g-1" }]),
        }),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectUser)
      .mockReturnValueOnce(mockSelectGroup);

    const futureDate = new Date(Date.now() + 86400000);
    const mockCreatedSession = {
      id: "sched-1",
      groupId: "g-1",
      creatorId: mockUser.id,
      title: "Midterm Review",
      description: "Chapters 1 to 5",
      scheduledAt: futureDate,
      status: "scheduled",
    };

    (db.insert as any).mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([mockCreatedSession]),
      }),
    });

    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule",
      {
        method: "POST",
        body: JSON.stringify({
          title: "Midterm Review",
          description: "Chapters 1 to 5",
          scheduledAt: futureDate.toISOString(),
        }),
      }
    );

    const res = await scheduleSession(req, {
      params: Promise.resolve({ groupId: "g-1" }),
    });

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.session.title).toBe("Midterm Review");
    expect(notifySessionScheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        groupId: "g-1",
        sessionId: "sched-1",
        title: "Midterm Review",
        creatorUserId: mockUser.id,
      })
    );
  });

  it("should allow owner to cancel scheduled session", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (isGroupCreator as any).mockResolvedValue(true);

    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };
    (db.select as any).mockReturnValueOnce(mockSelectUser);

    (db.update as any).mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValue([{ id: "sched-1", status: "cancelled" }]),
        }),
      }),
    });

    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule/sched-1",
      {
        method: "DELETE",
      }
    );

    const res = await cancelScheduledSession(req, {
      params: Promise.resolve({ groupId: "g-1", sessionId: "sched-1" }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.session.status).toBe("cancelled");
  });

  it("should return upcoming sessions scoped to user groups", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });

    // 1. requireAuth user lookup
    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    // 2. memberships
    const mockSelectMemberships = {
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ groupId: "g-1" }]),
        }),
      }),
    };

    // 3. upcoming sessions
    const mockUpcomingSessions = [
      {
        id: "sched-1",
        groupId: "g-1",
        groupName: "Math Lounge",
        groupCode: "MATH01",
        title: "Calculus Prep",
        scheduledAt: new Date(Date.now() + 100000),
        status: "scheduled",
      },
    ];

    const mockSelectUpcoming = {
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(mockUpcomingSessions),
            }),
          }),
        }),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectUser)
      .mockReturnValueOnce(mockSelectMemberships)
      .mockReturnValueOnce(mockSelectUpcoming);

    const res = await getUpcomingSessions();

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].title).toBe("Calculus Prep");
  });

  it("should allow owner to edit scheduled session", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (isGroupCreator as any).mockResolvedValue(true);

    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };
    (db.select as any).mockReturnValueOnce(mockSelectUser);

    (db.update as any).mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi
            .fn()
            .mockResolvedValue([
              { id: "sched-1", title: "Updated Review Title" },
            ]),
        }),
      }),
    });

    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule/sched-1",
      {
        method: "PATCH",
        body: JSON.stringify({ title: "Updated Review Title" }),
      }
    );

    const res = await updateScheduledSession(req, {
      params: Promise.resolve({ groupId: "g-1", sessionId: "sched-1" }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.session.title).toBe("Updated Review Title");
  });

  it("should return group scheduled sessions for members", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    const { isGroupMember } = await import("@/lib/permissions");
    (isGroupMember as any).mockResolvedValue(true);

    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    const mockSelectGroupSchedule = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi
            .fn()
            .mockResolvedValue([{ id: "sched-1", title: "Group Session 1" }]),
        }),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectUser)
      .mockReturnValueOnce(mockSelectGroupSchedule);

    const req = new NextRequest(
      "http://localhost:3000/api/groups/g-1/schedule"
    );
    const res = await getGroupSchedule(req, {
      params: Promise.resolve({ groupId: "g-1" }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].title).toBe("Group Session 1");
  });
});
