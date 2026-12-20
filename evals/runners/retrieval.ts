import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD } from "../lib/stats.ts";
import type { EvalRunResult, RetrievalGoldItem } from "../lib/types.ts";

/**
 * Evaluates retrieval performance against `retrieval.json`, or reports missing gold data.
 */
export async function runRetrievalEval(
  dataDir?: string,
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
