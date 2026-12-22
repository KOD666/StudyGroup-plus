import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ai/router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/router")>();
  return {
    ...actual,
    callVisionOcr: vi.fn(),
    getConfiguredProviders: vi.fn(() => ({ groq: null, gemini: null })),
  };
});

vi.mock("@/lib/ocr/tesseract-ocr", () => ({
  runTesseractOcr: vi.fn(),
}));

import { callVisionOcr, getConfiguredProviders } from "@/lib/ai/router";
import { runTesseractOcr } from "@/lib/ocr/tesseract-ocr";
import {
  LOUNGE_DAILY_AI_CAP,
  consumeLoungeAiDailyQuota,
  resetInMemoryDailyQuotas,
} from "@/lib/exam-prep/challenges/daily-cap";
import { detectImageMimeType } from "@/lib/ocr/extract-text";
import { buildChunksForAssetBuffer, indexAssetChunks } from "@/lib/rag/indexer";
import { retrieveAccessibleChunks } from "@/lib/rag/retriever";
import { assets, assetChunks, memberships, groups } from "@/models";

/**
 * Generates a valid PDF 1.4 containing `pageCount` image-only pages (no PDF text operators).
 * Each page embeds an uncompressed 24-bit RGB Image XObject so pdfjs-dist + sharp
 * decode real raster pixels from the PDF.
 */
function createSyntheticScannedPdf(pageCount: number, width = 32, height = 16): Buffer {
  const objects: Array<string | Buffer> = [];
  const pageObjIds: number[] = [];

  // 1: Catalog, 2: Pages
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(""); // placeholder for Pages object 2

  let nextId = 3;
  for (let p = 0; p < pageCount; p++) {
    const pageId = nextId++;
    const contentId = nextId++;
    const imageId = nextId++;
    pageObjIds.push(pageId);

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    const streamCmd = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
    objects.push(
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(streamCmd, "ascii")} >>\nstream\n${streamCmd}\nendstream\nendobj\n`
    );

    const rgb = Buffer.alloc(width * height * 3);
    for (let i = 0; i < rgb.length; i += 3) {
      rgb[i] = (40 + p * 40) % 255;
      rgb[i + 1] = 180;
      rgb[i + 2] = 220;
    }

    const imgHeader = Buffer.from(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${rgb.length} >>\nstream\n`,
      "ascii"
    );
    const imgFooter = Buffer.from("\nendstream\nendobj\n", "ascii");
    objects.push(Buffer.concat([imgHeader, rgb, imgFooter]));
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`;

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "ascii")];
  const offsets: number[] = [0];
  let cursor = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(cursor);
    const buf = typeof obj === "string" ? Buffer.from(obj, "ascii") : obj;
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${offsets.length}\n`, "0000000000 65535 f \n"];
  for (let i = 1; i < offsets.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  xrefLines.push(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  chunks.push(Buffer.from(xrefLines.join(""), "ascii"));

  return Buffer.concat(chunks);
}

/**
 * Minimal in-memory Drizzle-compatible fake DB covering indexer + retriever queries.
 */
function createInMemoryRagDb(seed: {
  asset: { id: string; groupId: string; uploaderId: string; title: string; fileType: string; r2Key: string };
  creatorId: string;
  memberId: string;
}) {
  const storedChunks: Array<Record<string, unknown>> = [];
  let seq = 1;

  const fakeDb = {
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const where = () => {
          const resolveRows = async () => {
            if (table === assets) {
              return [seed.asset];
            }
            if (table === assetChunks) {
              if (fields && "contentHash" in fields && !("content" in fields)) {
                return storedChunks.map((c) => ({ contentHash: c.contentHash }));
              }
              return storedChunks;
            }
            if (table === groups) {
              return [{ creatorId: seed.creatorId }];
            }
            if (table === memberships) {
              return [
                {
                  id: "mem-1",
                  groupId: seed.asset.groupId,
                  userId: seed.memberId,
                  role: "member",
                  assetAccess: [seed.asset.id],
                },
              ];
            }
            return [];
          };
          const promise = resolveRows();
          return {
            limit: async (n: number) => (await promise).slice(0, n),
            then: promise.then.bind(promise),
          };
        };
        return {
          where,
          innerJoin: () => ({ where }),
        };
      },
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === assetChunks) {
          storedChunks.length = 0;
        }
        return [];
      },
    }),
    insert: (table: unknown) => ({
      values: async (rows: Array<Record<string, unknown>>) => {
        if (table === assetChunks) {
          for (const row of rows) {
            storedChunks.push({ id: `chunk-${seq++}`, ...row });
          }
        }
        return [];
      },
    }),
  };

  return { fakeDb: fakeDb as never, storedChunks };
}

