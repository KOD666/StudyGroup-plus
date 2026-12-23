import { describe, it, expect } from "vitest";
import {
  EVAL_START_MARKER,
  EVAL_END_MARKER,
  formatMetricSummary,
  renderEvalMarkdown,
  updateReadmeWithEval,
} from "@/evals/lib/readme-gen";
import type { EvalRunResult, MetricSummary } from "@/evals/lib/types";

function makeBaseResult(overrides?: Partial<EvalRunResult>): EvalRunResult {
  const empty = { present: false, n: 0, smallSample: true, syntheticCount: 0, metrics: null };
  return {
    generatedAt: "2026-12-20T07:00:00.000Z",
    commit: "abc1234",
    branch: "main",
    datasets: {
      retrieval: { ...empty, baseline: null },
      blueprint: { ...empty, baselines: null },
      grader: { ...empty, junkCheck: null },
      acronyms: { ...empty },
    },
    benchmarks: null,
    ...overrides,
  };
}

describe("evals/lib/readme-gen", () => {
  it("exports expected HTML comment markers", () => {
    expect(EVAL_START_MARKER).toBe("<!-- EVAL_RESULTS_START -->");
    expect(EVAL_END_MARKER).toBe("<!-- EVAL_RESULTS_END -->");
  });

  describe("formatMetricSummary", () => {
    it("suppresses percentages and CIs when smallSample is true with raw counts", () => {
      const summary: MetricSummary = {
        n: 5,
        smallSample: true,
        rawNumerator: 4,
        rawDenominator: 5,
        value: 0.8,
        ci95: { mean: 0.8, lower: 0.4, upper: 1.0, n: 5 },
      };
      const out = formatMetricSummary(summary, { asPercent: true });
      expect(out).toBe("4/5 (n=5, small sample)");
      expect(out).not.toContain("%");
      expect(out).not.toContain("CI");
    });

    it("suppresses percentages and CIs when smallSample is true without raw counts", () => {
      const summary: MetricSummary = { n: 12, smallSample: true, value: 0.75, ci95: null };
      expect(formatMetricSummary(summary, { asPercent: true })).toBe("0.750 (n=12, small sample)");
      expect(formatMetricSummary(summary, { unit: "ms" })).toBe("0.750 ms (n=12, small sample)");
      expect(formatMetricSummary({ n: 0, smallSample: true, value: null, ci95: null })).toBe(
        "n/a (n=0, small sample)",
      );
    });

    it("formats percentages + 95% CI and scalar + 95% CI when n >= 20", () => {
      const pctOut = formatMetricSummary(
        { n: 25, smallSample: false, value: 0.84, ci95: { mean: 0.84, lower: 0.72, upper: 0.96, n: 25 } },
        { asPercent: true },
      );
      expect(pctOut).toBe("84.0% (95% CI [72.0%, 96.0%], n=25)");

      const scalarOut = formatMetricSummary(
        { n: 30, smallSample: false, value: 0.425, ci95: { mean: 0.425, lower: 0.31, upper: 0.54, n: 30 } },
        { unit: "pts" },
      );
      expect(scalarOut).toBe("0.425 pts (95% CI [0.310, 0.540], n=30)");
    });
  });

  describe("renderEvalMarkdown", () => {
    it("renders missing datasets honestly with zero invented numbers and names the result file", () => {
      const md = renderEvalMarkdown(makeBaseResult(), "2026-12-20T07-00-00Z-abc1234.json");
      expect(md.startsWith(EVAL_START_MARKER)).toBe(true);
      expect(md.endsWith(EVAL_END_MARKER)).toBe(true);
      expect(md).toContain("## Measured Evaluation Results");
      expect(md).toContain("evals/results/2026-12-20T07-00-00Z-abc1234.json");
      expect(md).toContain("abc1234");
      expect(md).toContain("2026-12-20T07:00:00.000Z");
      for (const name of ["Retrieval", "Pass Blueprint", "Bullet Grader", "Acronym Spot-Check"]) {
        expect(md).toContain(name);
      }
      expect(md.match(/Not yet run \(awaiting labeled data\)/g)?.length).toBe(4);
      expect(md).not.toContain("%");
      expect(md).not.toContain("Measured 355-Page Benchmark");
    });

    it("renders present datasets and benchmark subsection when provided", () => {
      const base = makeBaseResult();
      const result = makeBaseResult({
        datasets: {
          ...base.datasets,
          retrieval: {
            present: true,
            n: 6,
            smallSample: true,
            syntheticCount: 2,
            metrics: { recallAt5: { n: 6, smallSample: true, rawNumerator: 5, rawDenominator: 6, value: 5 / 6, ci95: null } },
            baseline: { recallAt5: { n: 6, smallSample: true, rawNumerator: 2, rawDenominator: 6, value: 2 / 6, ci95: null } },
          },
          acronyms: {
            present: true,
            n: 20,
            smallSample: false,
            syntheticCount: 0,
            metrics: {
              accuracy: { n: 20, smallSample: false, value: 0.9, ci95: { mean: 0.9, lower: 0.75, upper: 1.0, n: 20 } },
              correct: { n: 20, smallSample: false, value: 0.85, ci95: { mean: 0.85, lower: 0.7, upper: 1.0, n: 20 } },
            },
          },
        },
        benchmarks: {
          sourceAssetTitle: "OS Textbook.pdf",
          pageCount: 355,
          chunkCount: 1420,
          indexTimeMs: 412,
          searchTimeMsMedian: 14,
          heapUsedBytes: 52428800,
          neonStoredBytes: null,
          tokensPerGroqCallAvg: 1850,
        },
      });

      const md = renderEvalMarkdown(result, "latest.json");
      expect(md).toContain("5/6 (n=6, small sample)");
      expect(md).toContain("2/6 (n=6, small sample)");
      expect(md).toContain("90.0% (95% CI [75.0%, 100.0%], n=20)");
      expect(md).toContain("85.0% (95% CI [70.0%, 100.0%], n=20)");
      expect(md).toContain("### Measured 355-Page Benchmark");
      for (const val of ["OS Textbook.pdf", "355", "1420", "412", "14", "52428800", "1850"]) {
        expect(md).toContain(val);
      }
    });
  });

  describe("updateReadmeWithEval", () => {
    it("inserts before ## License on first run and replaces idempotently on subsequent runs", () => {
      const initialReadme = "# Project\n\nIntro text.\n\n---\n\n## License\n\nMIT License.\n";
      const firstResult = makeBaseResult({ commit: "1111111" });
      const once = updateReadmeWithEval(initialReadme, firstResult, "run-1.json");

      const evalIdx = once.indexOf(EVAL_START_MARKER);
      const licenseIdx = once.indexOf("## License");
      expect(evalIdx).toBeGreaterThan(-1);
      expect(licenseIdx).toBeGreaterThan(evalIdx);
      expect(once).toContain("evals/results/run-1.json");

      expect(updateReadmeWithEval(once, firstResult, "run-1.json")).toBe(once);

      const updated = updateReadmeWithEval(once, makeBaseResult({ commit: "2222222" }), "run-2.json");
      expect(updated.match(/<!-- EVAL_RESULTS_START -->/g)?.length).toBe(1);
      expect(updated.match(/<!-- EVAL_RESULTS_END -->/g)?.length).toBe(1);
      expect(updated).toContain("evals/results/run-2.json");
      expect(updated).toContain("2222222");
      expect(updated).not.toContain("evals/results/run-1.json");
      expect(updated).toContain("## License");
    });

    it("appends at end if no markers and no ## License heading exist", () => {
      const out = updateReadmeWithEval("# Project\n\nBody.\n", makeBaseResult(), "run-1.json");
      expect(out.startsWith("# Project\n\nBody.")).toBe(true);
      expect(out).toContain(EVAL_START_MARKER);
      expect(out).toContain(EVAL_END_MARKER);
    });
  });
});
