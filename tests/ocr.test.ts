import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mockWorker = { recognize: vi.fn(), terminate: vi.fn() };
vi.mock("tesseract.js", () => ({ createWorker: vi.fn(async () => mockWorker) }));
const mockGetDocument = vi.fn();
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ getDocument: mockGetDocument }));
vi.mock("@/lib/ai/router", () => ({ callVisionOcr: vi.fn(), getConfiguredProviders: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/permissions", () => ({ isGroupMember: vi.fn() }));

import { createWorker } from "tesseract.js";
import { callVisionOcr, getConfiguredProviders } from "@/lib/ai/router";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { resetRateLimits } from "@/lib/ratelimit";
import { runTesseractOcr } from "@/lib/ocr/tesseract-ocr";
import {
  LOW_TEXT_PAGE_THRESHOLD, detectImageMimeType, extractImageText, extractPdfTextWithOcr,
} from "@/lib/ocr/extract-text";
import { POST as ocrPost, maxDuration } from "@/app/api/ocr/route";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const BAD = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const NO_PROVIDERS = { groq: null, gemini: null };
const GEMINI_PROVIDER = { groq: null, gemini: { apiKey: "k", model: "gemini-3.5-flash-lite" } };

function makeReq(fields: Array<[string, string | File]>): NextRequest {
  const fd = new FormData();
  for (const [k, v] of fields) fd.append(k, v);
  return new NextRequest("http://localhost:3000/api/ocr", { method: "POST", body: fd });
}

function mockAuthOk(userId = "user-1") {
  vi.mocked(requireAuth).mockResolvedValueOnce({ success: true, context: { userId, clerkId: "clk-1", user: {} as never } });
}

describe("OCR pipeline & /api/ocr", () => {
  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); mockWorker.terminate.mockResolvedValue(undefined); });

  it("detects PNG, JPEG, WebP magic bytes and rejects invalid bytes", () => {
    expect(detectImageMimeType(PNG)).toBe("image/png");
    expect(detectImageMimeType(JPEG)).toBe("image/jpeg");
    expect(detectImageMimeType(WEBP)).toBe("image/webp");
    expect(detectImageMimeType(BAD)).toBeNull();
    expect(detectImageMimeType(new Uint8Array([0x89, 0x50]))).toBeNull();
  });

  it("runTesseractOcr recognizes text and always terminates worker", async () => {
    mockWorker.recognize.mockResolvedValueOnce({ data: { text: "  Chapter 1  \n" } });
    expect(await runTesseractOcr(PNG)).toBe("Chapter 1");
    expect(createWorker).toHaveBeenCalledWith("eng");
    expect(mockWorker.recognize).toHaveBeenCalledWith(Buffer.from(PNG));
    expect(mockWorker.terminate).toHaveBeenCalledTimes(1);

    mockWorker.recognize.mockRejectedValueOnce(new Error("wasm crash"));
    await expect(runTesseractOcr(PNG)).rejects.toThrow("wasm crash");
    expect(mockWorker.terminate).toHaveBeenCalledTimes(2);
  });

  it("extractImageText uses Vision OCR and falls back to Tesseract on error or local-only", async () => {
    vi.mocked(getConfiguredProviders).mockReturnValue(GEMINI_PROVIDER);
    vi.mocked(callVisionOcr).mockResolvedValueOnce({
      text: "  Handwritten notes  ",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      fallbackUsed: false,
    });
    expect(await extractImageText(PNG, "image/png")).toEqual({
      text: "Handwritten notes",
      source: "ocr-gemini",
      model: "gemini-3.5-flash-lite",
    });

    vi.mocked(callVisionOcr).mockRejectedValueOnce(new Error("429 quota"));
    const ocrFallback = vi.fn().mockResolvedValueOnce("Local OCR text");
    expect(await extractImageText(JPEG, "image/jpeg", { ocrFallback })).toEqual({
      text: "Local OCR text",
      source: "ocr-tesseract",
    });

    mockWorker.recognize.mockResolvedValueOnce({ data: { text: "Offline" } });
    expect(await extractImageText(PNG, "image/png", { mode: "local-only" })).toEqual({
      text: "Offline",
      source: "ocr-tesseract",
    });
    vi.mocked(getConfiguredProviders).mockReturnValue(NO_PROVIDERS);
    expect(await extractImageText(PNG, "image/png", { ocrFallback: vi.fn().mockResolvedValueOnce("No keys") })).toEqual({
      text: "No keys",
      source: "ocr-tesseract",
    });
  });

  it("extractPdfTextWithOcr runs OCR callback only on low-text pages and respects maxPages", async () => {
    const longText = "A".repeat(LOW_TEXT_PAGE_THRESHOLD + 5);
    const doc = {
      numPages: 3,
      getPage: vi.fn(async (p: number) => ({
        getTextContent: async () => ({ items: p === 1 ? [{ str: longText }] : [{ str: "hi" }] }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });
    const renderPageToImage = vi.fn(async (p: number) => (p === 2 ? PNG : null));
    const ocrPageImage = vi.fn(async () => ({ text: "Scanned Two", source: "ocr-gemini" as const }));

    const res = await extractPdfTextWithOcr(BAD, { maxPages: 2, renderPageToImage, ocrPageImage });
    expect(mockGetDocument).toHaveBeenCalledWith({ data: BAD, disableFontFace: true });
    expect(renderPageToImage).toHaveBeenCalledWith(2);
    expect(res.numPages).toBe(3);
    expect(res.ocrPagesCount).toBe(1);
    expect(res.pages).toEqual([
      { pageNumber: 1, text: longText, source: "pdf-text" },
      { pageNumber: 2, text: "Scanned Two", source: "ocr-gemini" },
    ]);
    expect(res.fullText).toContain("--- Page 2 ---");
    expect(res.fullText).toContain("Scanned Two");
    expect(doc.cleanup).toHaveBeenCalledTimes(1);
  });

  it("POST /api/ocr enforces auth, membership, rate limit, max 3 images, 4 MB cap, and magic bytes", async () => {
    expect(maxDuration).toBe(60);

    vi.mocked(requireAuth).mockResolvedValueOnce({
      success: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([PNG], "a.png")]]))).status).toBe(401);

    mockAuthOk();
    vi.mocked(isGroupMember).mockResolvedValueOnce(false);
    expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([PNG], "a.png")]]))).status).toBe(403);

    mockAuthOk();
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);
    expect((await ocrPost(makeReq([
      ["groupId", "g1"],
      ["images", new File([PNG], "1.png")], ["images", new File([PNG], "2.png")],
      ["images", new File([PNG], "3.png")], ["images", new File([PNG], "4.png")],
    ]))).status).toBe(400);

    mockAuthOk();
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set(PNG, 0);
    expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([big], "big.png")]]))).status).toBe(400);

    mockAuthOk();
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);
    expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([BAD], "bad.png")]]))).status).toBe(400);

    vi.mocked(requireAuth).mockResolvedValue({
      success: true,
      context: { userId: "user-rl", clerkId: "clk-r", user: {} as never },
    });
    vi.mocked(isGroupMember).mockResolvedValue(true);
    vi.mocked(getConfiguredProviders).mockReturnValue(NO_PROVIDERS);
    mockWorker.recognize.mockResolvedValue({ data: { text: "ok" } });
    for (let i = 0; i < 10; i++) {
      expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([PNG], "a.png")]]))).status).toBe(200);
    }
    expect((await ocrPost(makeReq([["groupId", "g1"], ["images", new File([PNG], "a.png")]]))).status).toBe(429);
  });

  it("POST /api/ocr returns combinedText and masks raw internal errors", async () => {
    mockAuthOk("user-ok");
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);
    vi.mocked(getConfiguredProviders).mockReturnValue(GEMINI_PROVIDER);
    vi.mocked(callVisionOcr)
      .mockResolvedValueOnce({ text: "P1", provider: "gemini", model: "g-1", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, fallbackUsed: false })
      .mockResolvedValueOnce({ text: "P2", provider: "groq", model: "q-1", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, fallbackUsed: true });

    const okRes = await ocrPost(makeReq([
      ["groupId", "g1"], ["images", new File([PNG], "1.png")], ["images", new File([WEBP], "2.webp")],
    ]));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      pages: [
        { index: 0, text: "P1", source: "ocr-gemini", model: "g-1" },
        { index: 1, text: "P2", source: "ocr-groq", model: "q-1" },
      ],
      combinedText: "P1\n\nP2",
    });

    mockAuthOk("user-err");
    vi.mocked(isGroupMember).mockResolvedValueOnce(true);
    vi.mocked(getConfiguredProviders).mockReturnValue(NO_PROVIDERS);
    mockWorker.recognize.mockRejectedValueOnce(new Error("SECRET_INTERNAL_STACK"));
    const errRes = await ocrPost(makeReq([["groupId", "g1"], ["images", new File([PNG], "1.png")]]));
    expect(errRes.status).toBe(500);
    expect((await errRes.json()).error).not.toContain("SECRET_INTERNAL_STACK");
  });
});
