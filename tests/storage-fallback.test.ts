import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { S3Client, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import {
  isLocalStorage,
  getPresignedUploadUrl,
  getPresignedDownloadUrl,
  putR2Blob,
  getR2Blob,
  deleteR2Object,
  resolveSafeLocalPath,
  signLocalStorageToken,
  verifyUploadedR2Object,
  validateUploadedFileContent,
} from "@/lib/r2";
import { resetRateLimits } from "@/lib/ratelimit";
import { PUT as uploadToStorage } from "@/app/api/storage/upload/route";
import { GET as downloadFromStorage } from "@/app/api/storage/download/route";

vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn(async () => ({
    success: true,
    context: { userId: "user-1", userEmail: "user@test.com" },
  })),
}));

describe("Local Storage Fallback & Storage APIs", () => {
  const testDir = path.join(process.cwd(), ".storage", "test-assets");

  beforeEach(async () => {
    resetRateLimits();
    await fs.promises.mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    try {
      await fs.promises.rm(testDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it("identifies local storage fallback when credentials are placeholder/local", () => {
    expect(isLocalStorage()).toBe(true);
  });

  it("generates signed local storage upload and download endpoints", async () => {
    const uploadUrl = await getPresignedUploadUrl(
      "test-assets/doc.md",
      "text/markdown"
    );
    expect(uploadUrl).toContain("/api/storage/upload?key=test-assets%2Fdoc.md");
    expect(uploadUrl).toContain("&exp=");
    expect(uploadUrl).toContain("&sig=");

    const downloadUrl = await getPresignedDownloadUrl(
      "test-assets/doc.md",
      3600,
      "My Document.md"
    );
    expect(downloadUrl).toContain(
      "/api/storage/download?key=test-assets%2Fdoc.md"
    );
    expect(downloadUrl).toContain("filename=My%20Document.md");
    expect(downloadUrl).toContain("&exp=");
    expect(downloadUrl).toContain("&sig=");
  });

  it("writes, reads, and deletes blobs using local storage helpers", async () => {
    const key = "test-assets/sample.txt";
    const content = "Sample study note content";

    await putR2Blob(key, content, "text/plain");

    const readResult = await getR2Blob(key);
    expect(readResult).not.toBeNull();
    expect(readResult?.buffer.toString("utf-8")).toBe(content);

    await deleteR2Object(key);
    const afterDelete = await getR2Blob(key);
    expect(afterDelete).toBeNull();
  });

  it("rejects traversal, backslashes, null bytes, and symlinks in local helpers", async () => {
    expect(() => resolveSafeLocalPath("")).toThrow();
    expect(() => resolveSafeLocalPath("../secret.txt")).toThrow();
    expect(() => resolveSafeLocalPath("test-assets\\evil.txt")).toThrow();
    expect(() => resolveSafeLocalPath("test-assets/a\0b.txt")).toThrow();
    expect(() => resolveSafeLocalPath("/etc/passwd")).toThrow();

    const targetPath = path.join(testDir, "real.txt");
    const linkPath = path.join(testDir, "link.txt");
    await fs.promises.writeFile(targetPath, "secret");
    await fs.promises.symlink(targetPath, linkPath);

    await expect(getR2Blob("test-assets/link.txt")).rejects.toThrow(/Symlinks/);
    await expect(deleteR2Object("test-assets/link.txt")).rejects.toThrow(
      /Symlinks/
    );
  });

  it("PUT /api/storage/upload saves file with valid signature and blocks overwrite", async () => {
    const signedPath = await getPresignedUploadUrl(
      "test-assets/uploaded.md",
      "text/markdown"
    );
    const validReq = new NextRequest(`http://localhost${signedPath}`, {
      method: "PUT",
      body: Buffer.from("# Heading\n\nStudy Notes"),
    });
    const validRes = await uploadToStorage(validReq);
    expect(validRes.status).toBe(200);

    const savedContent = await fs.promises.readFile(
      path.join(process.cwd(), ".storage", "test-assets", "uploaded.md"),
      "utf-8"
    );
    expect(savedContent).toBe("# Heading\n\nStudy Notes");

    // Overwrite attempt must fail with 409
    const overwriteReq = new NextRequest(`http://localhost${signedPath}`, {
      method: "PUT",
      body: Buffer.from("# Overwritten"),
    });
    const overwriteRes = await uploadToStorage(overwriteReq);
    expect(overwriteRes.status).toBe(409);
  });

  it("PUT /api/storage/upload rejects unsigned, tampered, expired, and traversal requests", async () => {
    const unsignedReq = new NextRequest(
      "http://localhost/api/storage/upload?key=test-assets/unsigned.md",
      { method: "PUT", body: Buffer.from("# Unsigned") }
    );
    expect((await uploadToStorage(unsignedReq)).status).toBe(403);

    const signedPath = await getPresignedUploadUrl(
      "test-assets/tampered.md",
      "text/markdown"
    );
    const tamperedReq = new NextRequest(
      `http://localhost${signedPath.slice(0, -4)}0000`,
      { method: "PUT", body: Buffer.from("# Tampered") }
    );
    expect((await uploadToStorage(tamperedReq)).status).toBe(403);

    const expired = signLocalStorageToken("upload", "test-assets/exp.md", -60);
    const expiredReq = new NextRequest(
      `http://localhost/api/storage/upload?key=test-assets%2Fexp.md&exp=${expired.exp}&sig=${expired.sig}`,
      { method: "PUT", body: Buffer.from("# Expired") }
    );
    expect((await uploadToStorage(expiredReq)).status).toBe(403);

    const evilToken = signLocalStorageToken("upload", "../../../etc/evil.txt");
    const evilReq = new NextRequest(
      `http://localhost/api/storage/upload?key=${encodeURIComponent("../../../etc/evil.txt")}&exp=${evilToken.exp}&sig=${evilToken.sig}`,
      { method: "PUT", body: Buffer.from("attack") }
    );
    expect((await uploadToStorage(evilReq)).status).toBe(403);
  });

  it("PUT /api/storage/upload rejects disallowed extensions and late <script> payloads", async () => {
    const htmlUrl = await getPresignedUploadUrl(
      "test-assets/page.html",
      "text/html"
    );
    const htmlRes = await uploadToStorage(
      new NextRequest(`http://localhost${htmlUrl}`, {
        method: "PUT",
        body: Buffer.from("<h1>Hi</h1>"),
      })
    );
    expect(htmlRes.status).toBe(400);

    const mdUrl = await getPresignedUploadUrl(
      "test-assets/xss.md",
      "text/markdown"
    );
    const lateScript = "A".repeat(700) + "\n<script>alert(1)</script>";
    const xssRes = await uploadToStorage(
      new NextRequest(`http://localhost${mdUrl}`, {
        method: "PUT",
        body: Buffer.from(lateScript),
      })
    );
    expect(xssRes.status).toBe(400);
  });

  it("GET /api/storage/download retrieves saved file with signed URL and rejects unsigned/tampered", async () => {
    const filePath = path.join(testDir, "paper.pdf");
    await fs.promises.writeFile(filePath, Buffer.from("%PDF-1.4 mock content"));

    const unsignedReq = new NextRequest(
      "http://localhost/api/storage/download?key=test-assets/paper.pdf"
    );
    expect((await downloadFromStorage(unsignedReq)).status).toBe(403);

    const signedPath = await getPresignedDownloadUrl(
      "test-assets/paper.pdf",
      3600,
      "Paper.pdf"
    );
    const req = new NextRequest(`http://localhost${signedPath}&inline=true`);
    const res = await downloadFromStorage(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe("inline");

    const text = await res.text();
    expect(text).toBe("%PDF-1.4 mock content");
  });

  it("GET /api/storage/download returns 404 for missing file", async () => {
    const signedPath = await getPresignedDownloadUrl(
      "test-assets/nonexistent.md"
    );
    const req = new NextRequest(`http://localhost${signedPath}`);
    const res = await downloadFromStorage(req);
    expect(res.status).toBe(404);
  });

  it("verifyUploadedR2Object validates real size and magic bytes on local disk", async () => {
    await putR2Blob("test-assets/real.pdf", Buffer.from("%PDF-1.4\n%ok"), "application/pdf");
    const okPdf = await verifyUploadedR2Object("test-assets/real.pdf", "pdf", 12);
    expect(okPdf.valid).toBe(true);

    // HTML disguised as PDF
    await putR2Blob("test-assets/fake.pdf", Buffer.from("<html><script>alert(1)</script></html>"), "application/pdf");
    const fakePdf = await verifyUploadedR2Object("test-assets/fake.pdf", "pdf");
    expect(fakePdf.valid).toBe(false);

    // EXE disguised as PDF
    await putR2Blob("test-assets/exe.pdf", Buffer.from("MZ\x90\x00\x03\x00\x00\x00"), "application/pdf");
    const exePdf = await verifyUploadedR2Object("test-assets/exe.pdf", "pdf");
    expect(exePdf.valid).toBe(false);

    // Size mismatch (uploaded exceeds claimed sizeBytes)
    const sizeMismatch = await verifyUploadedR2Object("test-assets/real.pdf", "pdf", 5);
    expect(sizeMismatch.valid).toBe(false);

    // Missing object
    const missing = await verifyUploadedR2Object("test-assets/does-not-exist.pdf", "pdf");
    expect(missing.valid).toBe(false);
    if (!missing.valid) {
      expect(missing.missing).toBe(true);
    }

    // Invalid UTF-8 disguised as markdown
    const invalidUtf8 = validateUploadedFileContent(
      "md",
      Buffer.from([0xff, 0xfe, 0x00, 0x41])
    );
    expect(invalidUtf8.valid).toBe(false);

    // Valid PPTX magic bytes
    expect(
      validateUploadedFileContent("pptx", Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])).valid
    ).toBe(true);

    // Oversized local file (> 5MB)
    await putR2Blob(
      "test-assets/oversized.md",
      Buffer.alloc(5 * 1024 * 1024 + 10, 0x61),
      "text/markdown"
    );
    const oversizedLocal = await verifyUploadedR2Object("test-assets/oversized.md", "md");
    expect(oversizedLocal.valid).toBe(false);
    if (!oversizedLocal.valid) {
      expect(oversizedLocal.missing).toBe(false);
    }
  });

  it("verifyUploadedR2Object inspects S3/R2 HeadObject size and bounded GetObject bytes", async () => {
    const origEnv = { ...process.env };
    process.env.STORAGE_DRIVER = "";
    process.env.USE_LOCAL_STORAGE = "";
    process.env.R2_ENDPOINT = "https://r2.example.test";
    process.env.R2_ACCESS_KEY_ID = "real-access-key";
    process.env.R2_SECRET_ACCESS_KEY = "real-secret-key";
    process.env.R2_BUCKET = "studygroup-test";

    const sendSpy = vi.spyOn(S3Client.prototype, "send");
    try {
      // 1. Missing object in R2
      sendSpy.mockRejectedValueOnce(Object.assign(new Error("NotFound"), { name: "NotFound" }));
      const missingRes = await verifyUploadedR2Object("assets/missing.pdf", "pdf", 100);
      expect(missingRes.valid).toBe(false);
      if (!missingRes.valid) expect(missingRes.missing).toBe(true);

      // 2. Oversized object in R2 (> 5MB): HeadObject rejects without calling GetObject
      sendSpy.mockResolvedValueOnce({ ContentLength: 6 * 1024 * 1024 } as never);
      const bigRes = await verifyUploadedR2Object("assets/huge.pdf", "pdf");
      expect(bigRes.valid).toBe(false);
      if (!bigRes.valid) expect(bigRes.missing).toBe(false);
      expect(sendSpy).toHaveBeenCalledTimes(2); // only 1 more call (HeadObject), no GetObject

      // 3. HTML disguised as PDF in R2
      sendSpy
        .mockResolvedValueOnce({ ContentLength: 32 } as never)
        .mockResolvedValueOnce({
          Body: {
            transformToByteArray: async () =>
              Uint8Array.from(Buffer.from("<html><script>evil()</script>")),
          },
        } as never);
      const fakeRes = await verifyUploadedR2Object("assets/fake.pdf", "pdf", 32);
      expect(fakeRes.valid).toBe(false);
      if (!fakeRes.valid) expect(fakeRes.missing).toBe(false);

      // 4. Valid PDF in R2
      sendSpy
        .mockResolvedValueOnce({ ContentLength: 16 } as never)
        .mockResolvedValueOnce({
          Body: {
            transformToByteArray: async () =>
              Uint8Array.from(Buffer.from("%PDF-1.4\n%valid\n")),
          },
        } as never);
      const okRes = await verifyUploadedR2Object("assets/ok.pdf", "pdf", 16);
      expect(okRes).toEqual({ valid: true, sizeBytes: 16 });
      const lastTwo = sendSpy.mock.calls.slice(-2);
      expect(lastTwo[0]?.[0]).toBeInstanceOf(HeadObjectCommand);
      expect(lastTwo[1]?.[0]).toBeInstanceOf(GetObjectCommand);
    } finally {
      sendSpy.mockRestore();
      process.env = origEnv;
    }
  });
});
