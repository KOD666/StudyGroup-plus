import { createHash } from "node:crypto";
import { after } from "next/server";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { getConfiguredProviders } from "@/lib/ai/router";
import { db, type DatabaseInstance } from "@/lib/db";
import { extractPptxToMarkdown } from "@/lib/doc-to-md";
import {
  LOUNGE_DAILY_AI_CAP,
  consumeLoungeAiDailyQuota,
} from "@/lib/exam-prep/challenges/daily-cap";
import { extractImageText, extractPdfTextWithOcr } from "@/lib/ocr/extract-text";
import { createPdfPageRenderer } from "@/lib/ocr/render-pdf-page";
import { MAX_OCR_PAGES_PER_PDF, type OcrImageResult } from "@/lib/ocr/types";
import { getR2Blob } from "@/lib/r2";
import { assets, assetChunks, type AssetIndexStatus } from "@/models";
import { chunkMarkdownDocument, chunkPages } from "./chunker";
import {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_DIMENSIONS,
  embedTexts,
  formatChunkEmbeddingText,
  isEmbeddingsEnabled,
  runEmbeddingBackfillLoop,
  type BackfillEmbeddingsResult,
} from "./embeddings";
import type { ChunkSourceMeta, DocumentChunkInput } from "./types";

export type { AssetIndexStatus } from "@/models";
export type { BackfillEmbeddingsResult } from "./embeddings";

export const INSERT_BATCH_SIZE = 100;
const MAX_INDEX_ERROR_LENGTH = 240;

interface IndexLogEvent {
  event: "asset_index_completed" | "asset_index_failed";
  assetId: string;
  groupId: string | null;
  status: AssetIndexStatus;
  indexedCount?: number;
  skipped?: boolean;
  error?: string;
}

function logIndexEvent(level: "info" | "error", payload: IndexLogEvent): void {
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else {
    console.info(line);
  }
}

/**
 * Converts an indexing error into a plain, single-line message capped at
 * 240 characters, stripping stack traces, raw SQL dumps, and secret tokens.
 */
export function toPlainIndexError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "Document indexing failed";

  let cleaned = raw.split(/\r?\n/)[0] ?? "";

  if (
    /failed query:|insert\s+into\b|update\s+\S+\s+set\b|delete\s+from\b|select\s+.+\bfrom\b/i.test(
      cleaned
    )
  ) {
    cleaned = cleaned.replace(
      /\b(failed query:|insert\s+into\b|update\s+\S+\s+set\b|delete\s+from\b|select\s+.*?\s+from\b).*/i,
      "Database error while indexing document"
    );
  }

  cleaned = cleaned
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(
      /(https?|postgres(?:ql)?|redis|mysql):\/\/[^/\s]+@[^\s]+/gi,
      "$1://[redacted]"
    )
    .replace(
      /\b(AIza[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z_-]{10,}|(?:sk|pk)_(?:live|test)_[0-9A-Za-z_-]{10,}|ghp_[0-9A-Za-z]{10,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?)\b/g,
      "[redacted]"
    )
    .replace(
      /\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*\S+/gi,
      "$1=[redacted]"
    )
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "Document indexing failed";
  }

  if (cleaned.length > MAX_INDEX_ERROR_LENGTH) {
    return `${cleaned.slice(0, MAX_INDEX_ERROR_LENGTH - 3)}...`;
  }

  return cleaned;
}

async function updateAssetIndexStatus(
  database: DatabaseInstance,
  assetId: string,
  values: {
    indexStatus: AssetIndexStatus;
    indexError: string | null;
    indexedAt?: Date | null;
  }
): Promise<void> {
  if (typeof (database as { update?: unknown }).update !== "function") {
    return;
  }
  await database.update(assets).set(values).where(eq(assets.id, assetId));
}

export interface BuildChunksParams {
  assetId: string;
  groupId: string;
  title: string;
  fileType: string;
  buffer: Buffer;
  database?: DatabaseInstance;
  maxOcrPages?: number;
}

export type EmbedChunksFn = (
  texts: string[]
) => Promise<Array<number[] | null> | null>;

export interface IndexAssetOptions {
  force?: boolean;
  database?: DatabaseInstance;
  getBlob?: typeof getR2Blob;
  embedChunks?: EmbedChunksFn;
}

export interface BackfillChunkEmbeddingsOptions {
  batchSize?: number;
  maxBatches?: number;
  database?: DatabaseInstance;
  embedChunks?: EmbedChunksFn;
}

/** Computes a deterministic SHA-256 hex digest for an asset buffer. */
export function computeContentHash(buffer: Buffer | Uint8Array): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function toArrayBuffer(buffer: Buffer | Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(ab).set(buffer);
  return ab;
}

