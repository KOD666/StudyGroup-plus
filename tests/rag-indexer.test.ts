import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: { select: vi.fn(), insert: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/ocr/extract-text", () => ({
  extractPdfTextWithOcr: vi.fn(),
  extractImageText: vi.fn(),
}));
vi.mock("@/lib/ai/router", () => ({
  getConfiguredProviders: vi.fn(() => ({ groq: null, gemini: null })),
}));
vi.mock("@/lib/doc-to-md", () => ({ extractPptxToMarkdown: vi.fn() }));
vi.mock("@/lib/r2", () => ({ getR2Blob: vi.fn() }));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getConfiguredProviders } from "@/lib/ai/router";
import {
  LOUNGE_DAILY_AI_CAP,
  consumeLoungeAiDailyQuota,
  resetInMemoryDailyQuotas,
} from "@/lib/exam-prep/challenges/daily-cap";
import { extractImageText, extractPdfTextWithOcr } from "@/lib/ocr/extract-text";
import { MAX_OCR_PAGES_PER_PDF } from "@/lib/ocr/types";
import { extractPptxToMarkdown } from "@/lib/doc-to-md";
import { getR2Blob } from "@/lib/r2";
import {
  INSERT_BATCH_SIZE,
  computeContentHash,
  buildChunksForAssetBuffer,
  indexAssetChunks,
  indexAssetSafe,
  deleteAssetChunksSafe,
} from "@/lib/rag/indexer";
import { POST as reindexAsset } from "@/app/api/assets/[assetId]/reindex/route";
import { runRetrievalEval } from "../evals/runners/retrieval.ts";

const sel = (rows: unknown[]) => {
  const whereObj = { where: () => ({ limit: async () => rows }) };
  return { from: () => ({ ...whereObj, innerJoin: () => whereObj }) } as any;
};

const req = (id: string) =>
  [
    new NextRequest(`http://localhost/api/assets/${id}/reindex`, { method: "POST" }),
    { params: Promise.resolve({ assetId: id }) },
  ] as const;

