import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD, summarizeValues } from "../lib/stats.ts";
import type { AcronymSpotCheckItem, EvalRunResult } from "../lib/types.ts";

/**
 * Summarizes correctness and traceability across spot-checked acronym pairs in `acronyms.json`.
 */
export async function runAcronymEval(
  dataDir?: string,
): Promise<EvalRunResult["datasets"]["acronyms"]> {
  const items = await loadGoldDataset<AcronymSpotCheckItem>("acronyms.json", dataDir);
  if (items === null) {
    return {
      present: false,
      n: 0,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      note: "Awaiting spot-checked acronym pairs in evals/data/acronyms.json",
    };
  }

  const n = items.length;
  const syntheticCount = items.filter((item) => Boolean(item.synthetic)).length;

  const correctValues = items.map((item) => (item.correct ? 1 : 0));
  const traceableValues = items.map((item) => (item.traceable ? 1 : 0));

  const correctNumerator = correctValues.reduce<number>((acc, v) => acc + v, 0);
  const traceableNumerator = traceableValues.reduce<number>((acc, v) => acc + v, 0);

  return {
    present: true,
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    syntheticCount,
    metrics: {
      correct: summarizeValues(correctValues, {
        rawNumerator: correctNumerator,
        rawDenominator: n,
      }),
      traceable: summarizeValues(traceableValues, {
        rawNumerator: traceableNumerator,
        rawDenominator: n,
      }),
    },
  };
}
