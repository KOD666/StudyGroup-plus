import { describe, it, expect, vi } from "vitest";
import { uploadLoungeAsset } from "@/lib/upload-asset";

describe("uploadLoungeAsset helper", () => {
  it("uses presigned upload-url -> PUT -> /api/assets when presign succeeds", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/assets/upload-url") {
        return new Response(
          JSON.stringify({
            uploadUrl: "https://storage.example.test/put",
            r2Key: "assets/123.md",
            fileType: "md",
            mimeType: "text/markdown; charset=utf-8",
            uploadToken: "signed-upload-token-123",
          }),
          { status: 200 }
        );
      }
      if (url === "https://storage.example.test/put") {
        return new Response(null, { status: 200 });
      }
      if (url === "/api/assets") {
        return new Response(JSON.stringify({ asset: { id: "a1" } }), {
          status: 201,
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const file = new File(["# Notes"], "notes.md", {
      type: "text/markdown; charset=utf-8",
    });

    await uploadLoungeAsset({
      groupId: "g1",
      file,
      title: "Lecture Notes",
      fetchImpl: mockFetch as typeof fetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    const registerCall = mockFetch.mock.calls[2];
    expect(String(registerCall?.[0])).toBe("/api/assets");
    const registerBody = JSON.parse(String(registerCall?.[1]?.body));
    expect(registerBody.uploadToken).toBe("signed-upload-token-123");
  });

  it("falls back to /api/assets/direct-upload when presigned PUT fails", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/assets/upload-url") {
        return new Response(
          JSON.stringify({
            uploadUrl: "https://storage.example.test/put",
            r2Key: "assets/123.md",
            fileType: "md",
            mimeType: "text/markdown; charset=utf-8",
          }),
          { status: 200 }
        );
      }
      if (url === "https://storage.example.test/put") {
        return Promise.reject(new Error("CORS failure"));
      }
      if (url === "/api/assets/direct-upload") {
        return new Response(JSON.stringify({ success: true }), { status: 201 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const file = new File(["# Notes"], "notes.md", {
      type: "text/markdown; charset=utf-8",
    });

    await uploadLoungeAsset({
      groupId: "g1",
      file,
      fetchImpl: mockFetch as typeof fetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(String(mockFetch.mock.calls[2]?.[0])).toBe(
      "/api/assets/direct-upload"
    );
  });

  it("rejects files over 5MB before making network requests", async () => {
    const mockFetch = vi.fn();
    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.md");

    await expect(
      uploadLoungeAsset({
        groupId: "g1",
        file: oversized,
        fetchImpl: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(/5MB/);

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