describe("RAG Indexer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetInMemoryDailyQuotas();
    vi.mocked(getConfiguredProviders).mockReturnValue({ groq: null, gemini: null });
  });

  it("computes deterministic SHA-256 hex content hashes", () => {
    const h1 = computeContentHash(Buffer.from("hello world"));
    const h2 = computeContentHash(new Uint8Array(Buffer.from("hello world")));
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(computeContentHash(Buffer.from("hello world!")));
  });

  it("builds chunks for pdf, pptx, md, and transcript buffers", async () => {
    vi.mocked(extractPdfTextWithOcr).mockResolvedValue({
      numPages: 1,
      ocrPagesCount: 0,
      fullText: "",
      pages: [{ pageNumber: 2, text: "# Virtual Memory\nPaging frames.", source: "pdf-text" }],
    });
    vi.mocked(extractPptxToMarkdown).mockResolvedValue("## Slide 1: Networks\n\nTCP control.");

    const pdf = await buildChunksForAssetBuffer({
      assetId: "a1", groupId: "g1", title: "OS.pdf", fileType: "pdf", buffer: Buffer.from("%PDF-1.4"),
    });
    expect(pdf.chunks[0]).toMatchObject({ pageStart: 2, pageEnd: 2, section: "Virtual Memory" });
    expect(extractPdfTextWithOcr).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({
        maxOcrPages: MAX_OCR_PAGES_PER_PDF,
        renderPageToImage: expect.any(Function),
        ocrPageImage: expect.any(Function),
      })
    );

    const pptx = await buildChunksForAssetBuffer({
      assetId: "a2", groupId: "g1", title: "Net.pptx", fileType: "pptx", buffer: Buffer.from("PK\x03\x04"),
    });
    expect(pptx.chunks[0]).toMatchObject({ pageStart: 1, section: "Networks" });

    const md = await buildChunksForAssetBuffer({
      assetId: "a3", groupId: "g1", title: "N.md", fileType: "md", buffer: Buffer.from("## Intro\nBody"),
    });
    const tr = await buildChunksForAssetBuffer({
      assetId: "a4", groupId: "g1", title: "C.txt", fileType: "transcript", buffer: Buffer.from("Line 1"),
    });
    expect(md.chunks[0]?.section).toBe("Intro");
    expect(tr.chunks[0]?.content).toBe("Line 1");
  });

  it("deletes chunks on missing asset, skips matching hash, and re-indexes on change or force", async () => {
    const deleteWhere = vi.fn(async () => []);
    const fakeDb = {
      select: vi.fn(() => sel([])),
      delete: vi.fn(() => ({ where: deleteWhere })),
      insert: vi.fn(),
    } as any;

    expect(await indexAssetChunks("missing", { database: fakeDb })).toEqual({ indexed: 0, skipped: false });
    expect(deleteWhere).toHaveBeenCalledTimes(1);

    const buf = Buffer.from("# Title\nUnchanged body");
    const hash = computeContentHash(buf);
    const asset = { id: "a1", groupId: "g1", title: "N.md", fileType: "md", r2Key: "k1" };
    let n = 0;
    fakeDb.select.mockImplementation(() => sel(++n === 1 ? [asset] : [{ contentHash: hash }]));
    expect(await indexAssetChunks("a1", { database: fakeDb, getBlob: async () => ({ buffer: buf }) }))
      .toEqual({ indexed: 0, skipped: true });
    expect(fakeDb.insert).not.toHaveBeenCalled();

    const batches: unknown[][] = [];
    fakeDb.insert.mockReturnValue({ values: async (rows: unknown[]) => batches.push(rows) });
    fakeDb.select.mockImplementation(() => sel([asset]));
    const forced = await indexAssetChunks("a1", {
      force: true, database: fakeDb, getBlob: async () => ({ buffer: buf }),
    });
    expect(forced).toEqual({ indexed: 1, skipped: false });
    expect(batches).toHaveLength(1);
  });

  it("re-indexes on content hash mismatch and batches inserts in groups of 100", async () => {
    const sections = Array.from({ length: 120 }, (_, i) => `## Sec ${i}\nParagraph ${i}.`).join("\n\n");
    const batches: unknown[][] = [];
    let n = 0;
    const fakeDb = {
      select: vi.fn(() =>
        sel(++n === 1 ? [{ id: "a1", groupId: "g1", title: "Big.md", fileType: "md", r2Key: "k1" }] : [{ contentHash: "old" }])
      ),
      delete: vi.fn(() => ({ where: vi.fn(async () => []) })),
      insert: vi.fn(() => ({ values: async (rows: unknown[]) => batches.push(rows) })),
    } as any;

    const res = await indexAssetChunks("a1", { database: fakeDb, getBlob: async () => ({ buffer: Buffer.from(sections) }) });
    expect(INSERT_BATCH_SIZE).toBe(100);
    expect(res).toEqual({ indexed: 120, skipped: false });
    expect(batches.map((b) => b.length)).toEqual([100, 20]);
  });

  it("safe wrappers catch and log errors without throwing", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(db.select).mockImplementation(() => { throw new Error("db down"); });
    vi.mocked(db.delete).mockImplementation(() => { throw new Error("delete failed"); });
    await expect(indexAssetSafe("a1")).resolves.toBeUndefined();
    await expect(deleteAssetChunksSafe("a1")).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });

  it("enforces auth, 404, and uploader/creator permissions on POST /api/assets/[assetId]/reindex", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: null } as any);
    expect((await reindexAsset(...req("a1"))).status).toBe(401);

    vi.mocked(auth).mockResolvedValue({ userId: "clerk_1" } as any);
    let call = 0;
    vi.mocked(db.select).mockImplementation(() => sel(++call === 1 ? [{ id: "u1" }] : []));
    expect((await reindexAsset(...req("a1"))).status).toBe(404);

    const otherAsset = { id: "a1", groupId: "g1", uploaderId: "other", title: "N.md", fileType: "md", r2Key: "k1" };
    call = 0;
    vi.mocked(db.select).mockImplementation(() => {
      call++;
      if (call === 1) return sel([{ id: "u1" }]);
      if (call <= 3) return sel([otherAsset]);
      if (call === 4) return sel([{ creatorId: "other-creator" }]);
      return sel([{ id: "m1", userId: "u1", groupId: "g1", role: "member", assetAccess: ["a1"] }]);
    });
    expect((await reindexAsset(...req("a1"))).status).toBe(403);

    call = 0;
    const myAsset = { ...otherAsset, uploaderId: "u1" };
    vi.mocked(db.select).mockImplementation(() => {
      call++;
      if (call === 1) return sel([{ id: "u1" }]);
      if (call === 2 || call === 3 || call === 7) return sel([myAsset]);
      if (call === 5) return sel([{ id: "m1", userId: "u1", groupId: "g1", role: "member", assetAccess: [] }]);
      return sel([{ creatorId: "other-creator" }]);
    });
    vi.mocked(db.delete).mockReturnValue({ where: async () => [] } as any);
    vi.mocked(db.insert).mockReturnValue({ values: async () => [] } as any);
    vi.mocked(getR2Blob).mockResolvedValue({ buffer: Buffer.from("# Doc\nHello") });

    const res200 = await reindexAsset(...req("a1"));
    expect(res200.status).toBe(200);
    expect(await res200.json()).toEqual({ indexed: 1, skipped: false });
  });

  it("switches ocrPageImage to local-only when daily lounge AI quota is exhausted without crashing", async () => {
    vi.mocked(getConfiguredProviders).mockReturnValue({
      groq: null,
      gemini: { apiKey: "k", model: "gemini-3.5-flash-lite" },
    });

    // Leave 1 remaining call in the lounge's daily quota
    for (let i = 0; i < LOUNGE_DAILY_AI_CAP - 1; i++) {
      const q = await consumeLoungeAiDailyQuota("g-quota", LOUNGE_DAILY_AI_CAP);
      expect(q.allowed).toBe(true);
    }

    vi.mocked(extractImageText)
      .mockResolvedValueOnce({ text: "Page 1 Vision", source: "ocr-gemini" })
      .mockResolvedValueOnce({ text: "Page 2 Local", source: "ocr-tesseract" })
      .mockRejectedValueOnce(new Error("local ocr unavailable"));

    vi.mocked(extractPdfTextWithOcr).mockImplementationOnce(async (_bytes, opts) => {
      const img = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const r1 = await opts!.ocrPageImage!(img);
      const r2 = await opts!.ocrPageImage!(img);
      const r3 = await opts!.ocrPageImage!(img);
      return {
        numPages: 3,
        ocrPagesCount: 3,
        fullText: "",
        pages: [
          { pageNumber: 1, text: r1.text, source: r1.source },
          { pageNumber: 2, text: r2.text, source: r2.source },
          { pageNumber: 3, text: r3.text, source: r3.source },
        ],
      };
    });

    const built = await buildChunksForAssetBuffer({
      assetId: "a-scanned",
      groupId: "g-quota",
      title: "Scanned.pdf",
      fileType: "pdf",
      buffer: Buffer.from("%PDF-1.4"),
    });

    expect(extractImageText).toHaveBeenNthCalledWith(1, expect.any(Uint8Array), "image/png", {
      mode: "auto",
    });
    expect(extractImageText).toHaveBeenNthCalledWith(2, expect.any(Uint8Array), "image/png", {
      mode: "local-only",
    });
    expect(extractImageText).toHaveBeenNthCalledWith(3, expect.any(Uint8Array), "image/png", {
      mode: "local-only",
    });
    const combined = built.chunks.map((c) => c.content).join("\n");
    expect(combined).toContain("Page 1 Vision");
    expect(combined).toContain("Page 2 Local");

    // Confirm quota was not breached beyond LOUNGE_DAILY_AI_CAP
    const after = await consumeLoungeAiDailyQuota("g-quota", LOUNGE_DAILY_AI_CAP);
    expect(after.allowed).toBe(false);
  });

  it("runRetrievalEval computes recall@3, recall@5, and MRR against retrieval-corpus.json", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ret-eval-"));
    try {
      await fs.writeFile(path.join(dir, "retrieval.json"), JSON.stringify([
        { id: "q1", subject: "OS", question: "thrashing working set", relevantTargets: [{ assetTitle: "OS.pdf", page: 12 }] },
      ]));
      await fs.writeFile(path.join(dir, "retrieval-corpus.json"), JSON.stringify([
        { id: "c1", assetId: "a1", groupId: "g1", title: "OS.pdf", section: "Intro", pageStart: 1, pageEnd: 1, chunkIndex: 0, content: "Scheduling basics", tokenEstimate: 3 },
        { id: "c2", assetId: "a1", groupId: "g1", title: "OS.pdf", section: "VM", pageStart: 12, pageEnd: 12, chunkIndex: 1, content: "Thrashing occurs when the working set exceeds frames.", tokenEstimate: 9 },
      ]));
      const res = await runRetrievalEval(dir);
      expect(res.present).toBe(true);
      expect(res.metrics?.["recall@3"]?.value).toBe(1);
      expect(res.metrics?.["recall@5"]?.value).toBe(1);
      expect(res.metrics?.MRR?.value).toBe(1);
      expect(res.baseline?.["recall@3"]?.value).toBeDefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
