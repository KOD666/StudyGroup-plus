import type { PaperGold } from "./types";

const DEFAULT_SEED = 42;

/**
 * Deterministic mulberry32 PRNG returning values in [0, 1).
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns a new deterministically shuffled copy of `items` using Fisher-Yates.
 */
function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  const nextRand = createSeededRng(seed);

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const atI = result[i];
    const atJ = result[j];
    if (atI !== undefined && atJ !== undefined) {
      result[i] = atJ;
      result[j] = atI;
    }
  }

  return result;
}

/**
 * Deterministically picks `topN` unique topics from `trainPapers` using a seeded PRNG.
 */
export function randomTopicsBaseline(
  trainPapers: PaperGold[],
  topN: number,
  seed: number = DEFAULT_SEED
): string[] {
  if (topN <= 0 || trainPapers.length === 0) {
    return [];
  }

  const topicSet = new Set<string>();
  for (const paper of trainPapers) {
    for (const q of paper.questions) {
      topicSet.add(q.topic);
    }
  }

  if (topicSet.size === 0) {
    return [];
  }

  // Sort before shuffling so output is independent of input paper/question ordering for a fixed seed.
  const sortedTopics = [...topicSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return shuffleWithSeed(sortedTopics, seed).slice(0, topN);
}

/**
 * Ranks topics by distinct paper count descending, then total question count descending,
 * then alphabetically ascending, returning up to `topN` topics.
 */
export function frequencyCountBaseline(
  trainPapers: PaperGold[],
  topN: number
): string[] {
  if (topN <= 0 || trainPapers.length === 0) {
    return [];
  }

  const stats = new Map<string, { papers: Set<string>; questionCount: number }>();

  for (const paper of trainPapers) {
    for (const q of paper.questions) {
      let entry = stats.get(q.topic);
      if (!entry) {
        entry = { papers: new Set<string>(), questionCount: 0 };
        stats.set(q.topic, entry);
      }
      entry.papers.add(paper.paperId);
      entry.questionCount += 1;
    }
  }

  return [...stats.entries()]
    .sort(([topicA, statA], [topicB, statB]) => {
      const paperDiff = statB.papers.size - statA.papers.size;
      if (paperDiff !== 0) return paperDiff;

      const questionDiff = statB.questionCount - statA.questionCount;
      if (questionDiff !== 0) return questionDiff;

      return topicA < topicB ? -1 : topicA > topicB ? 1 : 0;
    })
    .slice(0, topN)
    .map(([topic]) => topic);
}

/**
 * Computes observed marks on `testPaper` covered by `selectedTopics`.
 */
export function scoreTopicCoverage(
  testPaper: PaperGold,
  selectedTopics: string[]
): { coveredMarks: number; totalMarks: number; coverageRatio: number } {
  const selectedSet = new Set(selectedTopics);
  let coveredMarks = 0;
  let totalMarks = 0;

  for (const q of testPaper.questions) {
    totalMarks += q.marks;
    if (selectedSet.has(q.topic)) {
      coveredMarks += q.marks;
    }
  }

  const coverageRatio = totalMarks > 0 ? coveredMarks / totalMarks : 0;
  return { coveredMarks, totalMarks, coverageRatio };
}

/**
 * Deterministically shuffles `candidateKeys` for retrieval baseline comparison.
 */
export function randomRetrievalBaseline(
  candidateKeys: string[],
  seed: number = DEFAULT_SEED
): string[] {
  return shuffleWithSeed(candidateKeys, seed);
}
