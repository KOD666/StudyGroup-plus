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
    getPresignedDownloadUrl: vi.fn(
      async (key: string) => `https://r2.example.com/${key}?download=true`
    ),
    verifyUploadedR2Object: vi.fn(async () => ({
      valid: true,
      sizeBytes: 2048,
    })),
    deleteR2Object: vi.fn(async () => {}),
  };
});

// Mock DB
vi.mock("@/lib/db", () => {
  return {
    db: {
      select: vi.fn(),
      insert: vi.fn(),
      update: vi.fn(),
    },
  };
});

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import {
  deleteR2Object,
  signUploadRegistrationToken,
  verifyUploadedR2Object,
} from "@/lib/r2";
import { POST as createAsset, GET as listAssets } from "@/app/api/assets/route";
import {
  GET as getAsset,
  DELETE as deleteAsset,
} from "@/app/api/assets/[assetId]/route";
import { GET as downloadAsset } from "@/app/api/assets/[assetId]/download/route";

describe("Assets API Suite (Item 8)", () => {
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

  const mockAsset = {
    id: "asset-1",
    groupId: "group-1",
    uploaderId: "user-1",
    title: "Operating Systems Notes.pdf",
    fileType: "pdf",
    sizeBytes: 2048,
    r2Key: "assets/os-notes-uuid.pdf",
    mimeType: "application/pdf",
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };

  describe("POST /api/assets", () => {
    it("returns 401 when caller is unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: null } as any);

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Notes.pdf",
          fileType: "pdf",
          sizeBytes: 1024,
          r2Key: "assets/notes.pdf",
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(401);
    });

    it("returns 400 when body is invalid or missing required fields", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          // missing title, fileType, sizeBytes, r2Key
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Validation Error");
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

        const req = new NextRequest("http://localhost/api/assets", {
          method: "POST",
          body: rawBody,
        });

        const res = await createAsset(req);
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toContain("Invalid JSON body");
      }
    });

    it("returns 400 when fileType is invalid", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Dangerous script",
          fileType: "sh",
          sizeBytes: 100,
          r2Key: "assets/dangerous.sh",
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("fileType must be one of");
    });

    it("returns 403 when caller is not a member of the group", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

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
        // isGroupMember lookup -> not a member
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

      const uploadToken = signUploadRegistrationToken({
        r2Key: "assets/notes.pdf",
        groupId: "group-1",
        userId: "user-1",
        fileType: "pdf",
        sizeBytes: 1024,
      });

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Notes.pdf",
          fileType: "pdf",
          sizeBytes: 1024,
          r2Key: "assets/notes.pdf",
          uploadToken,
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Forbidden");
    });

    it("returns 403 when uploadToken is missing or empty", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      for (const badToken of [undefined, "", "   ", 12345]) {
        const req = new NextRequest("http://localhost/api/assets", {
          method: "POST",
          body: JSON.stringify({
            groupId: "group-1",
            title: "Notes.pdf",
            fileType: "pdf",
            sizeBytes: 1024,
            r2Key: "assets/notes.pdf",
            ...(badToken !== undefined ? { uploadToken: badToken } : {}),
          }),
        });

        const res = await createAsset(req);
        expect(res.status).toBe(403);
      }
    });

    it("returns 400 when r2Key is outside assets/ prefix (e.g. chat/ or transcripts/)", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
      vi.mocked(db.select).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [mockUser],
          }),
        }),
      } as any);

      for (const foreignKey of [
        "chat/session-chat.json",
        "transcripts/meeting.txt",
        "other/file.pdf",
      ]) {
        const uploadToken = signUploadRegistrationToken({
          r2Key: foreignKey,
          groupId: "group-1",
          userId: "user-1",
          fileType: "md",
          sizeBytes: 1024,
        });

        const req = new NextRequest("http://localhost/api/assets", {
          method: "POST",
          body: JSON.stringify({
            groupId: "group-1",
            title: "Secret",
            fileType: "md",
            sizeBytes: 1024,
            r2Key: foreignKey,
            uploadToken,
          }),
        });

        const res = await createAsset(req);
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toContain("Invalid r2Key");
      }
    });

    it("returns 409 when r2Key is already registered and does not delete existing object", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [{ id: "group-1" }] }),
            }),
          } as any;
        }
        // existing asset with same r2Key
        return {
          from: () => ({
            where: () => ({ limit: async () => [{ id: "existing-asset" }] }),
          }),
        } as any;
      });

      const uploadToken = signUploadRegistrationToken({
        r2Key: "assets/os-notes-uuid.pdf",
        groupId: "group-1",
        userId: "user-1",
        fileType: "pdf",
        sizeBytes: 2048,
      });

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Operating Systems Notes.pdf",
          fileType: "pdf",
          sizeBytes: 2048,
          r2Key: "assets/os-notes-uuid.pdf",
          uploadToken,
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(409);
      expect(db.insert).not.toHaveBeenCalled();
      expect(deleteR2Object).not.toHaveBeenCalled();
    });

    it("deletes object and returns 400 when uploaded object fails real size/content verification", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [{ id: "group-1" }] }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({ limit: async () => [] }),
          }),
        } as any;
      });

      vi.mocked(verifyUploadedR2Object).mockResolvedValueOnce({
        valid: false,
        missing: false,
        error: "Validation Error: File content is not a valid PDF",
      });

      const uploadToken = signUploadRegistrationToken({
        r2Key: "assets/fake.pdf",
        groupId: "group-1",
        userId: "user-1",
        fileType: "pdf",
        sizeBytes: 2048,
      });

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Fake.pdf",
          fileType: "pdf",
          sizeBytes: 2048,
          r2Key: "assets/fake.pdf",
          uploadToken,
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(400);
      expect(deleteR2Object).toHaveBeenCalledWith("assets/fake.pdf");
      expect(db.insert).not.toHaveBeenCalled();
    });

    it("returns 400 when uploaded object is missing in storage and returns 409 on concurrent 23505 insert conflict", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      const mockPreInsertQueries = () => {
        let selectCount = 0;
        vi.mocked(db.select).mockImplementation(() => {
          selectCount++;
          if (selectCount === 1) {
            return {
              from: () => ({
                where: () => ({ limit: async () => [mockUser] }),
              }),
            } as any;
          }
          if (selectCount === 2) {
            return {
              from: () => ({
                innerJoin: () => ({
                  where: () => ({
                    limit: async () => [
                      { id: "mem-1", userId: "user-1", groupId: "group-1" },
                    ],
                  }),
                }),
              }),
            } as any;
          }
          if (selectCount === 3) {
            return {
              from: () => ({
                where: () => ({ limit: async () => [{ id: "group-1" }] }),
              }),
            } as any;
          }
          return {
            from: () => ({
              where: () => ({ limit: async () => [] }),
            }),
          } as any;
        });
      };

      // Missing object
      mockPreInsertQueries();
      vi.mocked(verifyUploadedR2Object).mockResolvedValueOnce({
        valid: false,
        missing: true,
        error: "Validation Error: Uploaded file not found in storage",
      });

      const tok = signUploadRegistrationToken({
        r2Key: "assets/missing.pdf",
        groupId: "group-1",
        userId: "user-1",
        fileType: "pdf",
        sizeBytes: 2048,
      });

      const missingRes = await createAsset(
        new NextRequest("http://localhost/api/assets", {
          method: "POST",
          body: JSON.stringify({
            groupId: "group-1",
            title: "Missing.pdf",
            fileType: "pdf",
            sizeBytes: 2048,
            r2Key: "assets/missing.pdf",
            uploadToken: tok,
          }),
        })
      );
      expect(missingRes.status).toBe(400);
      expect(deleteR2Object).not.toHaveBeenCalled();

      // Concurrent 23505 conflict
      mockPreInsertQueries();
      vi.mocked(db.insert).mockReturnValue({
        values: () => ({
          returning: async () => {
            throw Object.assign(new Error("duplicate key"), { code: "23505" });
          },
        }),
      } as any);

      const raceRes = await createAsset(
        new NextRequest("http://localhost/api/assets", {
          method: "POST",
          body: JSON.stringify({
            groupId: "group-1",
            title: "Race.pdf",
            fileType: "pdf",
            sizeBytes: 2048,
            r2Key: "assets/missing.pdf",
            uploadToken: tok,
          }),
        })
      );
      expect(raceRes.status).toBe(409);
      expect(deleteR2Object).not.toHaveBeenCalled();
    });

    it("creates asset successfully when caller is a member", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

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
          // isGroupMember
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1" },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // group exists
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "group-1" }],
              }),
            }),
          } as any;
        }
        // no existing asset with this r2Key
        return {
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        } as any;
      });

      vi.mocked(db.insert).mockReturnValue({
        values: () => ({
          returning: async () => [mockAsset],
        }),
      } as any);

      const uploadToken = signUploadRegistrationToken({
        r2Key: "assets/os-notes-uuid.pdf",
        groupId: "group-1",
        userId: "user-1",
        fileType: "pdf",
        sizeBytes: 2048,
      });

      const req = new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({
          groupId: "group-1",
          title: "Operating Systems Notes.pdf",
          fileType: "pdf",
          sizeBytes: 2048,
          r2Key: "assets/os-notes-uuid.pdf",
          mimeType: "application/pdf",
          uploadToken,
        }),
      });

      const res = await createAsset(req);
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.asset.id).toBe("asset-1");
      expect(json.asset.title).toBe("Operating Systems Notes.pdf");
      expect(after).toHaveBeenCalledTimes(1);
      expect(db.select).toHaveBeenCalledTimes(6);
    });
  });

  describe("GET /api/assets?groupId=...", () => {
    it("returns 403 when caller is not in the group", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        // getGroupMembership returns null
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({ limit: async () => [] }),
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/assets?groupId=group-1"
      );
      const res = await listAssets(req);
      expect(res.status).toBe(403);
    });

    it("returns group assets with canAccess flags", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // membership
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      id: "mem-1",
                      userId: "user-1",
                      groupId: "group-1",
                      role: "member",
                      assetAccess: ["asset-permitted"],
                    },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // group exists
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "group-1", creatorId: "creator-99" }],
              }),
            }),
          } as any;
        }
        // assets list
        return {
          from: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  id: "asset-permitted",
                  groupId: "group-1",
                  uploaderId: "other-user",
                  title: "Permitted.pdf",
                },
                {
                  id: "asset-forbidden",
                  groupId: "group-1",
                  uploaderId: "other-user",
                  title: "Forbidden.pdf",
                },
              ],
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/assets?groupId=group-1"
      );
      const res = await listAssets(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.assets).toHaveLength(2);
      expect(json.assets[0].canAccess).toBe(true);
      expect(json.assets[1].canAccess).toBe(false);
    });

    it("exposes indexStatus and indexError on GET /api/assets?groupId=...", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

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
                  limit: async () => [
                    { id: "mem-1", userId: "user-1", groupId: "group-1", role: "member", assetAccess: [] },
                  ],
                }),
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [{ id: "group-1", creatorId: "creator-99" }] }),
            }),
          } as any;
        }
        return {
          from: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  ...mockAsset,
                  indexStatus: "failed",
                  indexError: "Could not parse PDF",
                  indexedAt: null,
                },
              ],
            }),
          }),
        } as any;
      });

      const res = await listAssets(new NextRequest("http://localhost/api/assets?groupId=group-1"));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.assets[0]).toMatchObject({
        indexStatus: "failed",
        indexError: "Could not parse PDF",
      });
    });
  });

  describe("GET /api/assets/[assetId]", () => {
    it("returns 404 if asset does not exist", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        // asset lookup -> not found
        return {
          from: () => ({
            where: () => ({ limit: async () => [] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/assets/asset-non-existent"
      );
      const res = await getAsset(req, {
        params: Promise.resolve({ assetId: "asset-non-existent" }),
      });
      expect(res.status).toBe(404);
    });

    it("returns 403 if caller lacks access to the asset", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // asset lookup (uploader is someone else)
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  { ...mockAsset, uploaderId: "other-uploader" },
                ],
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // canAccessAsset -> asset lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  { ...mockAsset, uploaderId: "other-uploader" },
                ],
              }),
            }),
          } as any;
        }
        if (selectCount === 4) {
          // canAccessAsset -> isGroupCreator
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ creatorId: "creator-other" }],
              }),
            }),
          } as any;
        }
        // canAccessAsset -> getGroupMembership (not delegated)
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-1",
                    groupId: "group-1",
                    role: "member",
                    assetAccess: [],
                  },
                ],
              }),
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/assets/asset-1");
      const res = await getAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Forbidden");
    });

    it("returns 200 when caller is the uploader", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        // asset lookup + active membership (uploader is user-1)
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-1",
                    groupId: "group-1",
                    role: "member",
                    assetAccess: [],
                  },
                ],
              }),
            }),
            where: () => ({ limit: async () => [mockAsset] }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/assets/asset-1");
      const res = await getAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.asset.id).toBe("asset-1");
    });
  });

  describe("GET /api/assets/[assetId]/download", () => {
    it("returns 403 when caller lacks access", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // asset lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  { ...mockAsset, uploaderId: "other-uploader" },
                ],
              }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // canAccessAsset -> asset lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  { ...mockAsset, uploaderId: "other-uploader" },
                ],
              }),
            }),
          } as any;
        }
        if (selectCount === 4) {
          // canAccessAsset -> isGroupCreator
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ creatorId: "creator-other" }],
              }),
            }),
          } as any;
        }
        // membership without access
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-1",
                    groupId: "group-1",
                    role: "member",
                    assetAccess: [],
                  },
                ],
              }),
            }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/assets/asset-1/download"
      );
      const res = await downloadAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(403);
    });

    it("returns 200 with presigned download URL when caller has access", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        // asset lookup + active membership (uploader is user-1)
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-1",
                    groupId: "group-1",
                    role: "member",
                    assetAccess: [],
                  },
                ],
              }),
            }),
            where: () => ({ limit: async () => [mockAsset] }),
          }),
        } as any;
      });

      const req = new NextRequest(
        "http://localhost/api/assets/asset-1/download"
      );
      const res = await downloadAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.downloadUrl).toContain("download=true");
      expect(json.filename).toBe("Operating Systems Notes.pdf");
      expect(json.expiresIn).toBe(3600);
    });
  });

  describe("DELETE /api/assets/[assetId]", () => {
    it("returns 403 when caller is neither uploader nor creator", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // asset lookup (uploader is someone else)
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ ...mockAsset, uploaderId: "other-user" }],
              }),
            }),
          } as any;
        }
        // isGroupCreator check (creator is someone else)
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ creatorId: "creator-user-2" }],
            }),
          }),
        } as any;
      });

      const req = new NextRequest("http://localhost/api/assets/asset-1", {
        method: "DELETE",
      });
      const res = await deleteAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error).toContain("Only the asset uploader or group creator");
    });

    it("successfully soft-deletes asset when caller is the uploader", async () => {
      vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);

      let selectCount = 0;
      vi.mocked(db.select).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockUser] }),
            }),
          } as any;
        }
        if (selectCount === 2) {
          // asset lookup
          return {
            from: () => ({
              where: () => ({ limit: async () => [mockAsset] }),
            }),
          } as any;
        }
        if (selectCount === 3) {
          // isGroupCreator
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ creatorId: "other-creator" }],
              }),
            }),
          } as any;
        }
        // isGroupMember check for uploader
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "mem-1",
                    userId: "user-1",
                    groupId: "group-1",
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
      vi.mocked(db.update).mockReturnValue({
        set: (payload: any) => {
          updatedPayload = payload;
          return {
            where: async () => [{ id: "asset-1" }],
          };
        },
      } as any);

      const req = new NextRequest("http://localhost/api/assets/asset-1", {
        method: "DELETE",
      });
      const res = await deleteAsset(req, {
        params: Promise.resolve({ assetId: "asset-1" }),
      });
      expect(res.status).toBe(200);
      expect(updatedPayload.deletedAt).toBeDefined();
    });
  });
});
