import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { assetChunks } from "@/models";
import {
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  embedQuery,
  embedTexts,
  isEmbeddingsEnabled,
} from "@/lib/rag/embeddings";
import {
  backfillMissingChunkEmbeddings,
  computeContentHash,
  indexAssetChunks,
} from "@/lib/rag/indexer";

function makeVector(seed: number, dims = EMBEDDING_DIMENSIONS): number[] {
  return Array.from({ length: dims }, (_, i) => Number(((seed + i * 0.001) % 1).toFixed(6)));
}

describe("RAG Gemini Embeddings & Backfill", () => {
  const origKey = process.env.GEMINI_API_KEY;
  const origDisable = process.env.DISABLE_GEMINI_EMBEDDINGS;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "AIzaSyTestSecretKeyDoNotLeak12345";
    delete process.env.DISABLE_GEMINI_EMBEDDINGS;
  });

  afterEach(() => {
    if (origKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = origKey;
    }
    if (origDisable === undefined) {
      delete process.env.DISABLE_GEMINI_EMBEDDINGS;
    } else {
      process.env.DISABLE_GEMINI_EMBEDDINGS = origDisable;
    }
  });

  it("defines nullable 768-dim embedding column on assetChunks schema", () => {
    const cols = getTableColumns(assetChunks);
    expect(cols.embedding).toBeDefined();
    expect(cols.embedding.notNull).toBe(false);
    expect(cols.embedding.getSQLType()).toBe(`vector(${EMBEDDING_DIMENSIONS})`);
  });

  it("respects DISABLE_GEMINI_EMBEDDINGS=true and missing GEMINI_API_KEY in isEmbeddingsEnabled", () => {
    expect(isEmbeddingsEnabled()).toBe(true);

    process.env.DISABLE_GEMINI_EMBEDDINGS = "true";
    expect(isEmbeddingsEnabled()).toBe(false);

    delete process.env.DISABLE_GEMINI_EMBEDDINGS;
    process.env.GEMINI_API_KEY = "   ";
    expect(isEmbeddingsEnabled()).toBe(false);
  });

  it("calls batchEmbedContents with 768 outputDimensionality, x-goog-api-key, and batches of 50", async () => {
    expect(EMBEDDING_DIMENSIONS).toBe(768);
    expect(DEFAULT_GEMINI_EMBEDDING_MODEL).toBe("gemini-embedding-001");
    expect(EMBEDDING_BATCH_SIZE).toBe(50);

    const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body,
      });
      return new Response(
        JSON.stringify({
          embeddings: body.requests.map((_: unknown, idx: number) => ({
            values: makeVector(idx + 1),
          })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const texts = Array.from({ length: 65 }, (_, i) => `Chunk ${i}: ${"x".repeat(i === 0 ? 7500 : 10)}`);
    const vectors = await embedTexts(texts, { fetchImpl: fetchMock });

    expect(vectors).not.toBeNull();
    expect(vectors).toHaveLength(65);
    expect(vectors?.[0]).toHaveLength(768);
    expect(calls).toHaveLength(2);

    expect(calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents"
    );
    expect(calls[0]?.headers["x-goog-api-key"]).toBe("AIzaSyTestSecretKeyDoNotLeak12345");
    expect(calls[0]?.body.requests).toHaveLength(50);
    expect(calls[1]?.body.requests).toHaveLength(15);

    const firstReq = calls[0]?.body.requests[0];
    expect(firstReq).toMatchObject({
      model: "models/gemini-embedding-001",
      taskType: "RETRIEVAL_DOCUMENT",
      outputDimensionality: 768,
    });
    expect(firstReq.content.parts[0].text.length).toBeLessThanOrEqual(6000);
  });

  it("uses RETRIEVAL_QUERY for embedQuery and returns null on blank query", async () => {
    const capturedBodies: any[] = [];
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      capturedBodies.push(body);
      return new Response(
        JSON.stringify({ embeddings: [{ values: makeVector(0.5) }] }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    expect(await embedQuery("   ", { fetchImpl: fetchMock })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const vec = await embedQuery("What is virtual memory thrashing?", { fetchImpl: fetchMock });
    expect(vec).toHaveLength(768);
    expect(capturedBodies[0]?.requests[0]).toMatchObject({
      taskType: "RETRIEVAL_QUERY",
      outputDimensionality: 768,
    });
  });

  it("returns null without calling fetch when DISABLE_GEMINI_EMBEDDINGS=true", async () => {
    process.env.DISABLE_GEMINI_EMBEDDINGS = "true";
    const fetchMock = vi.fn() as unknown as typeof fetch;

    const result = await embedTexts(["Test chunk"], { fetchImpl: fetchMock });
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null cleanly on 429 rate limit or network error without throwing or leaking API key", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const fetch429 = vi.fn(
      async () => new Response(JSON.stringify({ error: { message: "Quota exceeded" } }), { status: 429 })
    ) as unknown as typeof fetch;

    const res429 = await embedTexts(["Secret study note content"], { fetchImpl: fetch429 });
    expect(res429).toBeNull();

    const fetchErr = vi.fn(async () => {
      throw new Error("Request failed for AIzaSyTestSecretKeyDoNotLeak12345");
    }) as unknown as typeof fetch;

    const resErr = await embedTexts(["Another secret study note"], { fetchImpl: fetchErr });
    expect(resErr).toBeNull();

    // Invalid dimension response also degrades gracefully to null
    const fetchBadDims = vi.fn(async () =>
      new Response(JSON.stringify({ embeddings: [{ values: [0.1, 0.2] }] }), { status: 200 })
    ) as unknown as typeof fetch;

    const resBadDims = await embedTexts(["Note"], { fetchImpl: fetchBadDims });
    expect(resBadDims).toBeNull();

    expect(warnSpy).toHaveBeenCalledTimes(3);
    for (const call of warnSpy.mock.calls) {
      const msg = String(call[0]);
      expect(msg).not.toContain("AIzaSyTestSecretKeyDoNotLeak12345");
      expect(msg).not.toContain("Secret study note content");
      expect(msg).not.toContain("Another secret study note");
    }

    warnSpy.mockRestore();
  });

  it("indexAssetChunks attaches embeddings when available and still indexes with null embeddings when embedChunks fails", async () => {
    const insertedBatches: Array<Array<Record<string, unknown>>> = [];
    const assetRow = { id: "a1", groupId: "g1", title: "OS.md", fileType: "md", r2Key: "k1" };

    const makeFakeDb = () => {
      let selectCount = 0;
      const sel = (rows: unknown[]) => ({
        from: () => ({
          where: () => ({
            limit: async () => rows,
          }),
        }),
      });
      return {
        select: vi.fn(() => sel(++selectCount === 1 ? [assetRow] : [])),
        update: vi.fn(() => ({ set: () => ({ where: async () => [] }) })),
        delete: vi.fn(() => ({ where: async () => [] })),
        insert: vi.fn(() => ({
          values: async (rows: Array<Record<string, unknown>>) => {
            insertedBatches.push(rows);
            return [];
          },
        })),
      } as any;
    };

    const buf = Buffer.from("# Paging\nPage tables map virtual pages to physical frames.");
    const vec = makeVector(0.25);

    // 1. Embeddings succeed
    const okRes = await indexAssetChunks("a1", {
      database: makeFakeDb(),
      getBlob: async () => ({ buffer: buf, contentHash: computeContentHash(buf) } as any),
      embedChunks: async (texts) => texts.map(() => vec),
    });
    expect(okRes).toEqual({ indexed: 1, skipped: false });
    expect(insertedBatches[0]?.[0]?.embedding).toEqual(vec);

    // 2. Embeddings throw -> still indexes with embedding: null so keyword search works
    insertedBatches.length = 0;
    const fallbackRes = await indexAssetChunks("a1", {
      database: makeFakeDb(),
      getBlob: async () => ({ buffer: buf }),
      embedChunks: async () => {
        throw new Error("429 rate limited");
      },
    });
    expect(fallbackRes).toEqual({ indexed: 1, skipped: false });
    expect(insertedBatches[0]?.[0]?.embedding).toBeNull();
  });

  it("backfillMissingChunkEmbeddings embeds null-embedding chunks in batches and stops cleanly on failure", async () => {
    const store = [
      { id: "00000000-0000-0000-0000-000000000001", title: "OS.md", section: "S1", content: "Chunk 1", embedding: null as number[] | null },
      { id: "00000000-0000-0000-0000-000000000002", title: "OS.md", section: "S2", content: "Chunk 2", embedding: null as number[] | null },
      { id: "00000000-0000-0000-0000-000000000003", title: "OS.md", section: "S3", content: "Chunk 3", embedding: makeVector(0.9) },
      { id: "00000000-0000-0000-0000-000000000004", title: "OS.md", section: "S4", content: "Chunk 4", embedding: null as number[] | null },
    ];

    let cursorIdx = 0;
    const fakeDb = {
      select: vi.fn(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async (limit: number) => {
                const missing = store.slice(cursorIdx).filter((r) => r.embedding === null);
                const slice = missing.slice(0, limit);
                if (slice.length > 0) {
                  const lastId = slice[slice.length - 1]!.id;
                  cursorIdx = store.findIndex((r) => r.id === lastId) + 1;
                }
                return slice.map(({ id, title, section, content }) => ({ id, title, section, content }));
              },
            }),
          }),
        }),
      })),
      update: vi.fn(() => ({
        set: (vals: { embedding?: number[] | null }) => ({
          where: async () => {
            // Apply update to next null item matching test order when called sequentially
            const target = store.find((r) => r.embedding === null);
            if (target && vals.embedding) {
              target.embedding = vals.embedding;
            }
            return [];
          },
        }),
      })),
    } as any;

    const embedFn = vi.fn(async (texts: string[]) => texts.map((_, idx) => makeVector(idx + 0.1)));
    const summary = await backfillMissingChunkEmbeddings({
      batchSize: 2,
      database: fakeDb,
      embedChunks: embedFn,
    });

    expect(summary).toEqual({
      scanned: 3,
      updated: 3,
      failed: 0,
      batches: 2,
      stoppedReason: "completed",
    });
    expect(embedFn).toHaveBeenCalledTimes(2);
    expect(store.every((r) => r.embedding !== null)).toBe(true);

    // Verify graceful stop on failure when embedding returns null
    cursorIdx = 0;
    store[0]!.embedding = null;
    store[1]!.embedding = null;
    const failSummary = await backfillMissingChunkEmbeddings({
      batchSize: 2,
      database: fakeDb,
      embedChunks: async () => null,
    });
    expect(failSummary).toEqual({
      scanned: 2,
      updated: 0,
      failed: 2,
      batches: 1,
      stoppedReason: "embed_failed",
    });
  });
});
