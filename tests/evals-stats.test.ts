import { describe, it, expect } from "vitest";
import {
  SMALL_SAMPLE_THRESHOLD,
  recallAtK,
  meanRecallAtK,
  reciprocalRank,
  mrr,
  spearmanCorrelation,
  meanAbsoluteError,
  bootstrapInterval,
  summarizeValues,
} from "@/evals/lib/stats";

describe("evals/lib/stats", () => {
  it("exports SMALL_SAMPLE_THRESHOLD = 20", () => {
    expect(SMALL_SAMPLE_THRESHOLD).toBe(20);
  });

  describe("recallAtK & meanRecallAtK", () => {
    it("returns 1 when a relevant id appears within top k unique ranked ids", () => {
      expect(recallAtK(["a", "b", "c"], ["b"], 2)).toBe(1);
      expect(recallAtK(["a", "b", "c"], ["c"], 3)).toBe(1);
      expect(recallAtK(["a", "b"], ["b", "z"], 5)).toBe(1);
    });

    it("deduplicates rankedIds before taking top k", () => {
      expect(recallAtK(["a", "a", "b"], ["b"], 2)).toBe(1);
      expect(recallAtK(["a", "a", "b"], ["b"], 1)).toBe(0);
    });

    it("returns 0 when no relevant id is in top k, relevantIds is empty, or k <= 0", () => {
      expect(recallAtK(["a", "b", "c"], ["d"], 3)).toBe(0);
      expect(recallAtK(["a", "b", "c"], ["c"], 2)).toBe(0);
      expect(recallAtK(["a", "b"], [], 2)).toBe(0);
      expect(recallAtK([], ["a"], 2)).toBe(0);
      expect(recallAtK(["a"], ["a"], 0)).toBe(0);
      expect(recallAtK(["a"], ["a"], -3)).toBe(0);
    });

    it("meanRecallAtK returns null for empty queries and mean otherwise", () => {
      expect(meanRecallAtK([], 5)).toBeNull();
      const queries = [
        { rankedIds: ["a", "b"], relevantIds: ["b"] },
        { rankedIds: ["a", "b"], relevantIds: ["c"] },
        { rankedIds: ["x", "x", "y"], relevantIds: ["y"] },
      ];
      expect(meanRecallAtK(queries, 2)).toBeCloseTo(2 / 3, 10);
    });
  });

  describe("reciprocalRank & mrr", () => {
    it("computes reciprocal rank of the first relevant item", () => {
      expect(reciprocalRank(["a", "b", "c"], ["a"])).toBe(1);
      expect(reciprocalRank(["a", "b", "c"], ["b", "c"])).toBe(0.5);
      expect(reciprocalRank(["a", "b", "c"], ["c"])).toBeCloseTo(1 / 3, 10);
      expect(reciprocalRank(["a", "b"], ["z"])).toBe(0);
      expect(reciprocalRank(["a", "b"], [])).toBe(0);
      expect(reciprocalRank([], ["a"])).toBe(0);
    });

    it("mrr returns null for empty queries and mean reciprocal rank otherwise", () => {
      expect(mrr([])).toBeNull();
      const queries = [
        { rankedIds: ["a", "b"], relevantIds: ["a"] }, // 1
        { rankedIds: ["a", "b"], relevantIds: ["b"] }, // 0.5
        { rankedIds: ["a", "b"], relevantIds: ["c"] }, // 0
      ];
      expect(mrr(queries)).toBeCloseTo(0.5, 10);
    });
  });

  describe("spearmanCorrelation", () => {
    it("returns 1 and -1 for strict monotonic rankings", () => {
      expect(spearmanCorrelation([1, 2, 3, 4], [1, 4, 9, 16])).toBeCloseTo(1, 10);
      expect(spearmanCorrelation([1, 2, 3, 4], [40, 30, 20, 10])).toBeCloseTo(-1, 10);
    });

    it("handles ties properly via average ranks", () => {
      const r = spearmanCorrelation([1, 2, 2, 4], [10, 20, 30, 40]);
      expect(r).not.toBeNull();
      expect(r!).toBeCloseTo(Math.sqrt(0.9), 10);
    });

    it("returns null on mismatched lengths, length < 2, or zero variance", () => {
      expect(spearmanCorrelation([], [])).toBeNull();
      expect(spearmanCorrelation([1], [1])).toBeNull();
      expect(spearmanCorrelation([1, 2], [1, 2, 3])).toBeNull();
      expect(spearmanCorrelation([5, 5, 5], [1, 2, 3])).toBeNull();
      expect(spearmanCorrelation([1, 2, 3], [7, 7, 7])).toBeNull();
    });
  });

  describe("meanAbsoluteError", () => {
    it("returns null for empty or mismatched arrays and MAE otherwise", () => {
      expect(meanAbsoluteError([], [])).toBeNull();
      expect(meanAbsoluteError([1, 2], [1])).toBeNull();
      expect(meanAbsoluteError([1, 2, 3], [1, 4, 1])).toBeCloseTo(4 / 3, 10);
    });
  });

  describe("bootstrapInterval", () => {
    it("returns null when n < SMALL_SAMPLE_THRESHOLD (20)", () => {
      expect(bootstrapInterval([])).toBeNull();
      expect(bootstrapInterval([1, 2, 3])).toBeNull();
      expect(bootstrapInterval(Array.from({ length: 19 }, (_, i) => i))).toBeNull();
    });

    it("returns a deterministic interval when n >= 20", () => {
      const values = Array.from({ length: 20 }, (_, i) => i + 1);
      const a = bootstrapInterval(values);
      const b = bootstrapInterval(values);
      expect(a).not.toBeNull();
      expect(a).toEqual(b);
      expect(a!.n).toBe(20);
      expect(a!.mean).toBeCloseTo(10.5, 10);
      expect(a!.lower).toBeLessThanOrEqual(a!.mean);
      expect(a!.upper).toBeGreaterThanOrEqual(a!.mean);

      const c = bootstrapInterval(values, { seed: 99 });
      expect(c).not.toEqual(a);
    });

    it("handles constant values and respects alpha", () => {
      const constant = Array.from({ length: 20 }, () => 0.75);
      expect(bootstrapInterval(constant)).toEqual({
        mean: 0.75,
        lower: 0.75,
        upper: 0.75,
        n: 20,
      });

      const varied = Array.from({ length: 30 }, (_, i) => i);
      const narrow = bootstrapInterval(varied, { alpha: 0.2, resamples: 500 });
      const wide = bootstrapInterval(varied, { alpha: 0.01, resamples: 500 });
      expect(narrow!.upper - narrow!.lower).toBeLessThan(wide!.upper - wide!.lower);
    });
  });

  describe("summarizeValues", () => {
    it("handles empty values", () => {
      expect(summarizeValues([])).toEqual({
        n: 0,
        smallSample: true,
        value: null,
        ci95: null,
      });
    });

    it("marks smallSample true and ci95 null when n < 20", () => {
      const summary = summarizeValues([1, 2, 3, 4], {
        rawNumerator: 10,
        rawDenominator: 4,
      });
      expect(summary).toEqual({
        n: 4,
        smallSample: true,
        rawNumerator: 10,
        rawDenominator: 4,
        value: 2.5,
        ci95: null,
      });
    });

    it("computes ci95 and marks smallSample false when n >= 20", () => {
      const values = Array.from({ length: 25 }, (_, i) => i / 24);
      const summary = summarizeValues(values, { seed: 7 });
      expect(summary.n).toBe(25);
      expect(summary.smallSample).toBe(false);
      expect(summary.value).toBeCloseTo(0.5, 10);
      expect(summary.ci95).toEqual(bootstrapInterval(values, { seed: 7 }));
    });
  });
});
