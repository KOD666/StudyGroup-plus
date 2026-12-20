import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD } from "../lib/stats.ts";
import type { EvalRunResult, GradingGoldItem } from "../lib/types.ts";

/**
 * Loads `grading.json` and summarizes human baseline scores on junk answers.
 */
export async function runGraderEval(
  dataDir?: string,
): Promise<EvalRunResult["datasets"]["grader"]> {
  const items = await loadGoldDataset<GradingGoldItem>("grading.json", dataDir);
  if (items === null) {
    return {
      present: false,
      n: 0,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      junkCheck: null,
      note: "Awaiting labeled grading data in evals/data/grading.json",
    };
  }

  const n = items.length;
  const syntheticCount = items.filter((item) => Boolean(item.synthetic)).length;
  const junk = items.filter((item) => item.isJunk);

  let junkCheck: { n: number; maxScore: number | null; meanScore: number | null };
  if (junk.length === 0) {
    junkCheck = { n: 0, maxScore: null, meanScore: null };
  } else {
    const scores = junk.map((item) => item.humanScore);
    const maxScore = Math.max(...scores);
    const meanScore = scores.reduce((acc, v) => acc + v, 0) / scores.length;
    junkCheck = { n: junk.length, maxScore, meanScore };
  }

  return {
    present: true,
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    syntheticCount,
    metrics: null,
    junkCheck,
    note: "Gold data loaded; awaiting Phase 3 strict grader.",
  };
}
