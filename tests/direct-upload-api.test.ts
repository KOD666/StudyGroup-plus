import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, after } from "next/server";

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: vi.fn() };
});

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
      (_prefix: string, ext: string) => `assets/test-uuid${ext}`
    ),
    putR2Blob: vi.fn(async () => {}),
    deleteR2Object: vi.fn(async () => {}),
    getR2Blob: vi.fn(async (key: string) => {
      if (key.includes("not-found")) return null;
      return {
        buffer: Buffer.from("%PDF-1.4 sample content"),
        contentType: "application/pdf",
      };
    }),
  };
});

// Mock notifications
vi.mock("@/lib/notifications", () => ({
  notifyAssetUploaded: vi.fn(async () => {}),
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
import { putR2Blob, deleteR2Object } from "@/lib/r2";
import { POST as directUpload } from "@/app/api/assets/direct-upload/route";
import { GET as getRawAsset } from "@/app/api/assets/[assetId]/raw/route";

describe("Direct Upload & Raw Asset APIs", () => {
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

  it("POST /api/assets/direct-upload returns 401 when caller is unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);

    const formData = new FormData();
    formData.append("groupId", "group-1");
    formData.append(
      "file",
      new File(["%PDF-1.4 dummy"], "notes.pdf", { type: "application/pdf" })
    );

    const req = new NextRequest("http://localhost/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const res = await directUpload(req);
    expect(res.status).toBe(401);
  });

  it("POST /api/assets/direct-upload returns 400 when missing required file or groupId", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [mockUser],
        }),
      }),
    } as any);

    const formData = new FormData();
    formData.append("groupId", "group-1");
    // Missing file

    const req = new NextRequest("http://localhost/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const res = await directUpload(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("file is required");
  });

  it("POST /api/assets/direct-upload returns 400 when file extension is forbidden", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
    vi.mocked(db.select).mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [mockUser],
        }),
      }),
    } as any);

    const formData = new FormData();
    formData.append("groupId", "group-1");
    formData.append(
      "file",
      new File(["bad content"], "malware.exe", {
        type: "application/x-msdownload",
      })
    );

    const req = new NextRequest("http://localhost/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const res = await directUpload(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("Unsupported file type");
  });

  it("POST /api/assets/direct-upload returns 400 when PDF file does not have valid magic bytes", async () => {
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

    const formData = new FormData();
    formData.append("groupId", "group-1");
    formData.append(
      "file",
      new File(["not a real pdf content"], "corrupt.pdf", {
        type: "application/pdf",
      })
    );

    const req = new NextRequest("http://localhost/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const res = await directUpload(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("not a valid PDF");
  });

  it("POST /api/assets/direct-upload rejects binary/invalid UTF-8 disguised as .md and deletes blob if DB insert fails", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

    const mockMemberAndGroup = () => {
      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        const whereObj = {
          where: () => ({
            limit: async () => [
              selectCount === 1
                ? mockUser
                : selectCount === 2
                  ? { id: "mem-1", userId: "user-1", groupId: "group-1" }
                  : { id: "group-1", name: "CS Study Group" },
            ],
          }),
        };
        return {
          from: () => ({ ...whereObj, innerJoin: () => whereObj }),
        } as any;
      });
    };

    mockMemberAndGroup();
    const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0x00, 0x41]);
    const badMdForm = new FormData();
    badMdForm.append("groupId", "group-1");
    badMdForm.append(
      "file",
      new File([invalidUtf8], "binary.md", { type: "text/markdown" })
    );
    const badMdRes = await directUpload(
      new NextRequest("http://localhost/api/assets/direct-upload", {
        method: "POST",
        body: badMdForm,
      })
    );
    expect(badMdRes.status).toBe(400);

    // DB insert failure should roll back uploaded blob
    mockMemberAndGroup();
    vi.mocked(db.insert).mockReturnValue({
      values: () => ({
        returning: async () => {
          throw new Error("DB error");
        },
      }),
    } as any);

    const validPdfForm = new FormData();
    validPdfForm.append("groupId", "group-1");
    validPdfForm.append(
      "file",
      new File(["%PDF-1.4 valid"], "notes.pdf", { type: "application/pdf" })
    );
    const failRes = await directUpload(
      new NextRequest("http://localhost/api/assets/direct-upload", {
        method: "POST",
        body: validPdfForm,
      })
    );
    expect(failRes.status).toBe(500);
    expect(deleteR2Object).toHaveBeenCalledWith("assets/test-uuid.pdf");
  });

  it("POST /api/assets/direct-upload succeeds with valid PDF, saving to storage and DB", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      const whereObj = {
        where: () => ({
          limit: async () => [
            selectCount === 1
              ? mockUser
              : selectCount === 2
                ? { id: "mem-1", userId: "user-1", groupId: "group-1" }
                : { id: "group-1", name: "CS Study Group" },
          ],
        }),
      };
      return {
        from: () => ({ ...whereObj, innerJoin: () => whereObj }),
      } as any;
    });

    const mockCreatedAsset = {
      id: "asset-1",
      groupId: "group-1",
      uploaderId: "user-1",
      title: "Lecture Notes",
      fileType: "pdf",
      sizeBytes: 15,
      r2Key: "assets/test-uuid.pdf",
      mimeType: "application/pdf",
    };

    vi.mocked(db.insert).mockReturnValue({
      values: () => ({
        returning: async () => [mockCreatedAsset],
      }),
    } as any);

    const formData = new FormData();
    formData.append("groupId", "group-1");
    formData.append("title", "Lecture Notes");
    formData.append(
      "file",
      new File(["%PDF-1.4 valid"], "lecture.pdf", {
        type: "application/pdf",
      })
    );

    const req = new NextRequest("http://localhost/api/assets/direct-upload", {
      method: "POST",
      body: formData,
    });

    const res = await directUpload(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.asset.id).toBe("asset-1");
    expect(putR2Blob).toHaveBeenCalledWith(
      "assets/test-uuid.pdf",
      expect.any(Buffer),
      "application/pdf"
    );
    expect(after).toHaveBeenCalledTimes(1);
  });

  it("GET /api/assets/[assetId]/raw streams asset with correct headers when user has access", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

    let selectCount = 0;
    vi.mocked(db.select).mockImplementation(() => {
      selectCount++;
      const row =
        selectCount === 1
          ? mockUser
          : selectCount === 5
            ? {
                id: "mem-1",
                userId: "user-1",
                groupId: "group-1",
                role: "member",
                assetAccess: [],
              }
            : {
                id: "asset-1",
                groupId: "group-1",
                uploaderId: "user-1",
                title: "Test Doc",
                fileType: "pdf",
                r2Key: "assets/test.pdf",
                mimeType: "application/pdf",
              };
      const whereObj = { where: () => ({ limit: async () => [row] }) };
      return { from: () => ({ ...whereObj, innerJoin: () => whereObj }) } as any;
    });

    const req = new NextRequest("http://localhost/api/assets/asset-1/raw");
    const res = await getRawAsset(req, {
      params: Promise.resolve({ assetId: "asset-1" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toContain("inline");
  });
});
