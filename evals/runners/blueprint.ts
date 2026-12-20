import {
  frequencyCountBaseline,
  randomTopicsBaseline,
  scoreTopicCoverage,
} from "../lib/baselines.ts";
import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD, summarizeValues } from "../lib/stats.ts";
import type { EvalRunResult, PaperGold } from "../lib/types.ts";

const BLUEPRINT_TOP_N = 5;

/**
 * Runs leave-one-paper-out blueprint baselines on `papers.json` when >= 2 papers exist.
 */
export async function runBlueprintEval(
  dataDir?: string,
): Promise<EvalRunResult["datasets"]["blueprint"]> {
  const papers = await loadGoldDataset<PaperGold>("papers.json", dataDir);
  if (papers === null) {
    return {
      present: false,
      n: 0,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      baselines: null,
      note: "Awaiting PYQ papers in evals/data/papers.json",
    };
  }

  const n = papers.length;
  const syntheticCount = papers.filter((paper) => Boolean(paper.synthetic)).length;

  if (n < 2) {
    return {
      present: true,
      n,
      smallSample: n < SMALL_SAMPLE_THRESHOLD,
      syntheticCount,
      metrics: null,
      baselines: null,
      note: "Baselines not computed (need >= 2 papers); awaiting Phase 2 Pass Blueprint ranker.",
    };
  }

  const randomCoverages: number[] = [];
  const frequencyCoverages: number[] = [];

  for (let i = 0; i < papers.length; i++) {
    const testPaper = papers[i];
    if (!testPaper) continue;
    const trainPapers = papers.filter((_, idx) => idx !== i);

    const randomTopics = randomTopicsBaseline(trainPapers, BLUEPRINT_TOP_N);
    const freqTopics = frequencyCountBaseline(trainPapers, BLUEPRINT_TOP_N);

    randomCoverages.push(scoreTopicCoverage(testPaper, randomTopics).coverageRatio);
    frequencyCoverages.push(scoreTopicCoverage(testPaper, freqTopics).coverageRatio);
  }

  return {
    present: true,
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    syntheticCount,
    metrics: null,
    baselines: {
      randomTopics: {
        coverageRatio: summarizeValues(randomCoverages),
      },
      frequencyCount: {
        coverageRatio: summarizeValues(frequencyCoverages),
      },
    },
    note: "Baselines measured; awaiting Phase 2 Pass Blueprint ranker.",
  };
}
