import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock @clerk/nextjs/server
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
}));

// Mock lib/r2
vi.mock("@/lib/r2", async () => {
  const actual = await vi.importActual<typeof import("@/lib/r2")>("@/lib/r2");
  return {
    ...actual,
    generateRandomR2Key: vi.fn(
      (_prefix: string, ext: string) => `assets/test-random-uuid${ext}`
    ),
    getPresignedUploadUrl: vi.fn(
      async (key: string) => `https://r2.example.com/${key}?signed=true`
    ),
  };
});

// Mock DB
vi.mock("@/lib/db", () => ({
  db: {
    select: vi.fn(),
  },
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { POST as getUploadUrl } from "@/app/api/assets/upload-url/route";

describe("POST /api/assets/upload-url", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockUser = {
    id: "user-1",
    clerkId: "clerk_1",
    name: "Arya",
    email: "arya@example.com",
    avatarUrl: null,
  };

  it("returns 401 when caller is unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);

    const req = new NextRequest("http://localhost/api/assets/upload-url", {
      method: "POST",
      body: JSON.stringify({
        groupId: "group-1",
        filename: "notes.pdf",
        sizeBytes: 1024,
      }),
    });

    const res = await getUploadUrl(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when file size exceeds 5MB limit (e.g. 6MB)", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [mockUser],
        }),
      }),
    } as any);

    const sixMegabytes = 6 * 1024 * 1024;
    const req = new NextRequest("http://localhost/api/assets/upload-url", {
      method: "POST",
      body: JSON.stringify({
        groupId: "group-1",
        filename: "large-book.pdf",
        sizeBytes: sixMegabytes,
      }),
    });

    const res = await getUploadUrl(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("exceeds the maximum allowed limit of 5MB");
  });

  it("returns 400 for non-object JSON bodies (null, primitives, arrays)", async () => {
    for (const rawBody of ["null", "123", "[]", '"hello"']) {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/assets/upload-url", {
        method: "POST",
        body: rawBody,
      });

      const res = await getUploadUrl(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Invalid JSON body");
    }
  });

  it("returns 400 when sizeBytes is non-integer, null, or NaN", async () => {
    for (const badSize of [10.5, null, Number.NaN, "1024", 0, -5]) {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/assets/upload-url", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          filename: "notes.pdf",
          sizeBytes: badSize,
        }),
      });

      const res = await getUploadUrl(req);
      expect(res.status).toBe(400);
    }
  });

  it("returns 400 when file type is not permitted (e.g. .exe or .zip)", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [mockUser],
        }),
      }),
    } as any);

    const req = new NextRequest("http://localhost/api/assets/upload-url", {
      method: "POST",
      body: JSON.stringify({
        groupId: "group-1",
        filename: "malware.exe",
        sizeBytes: 1024,
      }),
    });

    const res = await getUploadUrl(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("Unsupported file type");
  });

  it("returns 403 when caller is not a member of the group", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      const whereObj = {
        where: () => ({
          limit: async () => (selectCount === 1 ? [mockUser] : []), // Not a member
        }),
      };
      return {
        from: () => ({ ...whereObj, innerJoin: () => whereObj }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/assets/upload-url", {
      method: "POST",
      body: JSON.stringify({
        groupId: "group-1",
        filename: "chapter1.pdf",
        sizeBytes: 2 * 1024 * 1024,
      }),
    });

    const res = await getUploadUrl(req);
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toContain("Forbidden");
  });

  it("returns 200 with presigned URL and random unguessable key for valid file", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      const whereObj = {
        where: () => ({
          limit: async () => [
            selectCount === 1
              ? mockUser
              : { id: "mem-1", userId: "user-1", groupId: "group-1" },
          ],
        }),
      };
      return {
        from: () => ({ ...whereObj, innerJoin: () => whereObj }),
      } as any;
    });

    const req = new NextRequest("http://localhost/api/assets/upload-url", {
      method: "POST",
      body: JSON.stringify({
        groupId: "group-1",
        filename: "lecture-notes.md",
        sizeBytes: 15000,
      }),
    });

    const res = await getUploadUrl(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.uploadUrl).toBeDefined();
    expect(json.r2Key).toContain("assets/test-random-uuid.md");
    expect(json.fileType).toBe("md");
  });
});
