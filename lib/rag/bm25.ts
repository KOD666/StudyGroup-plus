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
  // Core English function words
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
  // Question & conversational query words (keep short technical acronyms like os, ai, vm, cc, sql, tls)
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "where",
  "when",
  "why",
  "how",
  "explain",
  "describe",
  "describes",
  "described",
  "describing",
  "define",
  "defines",
  "defined",
  "defining",
  "compare",
  "compares",
  "compared",
  "comparing",
  "contrast",
  "difference",
  "differences",
  "between",
  "does",
  "do",
  "did",
  "can",
  "could",
  "would",
  "should",
  "will",
  "have",
  "has",
  "had",
  "about",
  "into",
  "onto",
  "than",
  "then",
  "such",
  "their",
  "there",
  "these",
  "those",
  "they",
  "them",
  "been",
  "being",
  "used",
  "using",
  "use",
  "give",
  "list",
  "name",
  "state",
  "many",
  "much",
  "some",
  "more",
  "most",
  "each",
  "every",
  "other",
  "only",
  "also",
  "very",
  "just",
  "like",
  "make",
  "made",
]);

const PROTECTED_ACRONYMS = new Set([
  "bios",
  "cors",
  "iaas",
  "saas",
  "paas",
  "ddos",
  "cmos",
  "rtos",
  "https",
]);

const DEFAULT_TOP_K = 5;
const DEFAULT_K1 = 1.5;
const DEFAULT_B = 0.75;

function isConsonant(word: string, index: number): boolean {
  const ch = word[index];
  if (ch === "a" || ch === "e" || ch === "i" || ch === "o" || ch === "u") {
    return false;
  }
  if (ch === "y") {
    return index === 0 ? true : !isConsonant(word, index - 1);
  }
  return true;
}

function measure(stem: string): number {
  let m = 0;
  let inVowel = false;
  for (let i = 0; i < stem.length; i++) {
    if (isConsonant(stem, i)) {
      if (inVowel) {
        m++;
        inVowel = false;
      }
    } else {
      inVowel = true;
    }
  }
  return m;
}

function containsVowel(stem: string): boolean {
  for (let i = 0; i < stem.length; i++) {
    if (!isConsonant(stem, i)) return true;
  }
  return false;
}

function endsDoubleConsonant(stem: string): boolean {
  const len = stem.length;
  if (len < 2) return false;
  return stem[len - 1] === stem[len - 2] && isConsonant(stem, len - 1);
}

function endsCvc(stem: string): boolean {
  const len = stem.length;
  if (len < 3) return false;
  const last = stem[len - 1]!;
  if (last === "w" || last === "x" || last === "y") return false;
  return (
    isConsonant(stem, len - 1) &&
    !isConsonant(stem, len - 2) &&
    isConsonant(stem, len - 3)
  );
}

function replaceSuffixIf(
  word: string,
  rules: ReadonlyArray<readonly [string, string]>,
  predicate: (stem: string) => boolean
): string {
  for (const [suffix, replacement] of rules) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, word.length - suffix.length);
      if (predicate(stem)) {
        return stem + replacement;
      }
      return word;
    }
  }
  return word;
}

const STEP_2_RULES: ReadonlyArray<readonly [string, string]> = [
  ["ational", "ate"],
  ["tional", "tion"],
  ["enci", "ence"],
  ["anci", "ance"],
  ["izer", "ize"],
  ["bli", "ble"],
  ["alli", "al"],
  ["entli", "ent"],
  ["eli", "e"],
  ["ousli", "ous"],
  ["ization", "ize"],
  ["ation", "ate"],
  ["ator", "ate"],
  ["alism", "al"],
  ["iveness", "ive"],
  ["fulness", "ful"],
  ["ousness", "ous"],
  ["aliti", "al"],
  ["iviti", "ive"],
  ["biliti", "ble"],
  ["logi", "log"],
];

const STEP_3_RULES: ReadonlyArray<readonly [string, string]> = [
  ["icate", "ic"],
  ["ative", ""],
  ["alize", "al"],
  ["iciti", "ic"],
  ["ical", "ic"],
  ["ful", ""],
  ["ness", ""],
];

const STEP_4_RULES: ReadonlyArray<readonly [string, string]> = [
  ["al", ""],
  ["ance", ""],
  ["ence", ""],
  ["er", ""],
  ["ic", ""],
  ["able", ""],
  ["ible", ""],
  ["ant", ""],
  ["ement", ""],
  ["ment", ""],
  ["ent", ""],
  ["ou", ""],
  ["ism", ""],
  ["ate", ""],
  ["iti", ""],
  ["ous", ""],
  ["ive", ""],
  ["ize", ""],
];

/**
 * Deterministic lightweight English Porter-style stemmer.
 * Leaves non-ASCII words, compound tokens (`/`, `+`, `-`, `_`, digits),
 * short tokens (<= 3 chars), and protected `-ss`/`-us`/`-is`/acronym terms intact.
 */
