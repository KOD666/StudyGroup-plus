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
  LOW_TEXT_PAGE_THRESHOLD,
  MAX_OCR_PAGES_PER_PDF,
  detectImageMimeType,
  extractImageText,
  extractPdfTextWithOcr,
} from "@/lib/ocr/extract-text";
import {
  MAX_RENDER_IMAGE_DIMENSION,
  renderPdfPageToImage,
} from "@/lib/ocr/render-pdf-page";
import { chunkPages } from "@/lib/rag/chunker";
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

  it("extractPdfTextWithOcr enforces maxOcrPages while still extracting native text on later pages", async () => {
    const longText = "B".repeat(LOW_TEXT_PAGE_THRESHOLD + 10);
    const doc = {
      numPages: 4,
      getPage: vi.fn(async (p: number) => ({
        getTextContent: async () => ({
          items: p === 4 ? [{ str: longText }] : [],
        }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });
    const renderPageToImage = vi.fn(async () => PNG);
    const ocrPageImage = vi.fn(async () => ({
      text: "OCR Page",
      source: "ocr-tesseract" as const,
    }));

    expect(MAX_OCR_PAGES_PER_PDF).toBe(25);
    const res = await extractPdfTextWithOcr(BAD, {
      maxOcrPages: 2,
      renderPageToImage,
      ocrPageImage,
    });

    expect(renderPageToImage).toHaveBeenCalledTimes(2);
    expect(renderPageToImage).toHaveBeenNthCalledWith(1, 1);
    expect(renderPageToImage).toHaveBeenNthCalledWith(2, 2);
    expect(ocrPageImage).toHaveBeenCalledTimes(2);
    expect(res.ocrPagesCount).toBe(2);
    expect(res.pages).toEqual([
      { pageNumber: 1, text: "OCR Page", source: "ocr-tesseract" },
      { pageNumber: 2, text: "OCR Page", source: "ocr-tesseract" },
      { pageNumber: 3, text: "", source: "none" },
      { pageNumber: 4, text: longText, source: "pdf-text" },
    ]);
  });

  it("renderPdfPageToImage extracts largest raster image, ignores 1x1 spacers, handles 1bpp/RGB/RGBA, and caps width", async () => {
    const sharp = (await import("sharp")).default;

    // 1x1 spacer + 32x16 RGB image -> should pick 32x16 and return valid PNG
    const rgbData = new Uint8Array(32 * 16 * 3).fill(180);
    const objsMap = new Map<string, unknown>([
      ["img_spacer", { width: 1, height: 1, kind: 3, data: new Uint8Array([255, 255, 255, 255]) }],
      ["img_scan", { width: 32, height: 16, kind: 2, data: rgbData }],
    ]);
    const pageRgb = {
      getOperatorList: async () => ({
        fnArray: [85, 85],
        argsArray: [["img_spacer", 1, 1], ["img_scan", 32, 16]],
      }),
      objs: {
        has: (id: string) => objsMap.has(id),
        get: (id: string) => objsMap.get(id),
      },
      commonObjs: { has: () => false, get: () => null },
    };

    const pngBuf = await renderPdfPageToImage(pageRgb as never);
    expect(pngBuf).not.toBeNull();
    expect(detectImageMimeType(pngBuf!)).toBe("image/png");
    const meta = await sharp(Buffer.from(pngBuf!)).metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(16);

    // 1bpp packed grayscale (16x8 => 2 bytes per row, 16 bytes total)
    const monoData = new Uint8Array(16).fill(0b10101010);
    const pageMono = {
      getOperatorList: async () => ({
        fnArray: [86],
        argsArray: [[{ width: 16, height: 8, kind: 1, data: monoData }]],
      }),
      objs: { has: () => false, get: () => null },
      commonObjs: { has: () => false, get: () => null },
    };
    const monoPng = await renderPdfPageToImage(pageMono as never);
    expect(monoPng).not.toBeNull();
    const monoMeta = await sharp(Buffer.from(monoPng!)).metadata();
    expect(monoMeta.width).toBe(16);
    expect(monoMeta.height).toBe(8);

    // Oversized image (2600x40 RGBA) -> resized to <= MAX_RENDER_IMAGE_DIMENSION (2048)
    const wideData = new Uint8Array(2600 * 40 * 4).fill(200);
    const pageWide = {
      getOperatorList: async () => ({
        fnArray: [85],
        argsArray: [["g_wide", 2600, 40]],
      }),
      objs: { has: () => false, get: () => null },
      commonObjs: {
        has: () => false,
        get: (_id: string, cb?: (v: unknown) => void) => {
          const val = { width: 2600, height: 40, kind: 3, data: wideData };
          if (cb) {
            queueMicrotask(() => cb(val));
            return null;
          }
          return val;
        },
      },
    };
    const widePng = await renderPdfPageToImage(pageWide as never);
    expect(widePng).not.toBeNull();
    const wideMeta = await sharp(Buffer.from(widePng!)).metadata();
    expect(wideMeta.width).toBeLessThanOrEqual(MAX_RENDER_IMAGE_DIMENSION);

    // Spacer-only page returns null
    const pageSpacerOnly = {
      getOperatorList: async () => ({
        fnArray: [85],
        argsArray: [["img_spacer", 1, 1]],
      }),
      objs: {
        has: (id: string) => objsMap.has(id),
        get: (id: string) => objsMap.get(id),
      },
      commonObjs: { has: () => false, get: () => null },
    };
    expect(await renderPdfPageToImage(pageSpacerOnly as never)).toBeNull();
  });

  it("reconstructs line breaks from hasEOL, handles empty EOL markers, and trims horizontal whitespace without collapsing newlines", async () => {
    const doc = {
      numPages: 1,
      getPage: vi.fn(async () => ({
        getTextContent: async () => ({
          items: [
            { str: "1. Introduction to Cloud", hasEOL: false, transform: [1, 0, 0, 1, 50, 760], width: 180, height: 16 },
            { str: "", hasEOL: true, transform: [1, 0, 0, 1, 50, 725], width: 0, height: 0 },
            { str: "Cloud   computing   delivers", hasEOL: true, transform: [1, 0, 0, 1, 50, 725], width: 200, height: 12 },
            { str: "services over the Internet", hasEOL: false, transform: [1, 0, 0, 1, 50, 707], width: 160, height: 12 },
            { str: ".", hasEOL: true, transform: [1, 0, 0, 1, 210, 707], width: 3, height: 12 },
          ],
        }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });

    const res = await extractPdfTextWithOcr(BAD);
    expect(res.pages[0]?.text).toBe(
      "1. Introduction to Cloud\n\nCloud computing delivers\nservices over the Internet."
    );
  });

  it("reconstructs line breaks, paragraph breaks, and x-gaps from transform coordinates when hasEOL is omitted", async () => {
    const doc = {
      numPages: 1,
      getPage: vi.fn(async () => ({
        getTextContent: async () => ({
          items: [
            { str: "Unit 2: Virtualization", hasEOL: false, transform: [1, 0, 0, 1, 50, 760], width: 150, height: 15 },
            // Same line split mid-word (gap = 0) and separate word (gap = 6 > threshold)
            { str: "Hyper", hasEOL: false, transform: [1, 0, 0, 1, 50, 738], width: 32, height: 12 },
            { str: "visor", hasEOL: false, transform: [1, 0, 0, 1, 82, 738], width: 28, height: 12 },
            { str: "basics", hasEOL: false, transform: [1, 0, 0, 1, 116, 738], width: 35, height: 12 },
            // Normal next line (dy = 18 = 1.5 * 12)
            { str: "runs guest VMs.", hasEOL: false, transform: [1, 0, 0, 1, 50, 720], width: 90, height: 12 },
            // Larger vertical gap -> paragraph break (dy = 30 = 2.5 * 12)
            { str: "Second paragraph starts here.", hasEOL: false, transform: [1, 0, 0, 1, 50, 690], width: 170, height: 12 },
          ],
        }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });

    const res = await extractPdfTextWithOcr(BAD);
    expect(res.pages[0]?.text).toBe(
      "Unit 2: Virtualization\nHypervisor basics\nruns guest VMs.\n\nSecond paragraph starts here."
    );
  });

  it("triggers OCR fallback when non-whitespace length is below LOW_TEXT_PAGE_THRESHOLD even if trimmed length exceeds 50 chars", async () => {
    // 20 lines of "1 a" -> trimmed length = 79 (>= 50), non-whitespace length = 40 (< 50)
    const items = Array.from({ length: 20 }, (_, i) => ({
      str: `${i % 10} a`,
      hasEOL: true,
      transform: [1, 0, 0, 1, 50, 760 - i * 15],
      width: 20,
      height: 12,
    }));
    const doc = {
      numPages: 1,
      getPage: vi.fn(async () => ({
        getTextContent: async () => ({ items }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });
    const renderPageToImage = vi.fn(async () => PNG);
    const ocrPageImage = vi.fn(async () => ({ text: "OCR recovered text", source: "ocr-tesseract" as const }));

    const res = await extractPdfTextWithOcr(BAD, { renderPageToImage, ocrPageImage });
    expect(res.ocrPagesCount).toBe(1);
    expect(res.pages[0]).toEqual({
      pageNumber: 1,
      text: "OCR recovered text",
      source: "ocr-tesseract",
    });
  });

  it("preserves headings so chunkPages detects real section headings instead of Document Start", async () => {
    const doc = {
      numPages: 2,
      getPage: vi.fn(async (p: number) => ({
        getTextContent: async () => ({
          items: p === 1
            ? [
                { str: "1.1 Cloud Service Models", hasEOL: true, transform: [1, 0, 0, 1, 50, 760], width: 160, height: 15 },
                { str: "Infrastructure as a Service provides virtualized compute and storage resources over the internet.", hasEOL: true, transform: [1, 0, 0, 1, 50, 730], width: 420, height: 12 },
              ]
            : [
                { str: "Unit 2: Virtualization", hasEOL: false, transform: [1, 0, 0, 1, 50, 760], width: 150, height: 15 },
                { str: "A hypervisor abstracts underlying hardware into isolated virtual machines for multi-tenant workloads.", hasEOL: false, transform: [1, 0, 0, 1, 50, 730], width: 430, height: 12 },
              ],
        }),
      })),
      cleanup: vi.fn(),
    };
    mockGetDocument.mockReturnValueOnce({ promise: Promise.resolve(doc) });

    const extracted = await extractPdfTextWithOcr(BAD);
    const chunks = chunkPages(extracted.pages, {
      assetId: "a1",
      groupId: "g1",
      title: "Cloud Notes",
    });

    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.section).toBe("1.1 Cloud Service Models");
    expect(chunks[1]?.section).toBe("Unit 2: Virtualization");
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
