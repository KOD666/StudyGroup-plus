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

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
  },
}));

// Mock lib/livekit
vi.mock("@/lib/livekit", () => ({
  LIVEKIT_TOKEN_TTL_SECONDS: 900,
  createLiveKitToken: vi.fn(
    async ({ roomName, identity }) => `mock.jwt.token.${roomName}.${identity}`
  ),
  getLiveKitConfig: vi.fn(() => ({
    url: "http://localhost:7880",
    apiKey: "devkey",
    apiSecret: "secret",
  })),
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { createLiveKitToken } from "@/lib/livekit";
import { POST as issueToken } from "@/app/api/livekit/token/route";

describe("POST /api/livekit/token (Item 9)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "user-uuid-1",
    clerkId: "clerk_123",
    name: "Arya Stark",
    email: "arya@example.com",
    avatarUrl: null,
  };

  const mockGroup = {
    id: "group-uuid-1",
    name: "Distributed Systems Study Group",
    creatorId: "user-creator-1",
    deletedAt: null,
  };

  it("returns 401 when caller is unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "group-uuid-1" }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when groupId is missing or empty", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [mockUser],
        }),
      }),
    } as any);

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "   " }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("groupId is required");
  });

  it("returns 400 for non-object JSON bodies (null, primitives, arrays)", async () => {
    for (const rawBody of ["null", "123", "[]"]) {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/livekit/token", {
        method: "POST",
        body: rawBody,
      });

      const res = await issueToken(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Invalid JSON body");
    }
  });

  it("returns 403 when caller is not a member of the group", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_123" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        // auth user lookup
        return {
          from: () => ({
            where: () => ({
              limit: async () => [mockUser],
            }),
          }),
        } as any;
      }
      // isGroupMember -> returns empty (not a member)
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "group-uuid-1" }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toContain("Forbidden: You are not a member");
  });

  it("returns 404 when group is not found or soft-deleted", async () => {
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
        // membership exists
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-uuid-1",
                    groupId: "group-uuid-1",
                    role: "member",
                  },
                ],
              }),
            }),
          }),
        } as any;
      }
      // group lookup -> not found or soft-deleted
      return {
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "group-uuid-1" }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error).toContain("Not Found");
  });

  it("returns 200 with LiveKit token when caller is a member", async () => {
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
        // membership exists
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-uuid-1",
                    groupId: "group-uuid-1",
                    role: "member",
                  },
                ],
              }),
            }),
          }),
        } as any;
      }
      // group exists
      return {
        from: () => ({
          where: () => ({
            limit: async () => [mockGroup],
          }),
        }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "group-uuid-1" }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.token).toContain("mock.jwt.token.group-uuid-1.user-uuid-1");
    expect(json.roomName).toBe("group-uuid-1");
    expect(json.url).toBe("http://localhost:7880");
    expect(json.livekitUrl).toBe("http://localhost:7880");
    expect(json.identity).toBe("user-uuid-1");
    expect(json.name).toBe("Arya Stark");
    expect(json.expiresIn).toBe(900);
    expect(createLiveKitToken).toHaveBeenCalledWith(
      expect.objectContaining({
        roomName: "group-uuid-1",
        identity: "user-uuid-1",
        ttlSeconds: 900,
      })
    );
  });

  it("returns 403 when a removed member attempts to obtain a new LiveKit token", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_removed" } as any);

    const removedUser = {
      ...mockUser,
      id: "user-removed-1",
      clerkId: "clerk_removed",
      name: "Removed User",
    };

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [removedUser],
            }),
          }),
        } as any;
      }
      // Membership deleted -> isGroupMember returns null/empty
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/livekit/token", {
      method: "POST",
      body: JSON.stringify({ groupId: "group-uuid-1" }),
    });

    const res = await issueToken(req);
    expect(res.status).toBe(403);
    expect(createLiveKitToken).not.toHaveBeenCalled();
  });
});