export function stemToken(token: string): string {
  if (
    token.length <= 3 ||
    !/^[a-z]+$/.test(token) ||
    PROTECTED_ACRONYMS.has(token)
  ) {
    return token;
  }

  let w = token;

  // Step 1a: Plurals without mangling -ss, -us, -is, -aas, -ias, or no-vowel stems.
  if (w.endsWith("sses")) {
    w = w.slice(0, -2);
  } else if (w.endsWith("ies") && w.length > 4) {
    w = w.slice(0, -2);
  } else if (
    w.endsWith("s") &&
    !w.endsWith("ss") &&
    !w.endsWith("us") &&
    !w.endsWith("is") &&
    !w.endsWith("aas") &&
    !w.endsWith("ias") &&
    /[aeiouy].+s$/.test(w)
  ) {
    w = w.slice(0, -1);
  }

  // Step 1b: Past tense and progressive suffixes.
  if (w.endsWith("eed")) {
    const stem = w.slice(0, -3);
    if (measure(stem) > 0) w = w.slice(0, -1);
  } else {
    let stripped = false;
    let stem = "";
    if (w.endsWith("ed")) {
      stem = w.slice(0, -2);
      if (containsVowel(stem)) {
        w = stem;
        stripped = true;
      }
    } else if (w.endsWith("ing")) {
      stem = w.slice(0, -3);
      if (containsVowel(stem)) {
        w = stem;
        stripped = true;
      }
    }

    if (stripped) {
      if (w.endsWith("at") || w.endsWith("bl") || w.endsWith("iz")) {
        w += "e";
      } else if (
        endsDoubleConsonant(w) &&
        !w.endsWith("l") &&
        !w.endsWith("s") &&
        !w.endsWith("z")
      ) {
        w = w.slice(0, -1);
      } else if (measure(w) === 1 && endsCvc(w)) {
        w += "e";
      }
    }
  }

  // Step 1c: Terminal y -> i when stem contains a vowel.
  if (w.endsWith("y")) {
    const stem = w.slice(0, -1);
    if (containsVowel(stem)) {
      w = stem + "i";
    }
  }

  // Step 2 & 3: Derivational suffixes (m > 0).
  w = replaceSuffixIf(w, STEP_2_RULES, (stem) => measure(stem) > 0);
  w = replaceSuffixIf(w, STEP_3_RULES, (stem) => measure(stem) > 0);

  // Step 4: Remaining suffixes (m > 1).
  if (w.endsWith("ion")) {
    const stem = w.slice(0, -3);
    if (measure(stem) > 1 && (stem.endsWith("s") || stem.endsWith("t"))) {
      w = stem;
    }
  } else {
    w = replaceSuffixIf(w, STEP_4_RULES, (stem) => measure(stem) > 1);
  }

  // Step 5a & 5b: Trailing -e and -ll cleanup.
  if (w.endsWith("e")) {
    const stem = w.slice(0, -1);
    const m = measure(stem);
    if (m > 1 || (m === 1 && !endsCvc(stem))) {
      w = stem;
    }
  }
  if (w.endsWith("ll") && measure(w.slice(0, -1)) > 1) {
    w = w.slice(0, -1);
  }

  return w;
}

/**
 * Domain-neutral BM25 tokenizer: NFKC-normalizes and lowercases Unicode text,
 * preserves Unicode letters/numbers and internal `/`, `-`, `+`, `_` tokens
 * (plus `c++` style `++` suffixes), strips outer symbols, removes English and
 * question stopwords, and applies deterministic English stemming.
 */
export function tokenizeForBm25(text: string): string[] {
  if (!text) return [];
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    // Strip parenthetical plural markers like "actor(s)" or "process(es)" so variants agree.
    .replace(/(?<=[\p{L}\p{N}])\((?:s|es)\)(?![\p{L}\p{N}])/gu, "")
    // Strip English possessive 's / ’s so "actor's" matches "actor".
    .replace(/(?<=[\p{L}\p{N}])['’]s(?![\p{L}\p{N}])/gu, "")
    .replace(/[^\p{L}\p{N}\p{M}/+\-_]+/gu, " ");

  const tokens: string[] = [];

  for (const raw of normalized.split(/\s+/)) {
    if (!raw) continue;
    let cleaned = raw.replace(/^[/+\-_]+/, "").replace(/[/\-_]+$/, "");
    // Preserve trailing "++" on alphanumeric tokens (e.g. "c++") while stripping outer "+".
    while (cleaned.endsWith("+") && !/[\p{L}\p{N}]\+\+$/u.test(cleaned)) {
      cleaned = cleaned.slice(0, -1).replace(/[/\-_]+$/, "");
    }
    if (!cleaned || !/[\p{L}\p{N}]/u.test(cleaned)) continue;
    if (STOPWORDS.has(cleaned)) continue;

    const stemmed = stemToken(cleaned);
    if (STOPWORDS.has(stemmed)) continue;
    tokens.push(stemmed);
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
