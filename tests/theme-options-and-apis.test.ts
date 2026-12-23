import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

vi.mock("livekit-server-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("livekit-server-sdk")>();
  class MockRoomServiceClient {
    removeParticipant = vi.fn().mockResolvedValue(undefined);
    deleteRoom = vi.fn().mockResolvedValue(undefined);
  }
  return {
    ...actual,
    RoomServiceClient: MockRoomServiceClient,
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

import { auth } from "@clerk/nextjs/server";
import { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/ratelimit";
import {
  BACKGROUND_STYLES,
  COVER_STYLES,
  DEFAULT_BACKGROUND_STYLE,
  DEFAULT_COVER_STYLE,
  isValidBackgroundStyle,
  isValidCoverStyle,
  resolveBackgroundStyle,
  resolveCoverStyle,
} from "@/lib/theme-options";
import {
  GET as getPreferences,
  PATCH as patchPreferences,
} from "@/app/api/users/preferences/route";
import { GET as listGroups } from "@/app/api/groups/route";
import {
  GET as getGroup,
  PATCH as updateGroup,
} from "@/app/api/groups/[groupId]/route";

const mockUser = {
  id: "user-self-1",
  clerkId: "clerk_self_1",
  name: "Self User",
  email: "self@example.com",
  avatarUrl: null,
  preferences: {} as { background?: string },
};

function mockAuthUser(user = mockUser) {
  vi.mocked(auth).mockResolvedValue({ userId: user.clerkId } as never);
  vi.mocked(db.select).mockReturnValue({
    from: () => ({
      where: () => ({
        limit: async () => [user],
      }),
    }),
  } as never);
}

describe("theme-options allow-list helpers", () => {
  it("contains default styles within their respective allow-lists", () => {
    expect(BACKGROUND_STYLES).toContain(DEFAULT_BACKGROUND_STYLE);
    expect(COVER_STYLES).toContain(DEFAULT_COVER_STYLE);
  });

  it("validates background styles strictly", () => {
    for (const style of BACKGROUND_STYLES) {
      expect(isValidBackgroundStyle(style)).toBe(true);
    }
    expect(isValidBackgroundStyle("neon-plasma")).toBe(false);
    expect(isValidBackgroundStyle("")).toBe(false);
    expect(isValidBackgroundStyle(null)).toBe(false);
    expect(isValidBackgroundStyle(undefined)).toBe(false);
    expect(isValidBackgroundStyle(42)).toBe(false);
    expect(isValidBackgroundStyle("toString")).toBe(false);
    expect(isValidBackgroundStyle("__proto__")).toBe(false);
  });

  it("validates cover styles strictly", () => {
    for (const style of COVER_STYLES) {
      expect(isValidCoverStyle(style)).toBe(true);
    }
    expect(isValidCoverStyle("unknown-cover")).toBe(false);
    expect(isValidCoverStyle("")).toBe(false);
    expect(isValidCoverStyle(null)).toBe(false);
    expect(isValidCoverStyle(undefined)).toBe(false);
    expect(isValidCoverStyle({})).toBe(false);
    expect(isValidCoverStyle("constructor")).toBe(false);
    expect(isValidCoverStyle("__proto__")).toBe(false);
  });

  it("resolves invalid values to defaults and preserves valid values", () => {
    expect(resolveBackgroundStyle("contour")).toBe("contour");
    expect(resolveBackgroundStyle("invalid")).toBe(DEFAULT_BACKGROUND_STYLE);
    expect(resolveBackgroundStyle(undefined)).toBe(DEFAULT_BACKGROUND_STYLE);

    expect(resolveCoverStyle("star-chart")).toBe("star-chart");
    expect(resolveCoverStyle("invalid")).toBe(DEFAULT_COVER_STYLE);
    expect(resolveCoverStyle(null)).toBe(DEFAULT_COVER_STYLE);
  });
});

describe("GET /api/users/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as never);
    const res = await getPreferences();
    expect(res.status).toBe(401);
  });

  it("returns default background when preferences are empty or invalid", async () => {
    mockAuthUser({ ...mockUser, preferences: { background: "bogus" } });
    const res = await getPreferences();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      preferences: { background: DEFAULT_BACKGROUND_STYLE },
    });
  });

  it("returns the authenticated user's stored valid background", async () => {
    mockAuthUser({ ...mockUser, preferences: { background: "window-light" } });
    const res = await getPreferences();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      preferences: { background: "window-light" },
    });
  });

  it("returns masked 500 with no console logs on unexpected DB errors", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    vi.mocked(db.select).mockImplementation(() => {
      throw new Error("secret-db-connection-string");
    });

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await getPreferences();
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).not.toContain("secret-db-connection-string");
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("PATCH /api/users/preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as never);
    const req = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: JSON.stringify({ background: "contour" }),
    });
    const res = await patchPreferences(req);
    expect(res.status).toBe(401);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("returns 400 on malformed JSON or non-object body", async () => {
    mockAuthUser();

    const badJson = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: "{not-json",
    });
    expect((await patchPreferences(badJson)).status).toBe(400);

    const arrayBody = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: JSON.stringify(["contour"]),
    });
    expect((await patchPreferences(arrayBody)).status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("returns 400 when background is unknown or missing", async () => {
    mockAuthUser();

    const invalidReq = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: JSON.stringify({ background: "galactic-void" }),
    });
    const invalidRes = await patchPreferences(invalidReq);
    expect(invalidRes.status).toBe(400);

    const missingReq = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: JSON.stringify({}),
    });
    const missingRes = await patchPreferences(missingReq);
    expect(missingRes.status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("updates only the authenticated user's preferences and ignores spoofed fields", async () => {
    mockAuthUser({ ...mockUser, preferences: {} });

    let capturedSet: Record<string, unknown> | undefined;
    let capturedWhere: unknown;
    vi.mocked(db.update).mockReturnValue({
      set: (values: Record<string, unknown>) => {
        capturedSet = values;
        return {
          where: (condition: unknown) => {
            capturedWhere = condition;
            return {
              returning: async () => [
                { preferences: { background: "glyph-tide" } },
              ],
            };
          },
        };
      },
    } as never);

    const req = new NextRequest("http://localhost/api/users/preferences", {
      method: "PATCH",
      body: JSON.stringify({
        background: "glyph-tide",
        userId: "other-user-victim",
        id: "other-user-victim",
        extraField: "injected",
      }),
    });

    const res = await patchPreferences(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      preferences: { background: "glyph-tide" },
    });

    expect(capturedSet?.preferences).toEqual({ background: "glyph-tide" });
    const compiled = new PgDialect().sqlToQuery(capturedWhere as SQL);
    expect(compiled.params).toEqual([mockUser.id]);
    expect(compiled.params).not.toContain("other-user-victim");
  });

  it("enforces rate limiting with 429", async () => {
    mockAuthUser();
    vi.mocked(db.update).mockReturnValue({
      set: () => ({
        where: () => ({
          returning: async () => [{ preferences: { background: "contour" } }],
        }),
      }),
    } as never);

    let lastStatus = 0;
    for (let i = 0; i < 31; i++) {
      const req = new NextRequest("http://localhost/api/users/preferences", {
        method: "PATCH",
        body: JSON.stringify({ background: "contour" }),
      });
      const res = await patchPreferences(req);
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });

  it("returns masked 500 with no console logs when DB update throws", async () => {
    mockAuthUser();
    vi.mocked(db.update).mockReturnValue({
      set: () => ({
        where: () => ({
          returning: async () => {
            throw new Error("internal-pg-stack-trace");
          },
        }),
      }),
    } as never);

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const req = new NextRequest("http://localhost/api/users/preferences", {
        method: "PATCH",
        body: JSON.stringify({ background: "contour" }),
      });
      const res = await patchPreferences(req);
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error).not.toContain("internal-pg-stack-trace");
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("Group coverStyle API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/groups includes resolved coverStyle for each group", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: async () => [
                { id: "grp-1", name: "Physics", coverStyle: "orbit", role: "creator" },
                { id: "grp-2", name: "History", coverStyle: "invalid-style", role: "member" },
              ],
            }),
          }),
        }),
      } as never;
    });

    const res = await listGroups();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.groups[0].coverStyle).toBe("orbit");
    expect(json.groups[1].coverStyle).toBe(DEFAULT_COVER_STYLE);
  });

  it("GET /api/groups/[groupId] returns resolved coverStyle", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      if (selectCount === 2) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ id: "mem-1", role: "member", assetAccess: [] }],
              }),
            }),
          }),
        } as never;
      }
      if (selectCount === 3) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: "grp-1", name: "Chemistry", coverStyle: "molecule" },
              ],
            }),
          }),
        } as never;
      }
      return {
        from: () => ({
          innerJoin: () => ({
            where: async () => [],
          }),
        }),
      } as never;
    });

    const res = await getGroup(new NextRequest("http://localhost/api/groups/grp-1"), {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.group.coverStyle).toBe("molecule");
  });

  it("PATCH /api/groups/[groupId] returns 403 for non-creator updating coverStyle", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ creatorId: "another-creator" }],
          }),
        }),
      } as never;
    });

    const req = new NextRequest("http://localhost/api/groups/grp-1", {
      method: "PATCH",
      body: JSON.stringify({ coverStyle: "star-chart" }),
    });
    const res = await updateGroup(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(403);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("PATCH /api/groups/[groupId] returns 400 for invalid coverStyle", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ creatorId: mockUser.id }],
          }),
        }),
      } as never;
    });

    const req = new NextRequest("http://localhost/api/groups/grp-1", {
      method: "PATCH",
      body: JSON.stringify({ coverStyle: "not-a-cover" }),
    });
    const res = await updateGroup(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("PATCH /api/groups/[groupId] updates valid coverStyle and preserves youtubeUrl support", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ creatorId: mockUser.id }],
          }),
        }),
      } as never;
    });

    let capturedSet: Record<string, unknown> | undefined;
    const validYoutube = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    vi.mocked(db.update).mockReturnValue({
      set: (values: Record<string, unknown>) => {
        capturedSet = values;
        return {
          where: () => ({
            returning: async () => [
              {
                id: "grp-1",
                name: "Study Group",
                coverStyle: "library-shelf",
                youtubeUrl: validYoutube,
                creatorId: mockUser.id,
              },
            ],
          }),
        };
      },
    } as never);

    const req = new NextRequest("http://localhost/api/groups/grp-1", {
      method: "PATCH",
      body: JSON.stringify({
        coverStyle: "library-shelf",
        youtubeUrl: validYoutube,
      }),
    });
    const res = await updateGroup(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(capturedSet?.coverStyle).toBe("library-shelf");
    expect(capturedSet?.youtubeUrl).toBe(validYoutube);
    expect(json.group.coverStyle).toBe("library-shelf");
    expect(json.group.youtubeUrl).toBe(validYoutube);
  });

  it("PATCH /api/groups/[groupId] updates coverStyle alone without touching youtubeUrl", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: mockUser.clerkId } as never);
    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({ where: () => ({ limit: async () => [mockUser] }) }),
        } as never;
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ creatorId: mockUser.id }],
          }),
        }),
      } as never;
    });

    let capturedSet: Record<string, unknown> | undefined;
    vi.mocked(db.update).mockReturnValue({
      set: (values: Record<string, unknown>) => {
        capturedSet = values;
        return {
          where: () => ({
            returning: async () => [
              {
                id: "grp-1",
                name: "Study Group",
                coverStyle: "weave",
                youtubeUrl: "https://youtu.be/dQw4w9WgXcQ",
                creatorId: mockUser.id,
              },
            ],
          }),
        };
      },
    } as never);

    const req = new NextRequest("http://localhost/api/groups/grp-1", {
      method: "PATCH",
      body: JSON.stringify({ coverStyle: "weave" }),
    });
    const res = await updateGroup(req, {
      params: Promise.resolve({ groupId: "grp-1" }),
    });
    expect(res.status).toBe(200);
    expect(capturedSet?.coverStyle).toBe("weave");
    expect("youtubeUrl" in (capturedSet ?? {})).toBe(false);
    const json = await res.json();
    expect(json.group.coverStyle).toBe("weave");
  });
});
