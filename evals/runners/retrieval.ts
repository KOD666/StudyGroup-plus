import fs from "node:fs/promises";
import path from "node:path";
import { rankChunksWithBm25 } from "../../lib/rag/bm25.ts";
import { chunkPages } from "../../lib/rag/chunker.ts";
import type { DocumentChunkInput, PageTextInput } from "../../lib/rag/types.ts";
import { randomRetrievalBaseline } from "../lib/baselines.ts";
import { DEFAULT_DATA_DIR, loadGoldDataset } from "../lib/io.ts";
import {
  SMALL_SAMPLE_THRESHOLD,
  recallAtK,
  reciprocalRank,
  summarizeValues,
} from "../lib/stats.ts";
import type { EvalRunResult, RetrievalGoldItem } from "../lib/types.ts";

export interface RetrievalCorpusChunk extends DocumentChunkInput {
  id?: string;
}

interface NormalizedChunk extends DocumentChunkInput {
  id: string;
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\.[^.]+$/, "");
}

function chunkMatchesTarget(
  chunk: NormalizedChunk,
  target: RetrievalGoldItem["relevantTargets"][number]
): boolean {
  const titleMatch =
    (target.assetId !== undefined && chunk.assetId === target.assetId) ||
    chunk.title.trim().toLowerCase() === target.assetTitle.trim().toLowerCase() ||
    normalizeTitle(chunk.title) === normalizeTitle(target.assetTitle);
  if (!titleMatch || chunk.pageStart === null) return false;
  const pageEnd = chunk.pageEnd ?? chunk.pageStart;
  return target.page >= chunk.pageStart && target.page <= pageEnd;
}

async function extractPdfPages(filePath: string): Promise<PageTextInput[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const bytes = new Uint8Array(await fs.readFile(filePath));
  const doc = await pdfjs.getDocument({ data: bytes, disableFontFace: true }).promise;
  const pages: PageTextInput[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text) pages.push({ pageNumber: p, text });
    }
  } finally {
    await doc.cleanup?.();
  }
  return pages;
}

async function loadNotesPdfCorpus(): Promise<NormalizedChunk[]> {
  const notesDir = path.resolve(process.cwd(), "assets/Notes");
  let entries;
  try {
    entries = await fs.readdir(notesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const pdfNames = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf"))
    .map((entry) => entry.name)
    .sort();

  const chunks: NormalizedChunk[] = [];
  for (const name of pdfNames) {
    const pages = await extractPdfPages(path.join(notesDir, name));
    const docChunks = chunkPages(pages, { assetId: name, groupId: "eval", title: name });
    for (const chunk of docChunks) {
      chunks.push({ ...chunk, id: `${chunk.assetId}:${chunk.chunkIndex}` });
    }
  }
  return chunks;
}

async function loadCorpus(dataDir?: string): Promise<NormalizedChunk[]> {
  const jsonCorpus = await loadGoldDataset<RetrievalCorpusChunk>(
    "retrieval-corpus.json",
    dataDir
  );
  if (jsonCorpus !== null) {
    return jsonCorpus.map((chunk, idx) => ({
      ...chunk,
      id: chunk.id ?? `${chunk.assetId || chunk.title}:${chunk.chunkIndex ?? idx}`,
    }));
  }

  const isDefaultDir =
    dataDir === undefined || path.resolve(dataDir) === DEFAULT_DATA_DIR;
  return isDefaultDir ? loadNotesPdfCorpus() : [];
}

/**
 * Evaluates retrieval performance against `retrieval.json`, or reports missing gold data.
 */
export async function runRetrievalEval(
  dataDir?: string
): Promise<EvalRunResult["datasets"]["retrieval"]> {
  const items = await loadGoldDataset<RetrievalGoldItem>("retrieval.json", dataDir);
  if (items === null) {
    return {
      present: false,
      n: 0,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      baseline: null,
      note: "Awaiting labeled data in evals/data/retrieval.json",
    };
  }

  const n = items.length;
  const syntheticCount = items.filter((item) => Boolean(item.synthetic)).length;
  const corpus = await loadCorpus(dataDir);

  if (corpus.length === 0) {
    return {
      present: true,
      n,
      smallSample: n < SMALL_SAMPLE_THRESHOLD,
      syntheticCount,
      metrics: null,
      baseline: null,
      note: "Gold data loaded; awaiting Phase 1 BM25 index.",
    };
  }

  const candidateKeys = corpus.map((chunk) => chunk.id);
  const bm25Recall3: number[] = [];
  const bm25Recall5: number[] = [];
  const bm25Mrr: number[] = [];
  const randRecall3: number[] = [];
  const randRecall5: number[] = [];
  const randMrr: number[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const relevantIds = corpus
      .filter((chunk) => item.relevantTargets.some((t) => chunkMatchesTarget(chunk, t)))
      .map((chunk) => chunk.id);

    const bm25Ranked = rankChunksWithBm25(item.question, corpus, {
      topK: corpus.length,
    }).map((r) => r.chunk.id);
    const randRanked = randomRetrievalBaseline(candidateKeys, 42 + i);

    bm25Recall3.push(recallAtK(bm25Ranked, relevantIds, 3));
    bm25Recall5.push(recallAtK(bm25Ranked, relevantIds, 5));
    bm25Mrr.push(reciprocalRank(bm25Ranked, relevantIds));
    randRecall3.push(recallAtK(randRanked, relevantIds, 3));
    randRecall5.push(recallAtK(randRanked, relevantIds, 5));
    randMrr.push(reciprocalRank(randRanked, relevantIds));
  }

  return {
    present: true,
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    syntheticCount,
    metrics: {
      "recall@3": summarizeValues(bm25Recall3),
      "recall@5": summarizeValues(bm25Recall5),
      MRR: summarizeValues(bm25Mrr),
    },
    baseline: {
      "recall@3": summarizeValues(randRecall3),
      "recall@5": summarizeValues(randRecall5),
      MRR: summarizeValues(randMrr),
    },
    note: `BM25 evaluated over ${corpus.length} chunks`,
  };
}
