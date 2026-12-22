import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(async () => ({ userId: "clerk_1" })),
  currentUser: vi.fn(),
}));
vi.mock("@/lib/permissions", () => ({
  isGroupMember: vi.fn(async () => true),
  isGroupCreator: vi.fn(async () => false),
  getGroupMembership: vi.fn(async () => ({
    id: "mem-1",
    userId: "user-1",
    groupId: "group-1",
    role: "member",
    assetAccess: ["asset-allowed"],
  })),
  canAccessAsset: vi.fn(async (_u: string, id: string) => id === "asset-allowed"),
}));
vi.mock("@/lib/notifications", () => ({ notifyAssetUploaded: vi.fn(async () => {}) }));
vi.mock("@/lib/rag/indexer", () => ({
  indexAssetSafe: vi.fn(async () => {}),
  scheduleAssetIndexing: vi.fn(),
  indexAssetChunks: vi.fn(async () => ({ indexed: 1, skipped: false })),
  toPlainIndexError: vi.fn((err: unknown) =>
    err instanceof Error ? err.message : "Document indexing failed"
  ),
}));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn() } }));

import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/ratelimit";
import { canAccessAsset } from "@/lib/permissions";
import { signUploadRegistrationToken, verifyUploadRegistrationToken } from "@/lib/r2";
import {
  getStorageSigningSecret,
  signLocalStorageToken,
  verifyLocalStorageToken,
} from "@/lib/storage-security";
import { uploadLoungeAsset } from "@/lib/upload-asset";
import { POST as createUploadUrl } from "@/app/api/assets/upload-url/route";
import { POST as createAsset, GET as listAssets } from "@/app/api/assets/route";
import { GET as getRawAsset } from "@/app/api/assets/[assetId]/raw/route";
import { POST as directUpload } from "@/app/api/assets/direct-upload/route";
import { POST as reindexAsset } from "@/app/api/assets/[assetId]/reindex/route";
import { POST as createSession } from "@/app/api/groups/[groupId]/sessions/route";
import { PUT as storageUpload } from "@/app/api/storage/upload/route";
import { GET as storageDownload } from "@/app/api/storage/download/route";

const mockUser = { id: "user-1", clerkId: "clerk_1", name: "Arya", email: "a@e.com", avatarUrl: null };

function mockDbSelectSequence(results: unknown[]) {
  let idx = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const val = results[Math.min(idx++, results.length - 1)];
    const thenable = Object.assign(Promise.resolve(val), {
      limit: async () => val,
      orderBy: () => Object.assign(Promise.resolve(val), { limit: async () => val }),
    });
    const chain = { from: () => chain, innerJoin: () => chain, where: () => thenable };
    return chain as any;
  });
}