describe("Scanned PDF OCR -> Indexer -> Retriever integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryDailyQuotas();
    vi.mocked(getConfiguredProviders).mockReturnValue({ groq: null, gemini: null });
  });

  it("extracts embedded raster images from a real scanned PDF, indexes chunks, and retrieves them via BM25", async () => {
    const pdfBuffer = createSyntheticScannedPdf(1, 32, 16);
    vi.mocked(runTesseractOcr).mockImplementation(async (imgBytes) => {
      expect(detectImageMimeType(imgBytes)).toBe("image/png");
      return "Belady anomaly occurs in FIFO page replacement when increasing page frames increases page faults.";
    });

    const { fakeDb, storedChunks } = createInMemoryRagDb({
      asset: {
        id: "asset-scan-1",
        groupId: "group-scan-1",
        uploaderId: "user-uploader",
        title: "ScannedLecture.pdf",
        fileType: "pdf",
        r2Key: "scans/lecture1.pdf",
      },
      creatorId: "user-creator",
      memberId: "user-student",
    });

    const indexed = await indexAssetChunks("asset-scan-1", {
      database: fakeDb,
      getBlob: async () => ({ buffer: pdfBuffer }),
    });

    expect(indexed.indexed).toBeGreaterThan(0);
    expect(storedChunks).toHaveLength(indexed.indexed);
    expect(runTesseractOcr).toHaveBeenCalledTimes(1);

    const search = await retrieveAccessibleChunks({
      userId: "user-student",
      groupId: "group-scan-1",
      query: "Belady anomaly FIFO page replacement",
      database: fakeDb,
    });

    expect(search.results.length).toBeGreaterThan(0);
    expect(search.results[0]?.chunk.assetId).toBe("asset-scan-1");
    expect(search.results[0]?.chunk.pageStart).toBe(1);
    expect(search.results[0]?.chunk.content).toContain("Belady anomaly");
  });

  it("stops OCR after maxOcrPages on a multi-page scanned PDF", async () => {
    const pdfBuffer = createSyntheticScannedPdf(4, 24, 12);
    let pageCounter = 0;
    vi.mocked(runTesseractOcr).mockImplementation(async () => {
      pageCounter++;
      return `# Section ${pageCounter}\nScanned page content ${pageCounter}`;
    });

    const built = await buildChunksForAssetBuffer({
      assetId: "asset-multi",
      groupId: "group-multi",
      title: "FourPages.pdf",
      fileType: "pdf",
      buffer: pdfBuffer,
      maxOcrPages: 2,
    });

    expect(runTesseractOcr).toHaveBeenCalledTimes(2);
    expect(built.chunks).toHaveLength(2);
    expect(built.chunks.map((c) => c.pageStart)).toEqual([1, 2]);
  });

  it("enforces lounge daily AI quota across multi-page scanned PDF and falls back to local Tesseract", async () => {
    vi.mocked(getConfiguredProviders).mockReturnValue({
      groq: null,
      gemini: { apiKey: "k", model: "gemini-3.5-flash-lite" },
    });

    // Exhaust all but 1 unit of the daily lounge AI cap
    for (let i = 0; i < LOUNGE_DAILY_AI_CAP - 1; i++) {
      await consumeLoungeAiDailyQuota("group-cap", LOUNGE_DAILY_AI_CAP);
    }

    vi.mocked(callVisionOcr).mockResolvedValue({
      text: "# Page One\nVision OCR text",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      fallbackUsed: false,
    });
    let localCount = 0;
    vi.mocked(runTesseractOcr).mockImplementation(async () => {
      localCount++;
      return `# Local Page ${localCount}\nFallback local OCR text`;
    });

    const pdfBuffer = createSyntheticScannedPdf(3, 24, 12);
    const built = await buildChunksForAssetBuffer({
      assetId: "asset-cap",
      groupId: "group-cap",
      title: "CapTest.pdf",
      fileType: "pdf",
      buffer: pdfBuffer,
    });

    expect(callVisionOcr).toHaveBeenCalledTimes(1);
    expect(runTesseractOcr).toHaveBeenCalledTimes(2);
    expect(built.chunks).toHaveLength(3);

    const extra = await consumeLoungeAiDailyQuota("group-cap", LOUNGE_DAILY_AI_CAP);
    expect(extra.allowed).toBe(false);
  });
});