function createQuotaAwarePdfOcr(
  groupId: string,
  database?: DatabaseInstance
): (img: Uint8Array) => Promise<OcrImageResult> {
  const providers = getConfiguredProviders();
  const hasAiProvider = Boolean(providers.gemini || providers.groq);
  let quotaExhausted = false;

  return async (img: Uint8Array): Promise<OcrImageResult> => {
    let mode: "auto" | "local-only" =
      hasAiProvider && !quotaExhausted ? "auto" : "local-only";

    if (mode === "auto" && groupId && groupId !== "eval") {
      try {
        const quota = await consumeLoungeAiDailyQuota(
          groupId,
          LOUNGE_DAILY_AI_CAP,
          database,
          1
        );
        if (!quota.allowed) {
          quotaExhausted = true;
          mode = "local-only";
        }
      } catch {
        quotaExhausted = true;
        mode = "local-only";
      }
    }

    try {
      return await extractImageText(img, "image/png", { mode });
    } catch {
      return { text: "", source: "ocr-tesseract" };
    }
  };
}

/** Extracts and chunks an asset buffer according to its file type. */
export async function buildChunksForAssetBuffer(
  params: BuildChunksParams
): Promise<{ chunks: DocumentChunkInput[]; contentHash: string }> {
  const contentHash = computeContentHash(params.buffer);
  const meta: ChunkSourceMeta = {
    assetId: params.assetId,
    groupId: params.groupId,
    title: params.title,
  };

  let chunks: DocumentChunkInput[];
  switch (params.fileType) {
    case "pdf": {
      const pdfBytes = new Uint8Array(params.buffer);
      const pageRenderer = createPdfPageRenderer(pdfBytes);
      const ocrPageImage = createQuotaAwarePdfOcr(params.groupId, params.database);
      try {
        const extracted = await extractPdfTextWithOcr(pdfBytes, {
          maxOcrPages: params.maxOcrPages ?? MAX_OCR_PAGES_PER_PDF,
          renderPageToImage: pageRenderer.renderPageToImage,
          ocrPageImage,
        });
        chunks = chunkPages(extracted.pages, meta);
      } finally {
        await pageRenderer.cleanup();
      }
      break;
    }
    case "pptx": {
      const markdown = await extractPptxToMarkdown(toArrayBuffer(params.buffer));
      chunks = chunkMarkdownDocument(markdown, meta);
      break;
    }
    case "md":
    case "transcript": {
      chunks = chunkMarkdownDocument(params.buffer.toString("utf-8"), meta);
      break;
    }
    default: {
      chunks = [];
      break;
    }
  }

  return { chunks, contentHash };
}

/**
 * Indexes (or re-indexes) chunks for a single active asset into `asset_chunks`.
 * Extracts and chunks before touching `asset_chunks`, replaces chunks atomically
 * inside a database transaction when available, and tracks `indexStatus`.
 */
export async function indexAssetChunks(
  assetId: string,
  options?: IndexAssetOptions
): Promise<{ indexed: number; skipped: boolean }> {
  const d = options?.database ?? db;
  const loadBlob = options?.getBlob ?? getR2Blob;
  let groupId: string | null = null;
  let assetFound = false;

  try {
    const [asset] = await d
      .select({
        id: assets.id,
        groupId: assets.groupId,
        title: assets.title,
        fileType: assets.fileType,
        r2Key: assets.r2Key,
      })
      .from(assets)
      .where(and(eq(assets.id, assetId), isNull(assets.deletedAt)))
      .limit(1);

    if (!asset) {
      await d.delete(assetChunks).where(eq(assetChunks.assetId, assetId));
      return { indexed: 0, skipped: false };
    }

    assetFound = true;
    groupId = asset.groupId;

    await updateAssetIndexStatus(d, assetId, {
      indexStatus: "indexing",
      indexError: null,
    });

    if (!asset.r2Key) {
      throw new Error("Asset has no storage key");
    }

    const blob = await loadBlob(asset.r2Key);
    if (!blob) {
      throw new Error("Asset file could not be loaded from storage");
    }

    const contentHash = computeContentHash(blob.buffer);

    if (!options?.force) {
      const [existing] = await d
        .select({ contentHash: assetChunks.contentHash })
        .from(assetChunks)
        .where(eq(assetChunks.assetId, assetId))
        .limit(1);

      if (existing && existing.contentHash === contentHash) {
        await updateAssetIndexStatus(d, assetId, {
          indexStatus: "indexed",
          indexError: null,
        });
        logIndexEvent("info", {
          event: "asset_index_completed",
          assetId,
          groupId,
          status: "indexed",
          indexedCount: 0,
          skipped: true,
        });
        return { indexed: 0, skipped: true };
      }
    }

    const { chunks } = await buildChunksForAssetBuffer({
      assetId: asset.id,
      groupId: asset.groupId,
      title: asset.title,
      fileType: asset.fileType,
      buffer: blob.buffer,
      database: d,
    });

    let embeddings: Array<number[] | null> | null = null;
    if (chunks.length > 0) {
      const embedFn: EmbedChunksFn =
        options?.embedChunks ??
        ((texts) => embedTexts(texts, { taskType: "RETRIEVAL_DOCUMENT" }));
      try {
        embeddings = await embedFn(chunks.map(formatChunkEmbeddingText));
      } catch {
        embeddings = null;
      }
    }

    const rows = chunks.map((chunk, idx) => {
      const vec = embeddings?.[idx];
      const embedding =
        Array.isArray(vec) &&
        vec.length === EMBEDDING_DIMENSIONS &&
        vec.every((v) => typeof v === "number" && Number.isFinite(v))
          ? vec
          : null;
      return {
        assetId: chunk.assetId,
        groupId: chunk.groupId,
        title: chunk.title,
        section: chunk.section,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        tokenEstimate: chunk.tokenEstimate,
        contentHash,
        embedding,
      };
    });

    const replaceInDb = async (tx: DatabaseInstance) => {
      await tx.delete(assetChunks).where(eq(assetChunks.assetId, assetId));
      for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
        await tx.insert(assetChunks).values(rows.slice(i, i + INSERT_BATCH_SIZE));
      }
      await updateAssetIndexStatus(tx, assetId, {
        indexStatus: "indexed",
        indexError: null,
        indexedAt: new Date(),
      });
    };

    if (typeof (d as { transaction?: unknown }).transaction === "function") {
      await d.transaction(async (tx) => {
        await replaceInDb(tx as unknown as DatabaseInstance);
      });
    } else {
      await replaceInDb(d);
    }

    logIndexEvent("info", {
      event: "asset_index_completed",
      assetId,
      groupId,
      status: "indexed",
      indexedCount: rows.length,
    });

    return { indexed: rows.length, skipped: false };
  } catch (error) {
    const plainError = toPlainIndexError(error);
    if (assetFound) {
      try {
        await updateAssetIndexStatus(d, assetId, {
          indexStatus: "failed",
          indexError: plainError,
        });
      } catch {
        // Preserve original failure if status update also fails.
      }
    }
    logIndexEvent("error", {
      event: "asset_index_failed",
      assetId,
      groupId,
      status: "failed",
      error: plainError,
    });
    throw error;
  }
}

