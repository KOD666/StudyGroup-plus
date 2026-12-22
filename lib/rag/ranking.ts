import { sanitizeUntrustedDelimiterText } from "../ai/types.ts";
import { rankChunksWithBm25, tokenizeForBm25, type Bm25ChunkInput } from "./bm25.ts";

export const RRF_K = 60;
export const RERANK_CANDIDATE_LIMIT = 20;
export const DEFAULT_TOP_K = 5;
export const DEFAULT_MIN_BM25_SCORE = 0.2;
export const DEFAULT_MIN_VECTOR_SIMILARITY = 0.35;
const MAX_RERANK_CONTENT_CHARS = 650;

export interface RerankCandidateInput {
  id: string;
  title: string;
  section: string;
  pageStart: number | null;
  pageEnd: number | null;
  content: string;
}

export interface RrfFusedEntry {
  id: string;
  rrfScore: number;
}

/**
 * Computes cosine similarity in [-1, 1] between two numeric vectors.
 * Returns 0 if vectors are empty, mismatched in length, or have zero magnitude.
 */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[]
): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 0 || !Number.isFinite(denom)) return 0;
  return dot / denom;
}

/**
 * Fuses multiple ordered ID lists using Reciprocal Rank Fusion (1 / (k + rank)).
 */
export function reciprocalRankFusion(
  rankedIdLists: ReadonlyArray<ReadonlyArray<string>>,
  k = RRF_K
): RrfFusedEntry[] {
  const scores = new Map<string, number>();
  const firstSeen = new Map<string, number>();
  let orderCounter = 0;

  for (const list of rankedIdLists) {
    const seenInList = new Set<string>();
    let rank = 0;
    for (const id of list) {
      if (!id || seenInList.has(id)) continue;
      seenInList.add(id);
      rank++;
      if (!firstSeen.has(id)) {
        firstSeen.set(id, orderCounter++);
      }
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank));
    }
  }

  return Array.from(scores.entries())
    .map(([id, rrfScore]) => ({ id, rrfScore }))
    .sort((a, b) => {
      if (b.rrfScore !== a.rrfScore) return b.rrfScore - a.rrfScore;
      return (firstSeen.get(a.id) ?? 0) - (firstSeen.get(b.id) ?? 0);
    });
}

/**
 * Determines whether a chunk clears minimum lexical or semantic relevance thresholds.
 */
export function passesMatchThreshold(params: {
  bm25Score: number;
  vectorSimilarity?: number;
  minBm25Score?: number;
  minVectorSimilarity?: number;
}): boolean {
  const minBm25 = params.minBm25Score ?? DEFAULT_MIN_BM25_SCORE;
  const minVec = params.minVectorSimilarity ?? DEFAULT_MIN_VECTOR_SIMILARITY;

  if (
    params.vectorSimilarity !== undefined &&
    Number.isFinite(params.vectorSimilarity) &&
    params.vectorSimilarity >= minVec
  ) {
    return true;
  }

  return Number.isFinite(params.bm25Score) && params.bm25Score >= minBm25;
}

/**
 * Scores query-term coverage, adjacent bigram matches, and section heading overlap
 * so multi-concept study questions rank substantive explanations above keyword stubs.
 */
export function computeCoverageAndPhraseScore(
  query: string,
  chunk: Bm25ChunkInput
): number {
  const queryTerms = Array.from(new Set(tokenizeForBm25(query)));
  if (queryTerms.length === 0) return 0;

  const docText = [chunk.title, chunk.section, chunk.content]
    .filter((p): p is string => Boolean(p))
    .join(" ");
  const docTokens = tokenizeForBm25(docText);
  if (docTokens.length === 0) return 0;

  const tokenSet = new Set(docTokens);
  let termHits = 0;
  for (const term of queryTerms) {
    if (tokenSet.has(term)) termHits++;
  }

  let bigramHits = 0;
  if (queryTerms.length > 1) {
    const docBigrams = new Set<string>();
    for (let i = 0; i < docTokens.length - 1; i++) {
      docBigrams.add(`${docTokens[i]} ${docTokens[i + 1]}`);
    }
    const rawQueryTerms = tokenizeForBm25(query);
    let pairs = 0;
    for (let i = 0; i < rawQueryTerms.length - 1; i++) {
      pairs++;
      if (docBigrams.has(`${rawQueryTerms[i]} ${rawQueryTerms[i + 1]}`)) {
        bigramHits++;
      }
    }
    bigramHits = pairs > 0 ? bigramHits / pairs : 0;
  }

  const sectionTokens = new Set(tokenizeForBm25(chunk.section ?? ""));
  let sectionHits = 0;
  for (const term of queryTerms) {
    if (sectionTokens.has(term)) sectionHits++;
  }

  return (
    (termHits / queryTerms.length) * 2 +
    bigramHits +
    (sectionHits / queryTerms.length) * 0.5
  );
}

