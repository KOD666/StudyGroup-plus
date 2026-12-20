export interface Bm25ChunkInput {
  id: string;
  content: string;
  section?: string;
  title?: string;
}

export interface Bm25ScoredResult<T extends Bm25ChunkInput> {
  chunk: T;
  score: number;
}

export interface Bm25Options {
  topK?: number;
  k1?: number;
  b?: number;
}

const STOPWORDS = new Set([
  "the",
  "is",
  "are",
  "was",
  "were",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "by",
  "as",
  "at",
  "from",
  "that",
  "this",
  "it",
  "be",
]);

const DEFAULT_TOP_K = 5;
const DEFAULT_K1 = 1.5;
const DEFAULT_B = 0.75;

/**
 * Domain-neutral BM25 tokenizer: lowercases, normalizes punctuation while
 * preserving internal `/`, `-`, `+`, `_` tokens, strips outer symbols, and
 * removes common English stopwords.
 */
export function tokenizeForBm25(text: string): string[] {
  if (!text) return [];
  const normalized = text.toLowerCase().replace(/[^a-z0-9/+\-_]+/g, " ");
  const tokens: string[] = [];

  for (const raw of normalized.split(/\s+/)) {
    const cleaned = raw.replace(/^[/+\-_]+|[/+\-_]+$/g, "");
    if (cleaned && !STOPWORDS.has(cleaned)) {
      tokens.push(cleaned);
    }
  }
  return tokens;
}

function buildDocTermFreqs(chunk: Bm25ChunkInput): {
  tf: Map<string, number>;
  length: number;
} {
  const combined = [chunk.title, chunk.section, chunk.content]
    .filter((part): part is string => Boolean(part))
    .join(" ");
  const tokens = tokenizeForBm25(combined);
  const tf = new Map<string, number>();

  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }
  return { tf, length: tokens.length };
}

/**
 * Ranks chunks using Okapi BM25, returning topK chunks with score > 0
 * ordered descending by score (tie-broken by original chunk order).
 */
export function rankChunksWithBm25<T extends Bm25ChunkInput>(
  query: string,
  chunks: T[],
  options?: Bm25Options
): Array<Bm25ScoredResult<T>> {
  const topK = options?.topK ?? DEFAULT_TOP_K;
  if (chunks.length === 0 || topK <= 0) return [];

  const queryTerms = Array.from(new Set(tokenizeForBm25(query)));
  if (queryTerms.length === 0) return [];

  const k1 = options?.k1 ?? DEFAULT_K1;
  const b = options?.b ?? DEFAULT_B;

  const docs = chunks.map((chunk) => buildDocTermFreqs(chunk));
  const totalDocs = docs.length;
  const avgDocLength =
    docs.reduce((sum, doc) => sum + doc.length, 0) / totalDocs;

  const docFreq = new Map<string, number>();
  for (const term of queryTerms) {
    let df = 0;
    for (const doc of docs) {
      if (doc.tf.has(term)) df++;
    }
    docFreq.set(term, df);
  }

  const scored: Array<{ result: Bm25ScoredResult<T>; index: number }> = [];

  for (let i = 0; i < totalDocs; i++) {
    const doc = docs[i]!;
    if (doc.length === 0) continue;

    let score = 0;
    const normFactor =
      avgDocLength > 0 ? 1 - b + b * (doc.length / avgDocLength) : 1;

    for (const term of queryTerms) {
      const tf = doc.tf.get(term) ?? 0;
      if (tf === 0) continue;

      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      const tfNorm = (tf * (k1 + 1)) / (tf + k1 * normFactor);
      score += idf * tfNorm;
    }

    if (score > 0) {
      scored.push({ result: { chunk: chunks[i]!, score }, index: i });
    }
  }

  scored.sort((a, bItem) => {
    if (bItem.result.score !== a.result.score) {
      return bItem.result.score - a.result.score;
    }
    return a.index - bItem.index;
  });

  return scored.slice(0, topK).map((entry) => entry.result);
}