/** Indexes an asset safely, logging without throwing if indexing fails. */
export async function indexAssetSafe(assetId: string): Promise<void> {
  try {
    await indexAssetChunks(assetId);
  } catch {
    // Error details are logged structurally by indexAssetChunks.
  }
}

/**
 * Schedules asset indexing after the HTTP response using Next.js `after()`,
 * falling back to fire-and-forget execution outside a request scope.
 */
export function scheduleAssetIndexing(assetId: string): void {
  const run = () => {
    void indexAssetSafe(assetId).catch(() => {
      // indexAssetSafe catches all errors; guard against unexpected rejections.
    });
  };

  try {
    after(run);
  } catch {
    run();
  }
}

/** Deletes all chunks for an asset safely without throwing on failure. */
export async function deleteAssetChunksSafe(assetId: string): Promise<void> {
  try {
    await db.delete(assetChunks).where(eq(assetChunks.assetId, assetId));
  } catch (error) {
    console.error(`Failed to delete chunks for asset ${assetId}:`, error);
  }
}

/**
 * Backfills `asset_chunks.embedding` for existing chunks where `embedding IS NULL`.
 * Processes rows in batches safely and stops gracefully if embeddings fail or are disabled.
 */
export async function backfillMissingChunkEmbeddings(
  options?: BackfillChunkEmbeddingsOptions
): Promise<BackfillEmbeddingsResult> {
  if (!options?.embedChunks && !isEmbeddingsEnabled()) {
    return {
      scanned: 0,
      updated: 0,
      failed: 0,
      batches: 0,
      stoppedReason: "disabled",
    };
  }

  const d = options?.database ?? db;
  const embedChunks: EmbedChunksFn =
    options?.embedChunks ??
    ((texts) => embedTexts(texts, { taskType: "RETRIEVAL_DOCUMENT" }));

  return runEmbeddingBackfillLoop({
    batchSize: options?.batchSize ?? EMBEDDING_BATCH_SIZE,
    maxBatches: options?.maxBatches,
    embedChunks,
    fetchBatch: async (lastId, limit) => {
      const whereClause = lastId
        ? and(isNull(assetChunks.embedding), gt(assetChunks.id, lastId))
        : isNull(assetChunks.embedding);
      return d
        .select({
          id: assetChunks.id,
          title: assetChunks.title,
          section: assetChunks.section,
          content: assetChunks.content,
        })
        .from(assetChunks)
        .where(whereClause)
        .orderBy(asc(assetChunks.id))
        .limit(limit);
    },
    saveBatch: async (updates) => {
      const now = new Date();
      const queries = updates.map(({ id, embedding }) =>
        d
          .update(assetChunks)
          .set({ embedding, updatedAt: now })
          .where(eq(assetChunks.id, id))
      );
      const batchFn = (
        d as { batch?: (queries: unknown[]) => Promise<unknown> }
      ).batch;
      if (typeof batchFn === "function" && queries.length > 0) {
        await batchFn.call(d, queries);
      } else {
        for (const query of queries) {
          await query;
        }
      }
    },
  });
}
