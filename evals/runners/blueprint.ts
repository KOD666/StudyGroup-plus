import { BLUEPRINT_RANKING_CONFIG } from "../../lib/exam-prep/blueprint/constants.ts";
import { frequencyCountBaseline, randomTopicsBaseline, scoreTopicCoverage } from "../lib/baselines.ts";
import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD, summarizeValues } from "../lib/stats.ts";
import type { EvalRunResult, PaperGold } from "../lib/types.ts";

const BLUEPRINT_TOP_N = 5;

function pickCleanestCasing(counts: Map<string, number>): string {
  let best = "General Topic";
  let bestCount = -1;
  let bestUpper = -1;
  for (const [label, count] of counts.entries()) {
    const upper = (label.match(/[A-Z]/g) ?? []).length;
    if (count > bestCount || (count === bestCount && upper > bestUpper)) {
      best = label;
      bestCount = count;
      bestUpper = upper;
    }
  }
  return best;
}

/** Ranks topics across training papers using `BLUEPRINT_RANKING_CONFIG` recency weights. */
function rankTopicsForEval(trainPapers: PaperGold[], topN: number): string[] {
  if (topN <= 0 || trainPapers.length === 0) return [];
  const newestYear = Math.max(...trainPapers.map((p) => p.year));
  const groups = new Map<
    string,
    { casings: Map<string, number>; papers: Set<string>; totalMarks: number; recencySum: number }
  >();

  for (const paper of trainPapers) {
    const weight = Math.max(
      BLUEPRINT_RANKING_CONFIG.minRecencyWeight,
      Math.pow(BLUEPRINT_RANKING_CONFIG.recencyDecayPerYear, Math.max(0, newestYear - paper.year)),
    );
    for (const q of paper.questions) {
      const label = q.topic.trim().replace(/\s+/g, " ") || "General Topic";
      const key = label.toLowerCase();
      const entry = groups.get(key) ?? {
        casings: new Map(),
        papers: new Set(),
        totalMarks: 0,
        recencySum: 0,
      };
      entry.casings.set(label, (entry.casings.get(label) ?? 0) + 1);
      entry.papers.add(paper.paperId);
      entry.totalMarks += q.marks;
      entry.recencySum += q.marks * weight;
      groups.set(key, entry);
    }
  }

  return [...groups.values()]
    .map((g) => ({
      topic: pickCleanestCasing(g.casings),
      papersAskedIn: g.papers.size,
      totalMarks: g.totalMarks,
      weightedScore: Number(
        (g.recencySum + BLUEPRINT_RANKING_CONFIG.distinctPaperWeight * g.papers.size).toFixed(3),
      ),
    }))
    .sort(
      (a, b) =>
        b.weightedScore - a.weightedScore ||
        b.totalMarks - a.totalMarks ||
        b.papersAskedIn - a.papersAskedIn ||
        a.topic.localeCompare(b.topic),
    )
    .slice(0, topN)
    .map((item) => item.topic);
}

/** Runs per-subject leave-one-paper-out Pass Blueprint backtest and baselines on `papers.json`. */
export async function runBlueprintEval(
  dataDir?: string,
): Promise<EvalRunResult["datasets"]["blueprint"]> {
  const papers = await loadGoldDataset<PaperGold>("papers.json", dataDir);
  if (papers === null) {
    return {
      present: false, n: 0, smallSample: true, syntheticCount: 0,
      metrics: null, baselines: null, note: "Awaiting PYQ papers in evals/data/papers.json",
    };
  }

  const syntheticCount = papers.filter((paper) => Boolean(paper.synthetic)).length;
  const bySubject = new Map<string, PaperGold[]>();
  for (const paper of papers) {
    const key = paper.subject.trim() || "default";
    const list = bySubject.get(key) ?? [];
    list.push(paper);
    bySubject.set(key, list);
  }

  const blueprintRatios: number[] = [];
  const blueprintMarks: number[] = [];
  const randomRatios: number[] = [];
  const freqRatios: number[] = [];
  let subjectCount = 0;

  for (const subjectPapers of bySubject.values()) {
    if (subjectPapers.length < 2) continue;
    subjectCount++;
    for (let i = 0; i < subjectPapers.length; i++) {
      const heldOut = subjectPapers[i];
      if (!heldOut) continue;
      const train = subjectPapers.filter((_, idx) => idx !== i);
      const bp = scoreTopicCoverage(heldOut, rankTopicsForEval(train, BLUEPRINT_TOP_N));
      blueprintRatios.push(bp.coverageRatio);
      blueprintMarks.push(bp.coveredMarks);
      randomRatios.push(scoreTopicCoverage(heldOut, randomTopicsBaseline(train, BLUEPRINT_TOP_N)).coverageRatio);
      freqRatios.push(scoreTopicCoverage(heldOut, frequencyCountBaseline(train, BLUEPRINT_TOP_N)).coverageRatio);
    }
  }

  const n = blueprintRatios.length;
  if (n === 0) {
    return {
      present: true, n: papers.length, smallSample: papers.length < SMALL_SAMPLE_THRESHOLD,
      syntheticCount, metrics: null, baselines: null,
      note: "Need >= 2 papers in the same subject for leave-one-paper-out backtest.",
    };
  }

  return {
    present: true,
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    syntheticCount,
    metrics: { coverageRatio: summarizeValues(blueprintRatios), coveredMarks: summarizeValues(blueprintMarks) },
    baselines: {
      randomTopics: { coverageRatio: summarizeValues(randomRatios) },
      frequencyCount: { coverageRatio: summarizeValues(freqRatios) },
    },
    note: `Leave-one-paper-out top-${BLUEPRINT_TOP_N} topic coverage across ${subjectCount} subject(s)`,
  };
}
