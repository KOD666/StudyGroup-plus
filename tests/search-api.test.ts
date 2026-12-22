import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

// Mock permissions
vi.mock("@/lib/permissions", () => ({
  canAccessAsset: vi.fn(),
}));

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
  },
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/permissions";
import { GET as searchApi } from "@/app/api/search/route";

describe("Search API Suite (Item 8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "00000000-0000-0000-0000-000000000001",
    clerkId: "clerk_test_user",
  };

  it("should return 401 for unauthenticated search requests", async () => {
    (auth as any).mockResolvedValue({ userId: null });

    const req = new NextRequest("http://localhost:3000/api/search?q=calculus");
    const res = await searchApi(req);

    expect(res.status).toBe(401);
  });

  it("should return empty results for empty or whitespace query", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    });

    const req = new NextRequest("http://localhost:3000/api/search?q=   ");
    const res = await searchApi(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results).toEqual([]);
  });

  it("should return results scoped only to user's memberships and permissions", async () => {
    (auth as any).mockResolvedValue({ userId: mockUser.clerkId });

    // Mock sequence of db.select calls:
    // 1. requireAuth user lookup
    const mockSelectUser = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([mockUser]),
        }),
      }),
    };

    // 2. userMemberships query
    const mockSelectMemberships = {
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            {
              groupId: "g-1",
              groupName: "Physics 101",
              groupCode: "PHY101",
            },
          ]),
        }),
      }),
    };

    // 3. matchingLounges query
    const mockSelectLounges = {
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([
              {
                id: "g-1",
                name: "Physics 101",
                code: "PHY101",
              },
            ]),
          }),
        }),
      }),
    };

    // 4. candidateAssets query
    const mockSelectAssets = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: "a-1",
              groupId: "g-1",
              title: "Physics Mechanics Notes.pdf",
              fileType: "pdf",
            },
            {
              id: "a-2",
              groupId: "g-1",
              title: "Confidential Exam Draft.pdf",
              fileType: "pdf",
            },
          ]),
        }),
      }),
    };

    // 5. matchingSessions query
    const mockSelectSessions = {
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([
            {
              id: "s-1",
              groupId: "g-1",
              title: "Physics Review Session",
              scheduledAt: new Date("2026-10-01T14:00:00Z"),
            },
          ]),
        }),
      }),
    };

    (db.select as any)
      .mockReturnValueOnce(mockSelectUser)
      .mockReturnValueOnce(mockSelectMemberships)
      .mockReturnValueOnce(mockSelectLounges)
      .mockReturnValueOnce(mockSelectAssets)
      .mockReturnValueOnce(mockSelectSessions);

    // canAccessAsset mock: only allow a-1, deny a-2
    (canAccessAsset as any).mockImplementation(
      async (_userId: string, assetId: string) => assetId === "a-1"
    );

    const req = new NextRequest("http://localhost:3000/api/search?q=physics");
    const res = await searchApi(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results).toHaveLength(3);

    // 1. Lounge
    expect(data.results[0]).toEqual({
      id: "g-1",
      type: "lounge",
      title: "Physics 101",
      subtitle: "Lounge #PHY101",
      link: "/lounges/g-1",
    });

    // 2. Asset (a-1 allowed, a-2 filtered out by canAccessAsset)
    expect(data.results[1]).toEqual({
      id: "a-1",
      type: "asset",
      title: "Physics Mechanics Notes.pdf",
      subtitle: "PDF Document • Physics 101",
      link: "/lounges/g-1/folios/a-1",
    });

    // 3. Session
    expect(data.results[2].id).toBe("s-1");
    expect(data.results[2].type).toBe("session");
    expect(data.results[2].title).toBe("Physics Review Session");
  });
});
