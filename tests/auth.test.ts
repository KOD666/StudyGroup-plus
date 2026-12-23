import { describe, it, expect, vi, beforeEach } from "vitest";
import { requireAuth } from "@/lib/auth";
import { DatabaseInstance } from "@/lib/db";
import { User } from "@/models";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

import { auth, currentUser } from "@clerk/nextjs/server";

describe("lib/auth.ts (requireAuth)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser: User = {
    id: "user-uuid-1",
    clerkId: "user_clerk_123",
    name: "Arya Tester",
    email: "arya@example.com",
    avatarUrl: null,
    preferences: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it("returns 401 if caller is not authenticated in Clerk", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);

    const result = await requireAuth();
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.response.status).toBe(401);
      const body = await result.response.json();
      expect(body.error).toContain("Unauthorized");
    }
  });

  it("returns 401 if auth() throws an unexpected error", async () => {
    vi.mocked(auth).mockRejectedValue(new Error("Clerk session failed"));

    const result = await requireAuth();
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.response.status).toBe(401);
    }
  });

  it("returns success: true and user context when user exists in DB", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "user_clerk_123" } as any);

    const mockDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      }),
    } as unknown as DatabaseInstance;

    const result = await requireAuth(mockDb);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.context.userId).toBe("user-uuid-1");
      expect(result.context.clerkId).toBe("user_clerk_123");
      expect(result.context.user.email).toBe("arya@example.com");
    }
  });

  it("syncs user profile from Clerk if user does not exist in DB", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "user_clerk_new" } as any);
    vi.mocked(currentUser).mockResolvedValue({
      id: "user_clerk_new",
      fullName: "New User",
      emailAddresses: [{ id: "email_1", emailAddress: "new@example.com" }],
      primaryEmailAddressId: "email_1",
      imageUrl: "https://example.com/avatar.jpg",
    } as any);

    const newUser: User = {
      id: "user-uuid-new",
      clerkId: "user_clerk_new",
      name: "New User",
      email: "new@example.com",
      avatarUrl: "https://example.com/avatar.jpg",
      preferences: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }),
      insert: () => ({
        values: () => ({
          returning: async () => [newUser],
        }),
      }),
    } as unknown as DatabaseInstance;

    const result = await requireAuth(mockDb);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.context.userId).toBe("user-uuid-new");
      expect(result.context.clerkId).toBe("user_clerk_new");
      expect(result.context.user.name).toBe("New User");
    }
  });
});