describe("getLiveKitConfig", () => {
  it("throws an explicit error in production if LIVEKIT_API_KEY or LIVEKIT_API_SECRET is missing", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("LIVEKIT_API_KEY", "");
      vi.stubEnv("LIVEKIT_API_SECRET", "");
      expect(() => actual.getLiveKitConfig()).toThrow(
        "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured in production"
      );

      vi.stubEnv("LIVEKIT_API_KEY", "prod_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "prod_secret");
      vi.stubEnv("LIVEKIT_URL", "");
      expect(() => actual.getLiveKitConfig()).toThrow(
        "LIVEKIT_URL must be configured in production"
      );

      vi.stubEnv("LIVEKIT_URL", "wss://studygroup.livekit.cloud");
      expect(actual.getLiveKitConfig()).toEqual({
        url: "wss://studygroup.livekit.cloud",
        apiKey: "prod_key",
        apiSecret: "prod_secret",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses dev fallback credentials in development and test", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_API_KEY", "");
      vi.stubEnv("LIVEKIT_API_SECRET", "");
      expect(actual.getLiveKitConfig()).toEqual({
        url: "http://localhost:7880",
        apiKey: "devkey",
        apiSecret: "secret",
      });

      vi.stubEnv("NODE_ENV", "development");
      expect(actual.getLiveKitConfig()).toEqual({
        url: "http://localhost:7880",
        apiKey: "devkey",
        apiSecret: "secret",
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("throws when LIVEKIT_API_KEY or LIVEKIT_API_SECRET is missing in staging or unset NODE_ENV", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    try {
      vi.stubEnv("LIVEKIT_API_KEY", "");
      vi.stubEnv("LIVEKIT_API_SECRET", "");

      vi.stubEnv("NODE_ENV", "staging");
      expect(() => actual.getLiveKitConfig()).toThrow(
        "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured"
      );

      vi.stubEnv("LIVEKIT_API_KEY", "stage_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "stage_secret");
      vi.stubEnv("LIVEKIT_URL", "");
      expect(() => actual.getLiveKitConfig()).toThrow(
        "LIVEKIT_URL must be configured outside development/test"
      );

      vi.stubEnv("LIVEKIT_API_KEY", "");
      vi.stubEnv("LIVEKIT_API_SECRET", "");
      vi.stubEnv("NODE_ENV", "");
      expect(() => actual.getLiveKitConfig()).toThrow(
        "LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be configured"
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("infra config hardening (S9-1)", () => {
  it("removes hardcoded secrets from infra configs and enforces Coturn peer blocks", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = process.cwd();

    const livekitYaml = fs.readFileSync(path.join(root, "infra/livekit.yaml"), "utf8");
    const dockerCompose = fs.readFileSync(path.join(root, "infra/docker-compose.yml"), "utf8");
    const coturnConf = fs.readFileSync(path.join(root, "infra/coturn.conf"), "utf8");

    expect(livekitYaml).not.toMatch(/^\s*devkey\s*:\s*secret\b/m);
    expect(livekitYaml).toContain("LIVEKIT_KEYS");

    expect(dockerCompose).not.toContain("devkey: secret");
    expect(dockerCompose).not.toContain("studygroup_turn_secret_dev");
    expect(dockerCompose).toContain("${LIVEKIT_KEYS:?");
    expect(dockerCompose).toContain("${TURN_STATIC_AUTH_SECRET:?");

    expect(coturnConf).not.toContain("studygroup_turn_secret_dev");
    expect(coturnConf).not.toMatch(/^\s*static-auth-secret\s*=/m);
    expect(coturnConf).toMatch(/^\s*no-multicast-peers\b/m);
    expect(coturnConf).toMatch(/^\s*no-loopback-peers\b/m);
    expect(coturnConf).toMatch(/^\s*no-tlsv1\b/m);
    expect(coturnConf).toMatch(/^\s*no-tlsv1_1\b/m);

    for (const cidr of [
      "0.0.0.0-0.255.255.255",
      "10.0.0.0-10.255.255.255",
      "100.64.0.0-100.127.255.255",
      "127.0.0.0-127.255.255.255",
      "169.254.0.0-169.254.255.255",
      "172.16.0.0-172.31.255.255",
      "192.168.0.0-192.168.255.255",
      "::1",
      "::ffff:0.0.0.0-::ffff:255.255.255.255",
      "fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    ]) {
      expect(coturnConf).toContain(`denied-peer-ip=${cidr}`);
    }
    expect(coturnConf).not.toMatch(/^\s*verbose\b/m);
  });
});

describe("createLiveKitToken", () => {
  it("issues a JWT with default 900-second (15 minute) TTL", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    const { TokenVerifier } = await import("livekit-server-sdk");

    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_API_KEY", "test_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "test_secret_at_least_32_bytes_long");

      const jwt = await actual.createLiveKitToken({
        roomName: "group-uuid-1",
        identity: "user-uuid-1",
        name: "Arya Stark",
      });

      const verifier = new TokenVerifier(
        "test_key",
        "test_secret_at_least_32_bytes_long"
      );
      const claims = await verifier.verify(jwt);
      expect(claims.sub).toBe("user-uuid-1");
      expect(claims.video?.room).toBe("group-uuid-1");
      expect(claims.video?.roomJoin).toBe(true);
      expect(claims.exp).toBeDefined();
      expect(claims.nbf).toBeDefined();
      expect((claims.exp as number) - (claims.nbf as number)).toBe(900);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("removeLiveKitParticipant", () => {
  beforeEach(() => {
    mockRemoveParticipant.mockReset();
    mockRoomServiceClientCtor.mockReset();
  });

  it("converts wss:// LIVEKIT_URL to https:// and calls removeParticipant(roomName, identity)", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    mockRemoveParticipant.mockResolvedValue(undefined);

    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_URL", "wss://studygroup.livekit.cloud");
      vi.stubEnv("LIVEKIT_API_KEY", "lk_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "lk_secret");

      await actual.removeLiveKitParticipant("group-123", "user-456");

      expect(mockRoomServiceClientCtor).toHaveBeenCalledWith(
        "https://studygroup.livekit.cloud",
        "lk_key",
        "lk_secret"
      );
      expect(mockRemoveParticipant).toHaveBeenCalledWith(
        "group-123",
        "user-456"
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("converts ws:// LIVEKIT_URL to http:// when calling RoomServiceClient", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    mockRemoveParticipant.mockResolvedValue(undefined);

    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_URL", "ws://localhost:7880");
      vi.stubEnv("LIVEKIT_API_KEY", "devkey");
      vi.stubEnv("LIVEKIT_API_SECRET", "secret");

      await actual.removeLiveKitParticipant("group-123", "user-456");

      expect(mockRoomServiceClientCtor).toHaveBeenCalledWith(
        "http://localhost:7880",
        "devkey",
        "secret"
      );
      expect(mockRemoveParticipant).toHaveBeenCalledWith(
        "group-123",
        "user-456"
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("resolves gracefully when LiveKit returns 404 not_found", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    const { ServerError } = await import("livekit-server-sdk");
    mockRemoveParticipant.mockRejectedValue(
      new ServerError("Not Found", "participant does not exist", 404, "not_found")
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubEnv("NODE_ENV", "test");
      await expect(
        actual.removeLiveKitParticipant("group-123", "user-456")
      ).resolves.toBeUndefined();
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("resolves gracefully when LiveKit is unreachable and logs only safe IDs", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    mockRemoveParticipant.mockRejectedValue(
      new TypeError("fetch failed: ECONNREFUSED secret_leak_should_not_appear")
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_API_KEY", "super_secret_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "super_secret_value");

      await expect(
        actual.removeLiveKitParticipant("group-123", "user-456")
      ).resolves.toBeUndefined();

      expect(warnSpy).toHaveBeenCalled();
      const loggedOutput = JSON.stringify(warnSpy.mock.calls);
      expect(loggedOutput).toContain("group-123");
      expect(loggedOutput).toContain("user-456");
      expect(loggedOutput).not.toContain("super_secret_key");
      expect(loggedOutput).not.toContain("super_secret_value");
      expect(loggedOutput).not.toContain("secret_leak_should_not_appear");
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});

describe("deleteLiveKitRoom", () => {
  beforeEach(() => {
    mockDeleteRoom.mockReset();
    mockRoomServiceClientCtor.mockReset();
  });

  it("calls RoomServiceClient.deleteRoom with converted HTTP(S) URL", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    mockDeleteRoom.mockResolvedValue(undefined);

    try {
      vi.stubEnv("NODE_ENV", "test");
      vi.stubEnv("LIVEKIT_URL", "wss://studygroup.livekit.cloud");
      vi.stubEnv("LIVEKIT_API_KEY", "lk_key");
      vi.stubEnv("LIVEKIT_API_SECRET", "lk_secret");

      await actual.deleteLiveKitRoom("group-123");

      expect(mockRoomServiceClientCtor).toHaveBeenCalledWith(
        "https://studygroup.livekit.cloud",
        "lk_key",
        "lk_secret"
      );
      expect(mockDeleteRoom).toHaveBeenCalledWith("group-123");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("resolves gracefully when LiveKit returns 404 not_found or is unreachable", async () => {
    const actual = await vi.importActual<typeof import("@/lib/livekit")>(
      "@/lib/livekit"
    );
    const { ServerError } = await import("livekit-server-sdk");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      vi.stubEnv("NODE_ENV", "test");
      mockDeleteRoom.mockRejectedValueOnce(
        new ServerError("Not Found", "room does not exist", 404, "not_found")
      );
      await expect(actual.deleteLiveKitRoom("group-123")).resolves.toBeUndefined();
      expect(warnSpy).not.toHaveBeenCalled();

      mockDeleteRoom.mockRejectedValueOnce(new TypeError("fetch failed"));
      await expect(actual.deleteLiveKitRoom("group-123")).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