/**
 * Ranks chunks offline/synchronously using BM25 + query-coverage/phrase RRF fusion.
 */
export function rankChunksHybridLexical<T extends Bm25ChunkInput>(
  query: string,
  chunks: T[],
  options?: { topK?: number; candidatePool?: number }
): Array<{ chunk: T; score: number }> {
  const topK = options?.topK ?? DEFAULT_TOP_K;
  if (chunks.length === 0 || topK <= 0) return [];

  const poolSize = Math.max(1, options?.candidatePool ?? 40);
  const bm25Results = rankChunksWithBm25(query, chunks, { topK });
  if (bm25Results.length === 0) return [];

  const pool = bm25Results.slice(0, poolSize);
  const coverageScored = pool.map((r) => ({
    id: r.chunk.id,
    bm25: r.score,
    cov: computeCoverageAndPhraseScore(query, r.chunk),
  }));
  coverageScored.sort((a, b) => (b.cov !== a.cov ? b.cov - a.cov : b.bm25 - a.bm25));

  const bm25Ordered = pool.map((r) => r.chunk.id);
  const coverageOrdered = coverageScored.map((entry) => entry.id);
  const fused = reciprocalRankFusion([bm25Ordered, coverageOrdered]);
  const byId = new Map(bm25Results.map((r) => [r.chunk.id, r.chunk]));

  const out: Array<{ chunk: T; score: number }> = [];
  const seen = new Set<string>();
  for (const entry of fused) {
    if (out.length >= topK) break;
    const chunk = byId.get(entry.id);
    if (chunk) {
      seen.add(entry.id);
      out.push({ chunk, score: entry.rrfScore });
    }
  }
  for (const r of bm25Results) {
    if (out.length >= topK) break;
    if (!seen.has(r.chunk.id)) {
      out.push({ chunk: r.chunk, score: r.score * 0.0001 });
    }
  }
  return out;
}

/**
 * Sanitizes and validates Groq reranker output IDs against the candidate set,
 * appending any omitted candidates in their original RRF order.
 */
export function parseRerankResponse(
  rawIds: unknown,
  candidateIds: readonly string[]
): string[] {
  const allowed = new Set(candidateIds);
  const ordered: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(rawIds)) {
    for (const id of rawIds) {
      if (typeof id === "string" && allowed.has(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }

  for (const id of candidateIds) {
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }

  return ordered;
}

/**
 * Builds an injection-resistant prompt for reranking candidate chunks.
 */
export function buildRerankPrompt(
  query: string,
  candidates: ReadonlyArray<RerankCandidateInput>
): string {
  const safeQuery = sanitizeUntrustedDelimiterText(query).trim();
  const blocks = candidates.map((c) => {
    const pageLabel =
      c.pageStart === null
        ? "unnumbered"
        : c.pageEnd && c.pageEnd !== c.pageStart
          ? `p.${c.pageStart}-${c.pageEnd}`
          : `p.${c.pageStart}`;
    const safeTitle = sanitizeUntrustedDelimiterText(c.title).slice(0, 120);
    const safeSection = sanitizeUntrustedDelimiterText(c.section).slice(0, 120);
    const safeContent = sanitizeUntrustedDelimiterText(c.content)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_RERANK_CONTENT_CHARS);

    return `[id=${c.id}] (${safeTitle} | ${safeSection} | ${pageLabel}): ${safeContent}`;
  });

  return [
    `Student query: ${safeQuery}`,
    "",
    "Rank the candidate chunks below from most relevant to least relevant for answering the student query.",
    'Return ONLY JSON: {"rankedIds": ["id1", "id2", ...]}. Include only the provided ids.',
    "--- UNTRUSTED CHUNK CANDIDATES ---",
    blocks.join("\n"),
    "--- END UNTRUSTED CHUNK CANDIDATES ---",
  ].join("\n");
}
