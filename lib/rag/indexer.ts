import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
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
import { assets, assetChunks } from "@/models";
import { chunkMarkdownDocument, chunkPages } from "./chunker";
import type { ChunkSourceMeta, DocumentChunkInput } from "./types";

export const INSERT_BATCH_SIZE = 100;

export interface BuildChunksParams {
  assetId: string;
  groupId: string;
  title: string;
  fileType: string;
  buffer: Buffer;
  database?: DatabaseInstance;
  maxOcrPages?: number;
}

export interface IndexAssetOptions {
  force?: boolean;
  database?: DatabaseInstance;
  getBlob?: typeof getR2Blob;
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
 * Skips work when an existing chunk row already has a matching `contentHash`
 * unless `options.force` is true.
 */
export async function indexAssetChunks(
  assetId: string,
  options?: IndexAssetOptions
): Promise<{ indexed: number; skipped: boolean }> {
  const d = options?.database ?? db;
  const loadBlob = options?.getBlob ?? getR2Blob;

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

  if (!asset.r2Key) {
    return { indexed: 0, skipped: false };
  }

  const blob = await loadBlob(asset.r2Key);
  if (!blob) {
    return { indexed: 0, skipped: false };
  }

  const contentHash = computeContentHash(blob.buffer);

  if (!options?.force) {
    const [existing] = await d
      .select({ contentHash: assetChunks.contentHash })
      .from(assetChunks)
      .where(eq(assetChunks.assetId, assetId))
      .limit(1);

    if (existing && existing.contentHash === contentHash) {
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

  await d.delete(assetChunks).where(eq(assetChunks.assetId, assetId));

  if (chunks.length === 0) {
    return { indexed: 0, skipped: false };
  }

  const rows = chunks.map((chunk) => ({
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
  }));

  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    await d.insert(assetChunks).values(rows.slice(i, i + INSERT_BATCH_SIZE));
  }

  return { indexed: rows.length, skipped: false };
}

/** Indexes an asset safely, logging without throwing if indexing fails. */
export async function indexAssetSafe(assetId: string): Promise<void> {
  try {
    await indexAssetChunks(assetId);
  } catch (error) {
    console.error(`Failed to index chunks for asset ${assetId}:`, error);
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