describe("Storage, Asset, and Session Security Hardening", () => {
  const origEnv = { ...process.env };
  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); process.env = { ...origEnv }; });
  afterEach(() => { process.env = { ...origEnv }; });

  it("blocks /api/storage/upload and download with 403 when local storage is disabled", async () => {
    delete process.env.STORAGE_DRIVER;
    delete process.env.USE_LOCAL_STORAGE;
    process.env.R2_ENDPOINT = "https://r2.example.com";
    process.env.R2_ACCESS_KEY_ID = "real-key-id";
    process.env.R2_SECRET_ACCESS_KEY = "real-secret-key";

    mockDbSelectSequence([[mockUser]]);
    const upRes = await storageUpload(
      new NextRequest("http://localhost/api/storage/upload?key=assets/a.md", { method: "PUT", body: Buffer.from("hi") })
    );
    expect(upRes.status).toBe(403);
    expect((await upRes.json()).error).toContain("Local storage disabled");

    mockDbSelectSequence([[mockUser]]);
    const dlRes = await storageDownload(new NextRequest("http://localhost/api/storage/download?key=assets/a.md"));
    expect(dlRes.status).toBe(403);
    expect((await dlRes.json()).error).toContain("Local storage disabled");
  });

  it("issues uploadToken, forwards it in uploadLoungeAsset, and verifies in POST /api/assets", async () => {
    mockDbSelectSequence([[mockUser]]);
    const urlRes = await createUploadUrl(
      new NextRequest("http://localhost/api/assets/upload-url", {
        method: "POST",
        body: JSON.stringify({ groupId: "group-1", filename: "notes.md", sizeBytes: 128 }),
      })
    );
    expect(urlRes.status).toBe(200);
    expect((await urlRes.json()).uploadToken).toBeTruthy();

    const mockFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/assets/upload-url") {
        return new Response(
          JSON.stringify({ uploadUrl: "https://s.test/put", r2Key: "assets/tok.md", fileType: "md", mimeType: "text/markdown; charset=utf-8", uploadToken: "signed-tok" }),
          { status: 200 }
        );
      }
      if (url === "https://s.test/put") return new Response(null, { status: 200 });
      return new Response(JSON.stringify({ asset: { id: "a1" } }), { status: 201 });
    });
    await uploadLoungeAsset({ groupId: "group-1", file: new File(["# Hi"], "notes.md"), fetchImpl: mockFetch as typeof fetch });
    expect(JSON.parse(String(mockFetch.mock.calls[2]?.[1]?.body)).uploadToken).toBe("signed-tok");

    mockDbSelectSequence([[mockUser]]);
    const badTokRes = await createAsset(
      new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({ groupId: "group-1", title: "N", fileType: "md", sizeBytes: 128, r2Key: "assets/tok.md", uploadToken: "123.bad" }),
      })
    );
    expect(badTokRes.status).toBe(403);

    const validTok = signUploadRegistrationToken({ r2Key: "assets/tok.md", groupId: "group-1", userId: "user-1", fileType: "md", sizeBytes: 128 });
    expect(verifyUploadRegistrationToken(validTok, { r2Key: "assets/tok.md", groupId: "group-1", userId: "user-1", fileType: "md", sizeBytes: 128 })).toBe(true);

    const r2 = await import("@/lib/r2");
    const verifySpy = vi.spyOn(r2, "verifyUploadedR2Object").mockResolvedValueOnce({ valid: true, sizeBytes: 128 });
    let inserted: any;
    mockDbSelectSequence([[mockUser], [{ id: "group-1" }], []]);
    vi.mocked(db.insert).mockReturnValue({
      values: (v: any) => { inserted = v; return { returning: async () => [{ id: "a1", ...v }] }; },
    } as any);
    const okRes = await createAsset(
      new NextRequest("http://localhost/api/assets", {
        method: "POST",
        body: JSON.stringify({ groupId: "group-1", title: "N", fileType: "md", sizeBytes: 128, r2Key: "assets/tok.md", mimeType: "text/html", uploadToken: validTok }),
      })
    );
    expect(okRes.status).toBe(201);
    expect(inserted.mimeType).toBe("text/markdown; charset=utf-8");
    verifySpy.mockRestore();
  });

  it("validates r2Key, title length, and integer sizeBytes on POST /api/assets", async () => {
    for (const payload of [
      { groupId: "group-1", title: "N", fileType: "md", sizeBytes: 10.5, r2Key: "assets/ok.md" },
      { groupId: "group-1", title: "A".repeat(256), fileType: "md", sizeBytes: 10, r2Key: "assets/ok.md" },
      { groupId: "group-1", title: "N", fileType: "md", sizeBytes: 10, r2Key: "../etc/passwd" },
    ]) {
      mockDbSelectSequence([[mockUser]]);
      const res = await createAsset(new NextRequest("http://localhost/api/assets", { method: "POST", body: JSON.stringify(payload) }));
      expect(res.status).toBe(400);
    }
  });

  it("filters GET /api/assets?recent=true via canAccessAsset and redacts r2Key on group list", async () => {
    mockDbSelectSequence([
      [mockUser],
      [{ groupId: "group-1" }],
      [{ id: "asset-allowed", title: "Allowed" }, { id: "asset-secret", title: "Secret" }],
    ]);
    const recentRes = await listAssets(new NextRequest("http://localhost/api/assets?recent=true"));
    expect(recentRes.status).toBe(200);
    const recentJson = await recentRes.json();
    expect(canAccessAsset).toHaveBeenCalledTimes(2);
    expect(recentJson.assets).toHaveLength(1);
    expect(recentJson.assets[0].r2Key).toBeUndefined();

    mockDbSelectSequence([
      [mockUser],
      [{ id: "group-1", creatorId: "other" }],
      [
        { id: "asset-allowed", uploaderId: "other", r2Key: "assets/ok.pdf" },
        { id: "asset-denied", uploaderId: "other", r2Key: "assets/secret.pdf" },
      ],
    ]);
    const listRes = await listAssets(new NextRequest("http://localhost/api/assets?groupId=group-1"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.assets[0].r2Key).toBe("assets/ok.pdf");
    expect(listJson.assets[1].r2Key).toBe("");
  });

  it("hardens GET /api/assets/[assetId]/raw Content-Type, CSP, and pptx attachment disposition", async () => {
    const r2 = await import("@/lib/r2");
    vi.spyOn(r2, "getR2Blob").mockResolvedValue({ buffer: Buffer.from("PK\x03\x04deck"), contentType: "text/html" });
    mockDbSelectSequence([[mockUser], [{ id: "asset-allowed", title: "Slides.pptx", fileType: "pptx", r2Key: "assets/slides.pptx", mimeType: "text/html" }]]);
    const res = await getRawAsset(new NextRequest("http://localhost/api/assets/asset-allowed/raw"), { params: Promise.resolve({ assetId: "asset-allowed" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox; frame-ancestors 'self'");
    expect(res.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("scans full .md in direct-upload and rate-limits reindex", async () => {
    mockDbSelectSequence([[mockUser], [{ id: "group-1" }]]);
    const fd = new FormData();
    fd.append("groupId", "group-1");
    fd.append("file", new File(["A".repeat(700) + "<img src=x onerror=alert(1)>"], "bad.md", { type: "text/markdown" }));
    expect((await directUpload(new NextRequest("http://localhost/api/assets/direct-upload", { method: "POST", body: fd }))).status).toBe(400);

    for (let i = 0; i < 5; i++) {
      mockDbSelectSequence([[mockUser], [{ id: "asset-allowed", groupId: "group-1", uploaderId: "user-1" }]]);
      expect((await reindexAsset(new NextRequest("http://localhost/api/assets/asset-allowed/reindex", { method: "POST" }), { params: Promise.resolve({ assetId: "asset-allowed" }) })).status).toBe(200);
    }
    mockDbSelectSequence([[mockUser]]);
    expect((await reindexAsset(new NextRequest("http://localhost/api/assets/asset-allowed/reindex", { method: "POST" }), { params: Promise.resolve({ assetId: "asset-allowed" }) })).status).toBe(429);
  });

  it("validates dates, bounds, R2 keys, and asset ownership on POST /api/groups/[groupId]/sessions", async () => {
    for (const payload of [{ startedAt: "not-a-date" }, { chatR2Key: "assets/../secret.json" }, { idempotencyKey: 123 }]) {
      mockDbSelectSequence([[mockUser]]);
      const res = await createSession(
        new NextRequest("http://localhost/api/groups/group-1/sessions", { method: "POST", body: JSON.stringify(payload) }),
        { params: Promise.resolve({ groupId: "group-1" }) }
      );
      expect(res.status).toBe(400);
    }

    mockDbSelectSequence([[mockUser], [{ id: "group-1", name: "G" }], []]);
    const assetRes = await createSession(
      new NextRequest("http://localhost/api/groups/group-1/sessions", { method: "POST", body: JSON.stringify({ assetId: "foreign-asset" }) }),
      { params: Promise.resolve({ groupId: "group-1" }) }
    );
    expect(assetRes.status).toBe(404);
  });

  it("requires STORAGE_SIGNING_SECRET outside development/test and never falls back to CLERK_SECRET_KEY", () => {
    const env = process.env as Record<string, string | undefined>;
    delete env.STORAGE_SIGNING_SECRET;
    env.CLERK_SECRET_KEY = "sk_test_clerk_fallback_attempt";

    for (const nonDevEnv of ["production", "staging", undefined]) {
      env.NODE_ENV = nonDevEnv;
      expect(() => getStorageSigningSecret()).toThrow("STORAGE_SIGNING_SECRET must be set");
      expect(() => signLocalStorageToken("download", "assets/a.pdf")).toThrow(
        "STORAGE_SIGNING_SECRET must be set"
      );
      expect(() =>
        signUploadRegistrationToken({
          r2Key: "assets/a.pdf",
          groupId: "group-1",
          userId: "user-1",
          fileType: "pdf",
          sizeBytes: 100,
        })
      ).toThrow("STORAGE_SIGNING_SECRET must be set");
    }

    // Whitespace-only STORAGE_SIGNING_SECRET is treated as missing
    env.NODE_ENV = "production";
    env.STORAGE_SIGNING_SECRET = "   ";
    expect(() => getStorageSigningSecret()).toThrow("STORAGE_SIGNING_SECRET must be set");

    // Development and test still allow deterministic local dev secret (not CLERK_SECRET_KEY)
    delete env.STORAGE_SIGNING_SECRET;
    for (const devEnv of ["development", "test"]) {
      env.NODE_ENV = devEnv;
      expect(getStorageSigningSecret()).toBe("local-dev-storage-secret");
    }

    // A token signed with CLERK_SECRET_KEY does not verify when STORAGE_SIGNING_SECRET is set
    env.NODE_ENV = "production";
    env.STORAGE_SIGNING_SECRET = "real-storage-signing-secret";
    const exp = Math.floor(Date.now() / 1000) + 300;
    const clerkSignedLocalSig = crypto
      .createHmac("sha256", env.CLERK_SECRET_KEY!)
      .update(JSON.stringify({ action: "download", key: "assets/a.pdf", exp }))
      .digest("hex");
    expect(
      verifyLocalStorageToken("download", "assets/a.pdf", exp, clerkSignedLocalSig)
    ).toBe(false);

    const regPayload = {
      r2Key: "assets/a.pdf",
      groupId: "group-1",
      userId: "user-1",
      fileType: "pdf",
      sizeBytes: 100,
    };
    const clerkSignedRegSig = crypto
      .createHmac("sha256", env.CLERK_SECRET_KEY!)
      .update(JSON.stringify({ ...regPayload, exp }))
      .digest("hex");
    expect(verifyUploadRegistrationToken(`${exp}.${clerkSignedRegSig}`, regPayload)).toBe(
      false
    );
  });
});
