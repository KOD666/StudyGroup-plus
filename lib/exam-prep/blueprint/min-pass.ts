import { MIN_PASS_DISCLAIMER } from "./constants";
import type { MinimumPassPlan, RankedTopicSummary } from "./types";

/**
 * Selects ranked topics in order until their accumulated observed per-paper
 * marks reach or exceed passMark. Returns an empty plan if passMark <= 0.
 */
export function computeMinimumPassTopics(
  rankedTopics: RankedTopicSummary[],
  passMark: number
): MinimumPassPlan {
  if (!Number.isFinite(passMark) || passMark <= 0) {
    return {
      passMark,
      accumulatedObservedMarks: 0,
      reachedPassMark: false,
      topics: [],
      disclaimer: MIN_PASS_DISCLAIMER,
    };
  }

  const selected: RankedTopicSummary[] = [];
  let accumulated = 0;

  for (const topic of rankedTopics) {
    if (accumulated >= passMark) break;
    selected.push(topic);
    accumulated = Number((accumulated + topic.averageMarks).toFixed(2));
  }

  return {
    passMark,
    accumulatedObservedMarks: accumulated,
    reachedPassMark: accumulated >= passMark,
    topics: selected,
    disclaimer: MIN_PASS_DISCLAIMER,
  };
}
