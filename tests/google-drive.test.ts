import { describe, it, expect, vi } from "vitest";
import {
  MAX_DRIVE_IMPORT_BYTES,
  GOOGLE_DRIVE_IMPORT_SCOPE,
  GOOGLE_DRIVE_EXPORT_SCOPE,
  GOOGLE_DOCS_MIME,
  DOCX_MIME,
  GoogleDriveError,
  getGoogleDriveConfig,
  isGoogleDriveConfigured,
  resolveDriveDownloadPlan,
  ensureFilenameExtension,
  downloadDriveFileAsFile,
  uploadFileToGoogleDrive,
} from "@/lib/google-drive";

describe("Google Drive config, MIME mapping, and validation helpers", () => {
  it("uses minimal read/write Drive OAuth scopes", () => {
    expect(GOOGLE_DRIVE_IMPORT_SCOPE).toBe(
      "https://www.googleapis.com/auth/drive.readonly"
    );
    expect(GOOGLE_DRIVE_EXPORT_SCOPE).toBe(
      "https://www.googleapis.com/auth/drive.file"
    );
  });

  it("reports configured state only when clientId and apiKey are set", () => {
    expect(
      isGoogleDriveConfigured({ clientId: "", apiKey: "key", appId: "" })
    ).toBe(false);
    expect(
      isGoogleDriveConfigured({ clientId: "cid", apiKey: "", appId: "" })
    ).toBe(false);
    expect(
      isGoogleDriveConfigured({ clientId: "cid", apiKey: "key", appId: "" })
    ).toBe(true);

    const cfg = getGoogleDriveConfig({
      NEXT_PUBLIC_GOOGLE_CLIENT_ID: "cid-1",
      NEXT_PUBLIC_GOOGLE_API_KEY: "api-1",
      NEXT_PUBLIC_GOOGLE_APP_ID: "app-1",
    });
    expect(cfg).toEqual({
      clientId: "cid-1",
      apiKey: "api-1",
      appId: "app-1",
    });
  });

  it("builds export plans for Google Docs and Google Slides", () => {
    const docPlan = resolveDriveDownloadPlan({
      id: "doc-1",
      name: "Lecture Notes",
      mimeType: "application/vnd.google-apps.document",
    });
    expect(docPlan.kind).toBe("export");
    expect(docPlan.extension).toBe(".docx");
    expect(docPlan.filename).toBe("Lecture Notes.docx");
    expect(docPlan.url).toContain("/files/doc-1/export");

    const slidePlan = resolveDriveDownloadPlan({
      id: "slide-1",
      name: "Week 4 Deck",
      mimeType: "application/vnd.google-apps.presentation",
    });
    expect(slidePlan.kind).toBe("export");
    expect(slidePlan.extension).toBe(".pptx");
    expect(slidePlan.filename).toBe("Week 4 Deck.pptx");
  });

  it("builds media download plans for .pdf, .pptx, and .docx files", () => {
    const pdfPlan = resolveDriveDownloadPlan({
      id: "pdf-1",
      name: "syllabus.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
    });
    expect(pdfPlan.kind).toBe("media");
    expect(pdfPlan.extension).toBe(".pdf");
    expect(pdfPlan.url).toContain("alt=media");
  });

  it("rejects oversized Drive files and unsupported formats", () => {
    expect(() =>
      resolveDriveDownloadPlan({
        id: "big-1",
        name: "huge.pdf",
        mimeType: "application/pdf",
        sizeBytes: MAX_DRIVE_IMPORT_BYTES + 1,
      })
    ).toThrowError(GoogleDriveError);

    expect(() =>
      resolveDriveDownloadPlan({
        id: "big-1",
        name: "huge.pdf",
        mimeType: "application/pdf",
        sizeBytes: MAX_DRIVE_IMPORT_BYTES + 1,
      })
    ).toThrow(/5MB/i);

    expect(() =>
      resolveDriveDownloadPlan({
        id: "sheet-1",
        name: "grades",
        mimeType: "application/vnd.google-apps.spreadsheet",
      })
    ).toThrow(/unsupported/i);
  });

  it("appends extension cleanly without duplicating existing extension", () => {
    expect(ensureFilenameExtension("notes", ".md")).toBe("notes.md");
    expect(ensureFilenameExtension("notes.MD", ".md")).toBe("notes.MD");
  });
});

describe("Google Drive download and upload client", () => {
  it("exports Google Docs via Drive API and returns a File with .docx name", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
        status: 200,
        headers: { "Content-Type": DOCX_MIME },
      });
    });

    const imported = await downloadDriveFileAsFile({
      file: {
        id: "gdoc-1",
        name: "Midterm Outline",
        mimeType: GOOGLE_DOCS_MIME,
      },
      accessToken: "token-123",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(imported.name).toBe("Midterm Outline.docx");
    expect(imported.type).toBe(DOCX_MIME);
    expect(imported.size).toBe(4);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/files/gdoc-1/export"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer token-123",
        }),
      })
    );
  });

  it("throws AUTH_EXPIRED when Drive returns 401", async () => {
    const mockFetch = vi.fn(async () => new Response(null, { status: 401 }));

    await expect(
      downloadDriveFileAsFile({
        file: {
          id: "pdf-1",
          name: "notes.pdf",
          mimeType: "application/pdf",
        },
        accessToken: "expired",
        fetchImpl: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({ code: "AUTH_EXPIRED" });
  });

  it("rejects exported Drive files whose downloaded payload exceeds 5MB", async () => {
    const oversized = new Uint8Array(MAX_DRIVE_IMPORT_BYTES + 10);
    const mockFetch = vi.fn(
      async () => new Response(oversized, { status: 200 })
    );

    await expect(
      downloadDriveFileAsFile({
        file: {
          id: "gdoc-big",
          name: "Huge Doc",
          mimeType: GOOGLE_DOCS_MIME,
        },
        accessToken: "token-123",
        fetchImpl: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  it("uploads exported files to Google Drive using multipart upload", async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          id: "drive-file-99",
          name: "Lecture Notes.md",
          webViewLink: "https://drive.google.com/file/d/drive-file-99/view",
        }),
        { status: 200 }
      );
    });

    const mdFile = new File(["# Notes"], "Lecture Notes.md", {
      type: "text/markdown; charset=utf-8",
    });

    const result = await uploadFileToGoogleDrive({
      file: mdFile,
      accessToken: "token-write",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.id).toBe("drive-file-99");
    expect(result.webViewLink).toContain("drive.google.com");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer token-write",
        }),
      })
    );
  });
});
