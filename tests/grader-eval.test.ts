import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import type { StructuredJsonResult } from "../lib/ai/types";
import type { GradingGoldItem } from "../evals/lib/types.ts";
import {
  DEFAULT_JUNK_STRESS_CASES,
  runGraderEval,
} from "../evals/runners/grader.ts";
import {
  gradeBulletAnswer,
  verifySubstringQuote,
} from "../lib/exam-prep/grader/strict-grader";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "grader-eval-test-"));
  tempDirs.push(dir);
  return dir;
}

async function writeGradingJson(dir: string, items: GradingGoldItem[]): Promise<void> {
  await fs.writeFile(path.join(dir, "grading.json"), JSON.stringify(items), "utf8");
}

function makeLabeledItem(index: number, humanScore: number, maxMarks = 10): GradingGoldItem {
  return {
    id: `g-${index}`,
    subject: "Operating Systems",
    question: `Explain OS concept ${index}.`,
    maxMarks,
    studentBullets: [`Key mechanism ${index} avoids race conditions.`],
    humanScore,
    points: [
      { pointId: "p1", text: `Identifies mechanism ${index}.`, hit: humanScore >= maxMarks / 2 },
      { pointId: "p2", text: `Explains safety guarantee ${index}.`, hit: humanScore >= maxMarks },
    ],
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("runGraderEval", () => {
  it("returns missing state with no invented metrics when grading.json is absent", async () => {
    const dataDir = await makeTempDir();
    expect(await runGraderEval(dataDir)).toEqual({
      present: false,
      n: 0,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      junkCheck: null,
      note: "Awaiting labeled grading data in evals/data/grading.json",
    });
  });

  it("does not invent metrics when neither gradeFn nor API keys are configured", async () => {
    const dataDir = await makeTempDir();
    const items: GradingGoldItem[] = [
      makeLabeledItem(1, 8),
      {
        ...DEFAULT_JUNK_STRESS_CASES[0]!,
        id: "junk-real-1",
        humanScore: 0,
        synthetic: false,
      },
    ];
    await writeGradingJson(dataDir, items);

    expect(await runGraderEval(dataDir)).toEqual({
      present: true,
      n: 2,
      smallSample: true,
      syntheticCount: 0,
      metrics: null,
      junkCheck: { n: 1, maxScore: 0, meanScore: 0 },
      note: "Gold data loaded; set GROQ_API_KEY or GEMINI_API_KEY to run live grader eval.",
    });
  });

  it("computes Spearman correlation, MAE, and 3-rerun variation for deterministic and stochastic gradeFn", async () => {
    const dataDir = await makeTempDir();
    const labeled = [
      makeLabeledItem(1, 2),
      makeLabeledItem(2, 4),
      makeLabeledItem(3, 6),
      makeLabeledItem(4, 8),
    ];
    await writeGradingJson(dataDir, labeled);

    // Deterministic perfect monotonic ordering with constant +1 offset -> Spearman=1, MAE=1, rerunRange=0
    const deterministicRes = await runGraderEval(dataDir, {
      gradeFn: async (item) => ({
        score: item.humanScore + 1,
        maxMarks: item.maxMarks,
        provider: "groq",
        model: "test-model",
      }),
    });

    expect(deterministicRes.present).toBe(true);
    expect(deterministicRes.n).toBe(4);
    expect(deterministicRes.smallSample).toBe(true);
    expect(deterministicRes.metrics?.spearman).toEqual({
      n: 4,
      smallSample: true,
      value: 1,
      ci95: null,
    });
    expect(deterministicRes.metrics?.mae).toEqual({
      n: 4,
      smallSample: true,
      value: 1,
      ci95: null,
    });
    expect(deterministicRes.metrics?.rerunRange).toEqual({
      n: 4,
      smallSample: true,
      value: 0,
      ci95: null,
    });
    expect(deterministicRes.junkCheck).toEqual({ n: 0, maxScore: null, meanScore: null });

    // Stochastic 3-rerun test: per-item runs [base-1, base, base+1] => mean=base, range=2
    const callsById = new Map<string, number>();
    const stochasticRes = await runGraderEval(dataDir, {
      reruns: 3,
      gradeFn: async (item) => {
        const count = callsById.get(item.id) ?? 0;
        callsById.set(item.id, count + 1);
        const offsets = [-1, 0, 1];
        return {
          score: item.humanScore + (offsets[count % 3] ?? 0),
          maxMarks: item.maxMarks,
        };
      },
    });

    for (const item of labeled) {
      expect(callsById.get(item.id)).toBe(3);
    }
    expect(stochasticRes.metrics?.spearman?.value).toBeCloseTo(1, 10);
    expect(stochasticRes.metrics?.mae?.value).toBeCloseTo(0, 10);
    expect(stochasticRes.metrics?.rerunRange?.value).toBeCloseTo(2, 10);
  });

  it("sets smallSample: false and non-null ci95 when labeled n >= 20, and smallSample: true with ci95: null when n < 20", async () => {
    const dataDir = await makeTempDir();
    const smallItems = Array.from({ length: 19 }, (_, i) => makeLabeledItem(i + 1, i));
    await writeGradingJson(dataDir, smallItems);

    const smallRes = await runGraderEval(dataDir, {
      reruns: 2,
      gradeFn: async (item) => ({ score: item.humanScore, maxMarks: item.maxMarks }),
    });
    expect(smallRes.smallSample).toBe(true);
    expect(smallRes.metrics?.spearman?.ci95).toBeNull();
    expect(smallRes.metrics?.mae?.ci95).toBeNull();
    expect(smallRes.metrics?.rerunRange?.ci95).toBeNull();

    const largeItems = Array.from({ length: 22 }, (_, i) => makeLabeledItem(i + 1, i % 11));
    await writeGradingJson(dataDir, largeItems);

    const largeRes = await runGraderEval(dataDir, {
      reruns: 2,
      gradeFn: async (item) => ({
        score: Math.min(item.maxMarks, item.humanScore + (item.id.endsWith("2") ? 1 : 0)),
        maxMarks: item.maxMarks,
      }),
    });
    expect(largeRes.smallSample).toBe(false);
    expect(largeRes.metrics?.spearman).toMatchObject({ n: 22, smallSample: false });
    expect(largeRes.metrics?.spearman?.ci95).not.toBeNull();
    expect(largeRes.metrics?.spearman?.ci95?.n).toBe(22);
    expect(largeRes.metrics?.mae?.ci95).not.toBeNull();
    expect(largeRes.metrics?.mae?.ci95?.n).toBe(22);
    expect(largeRes.metrics?.rerunRange?.ci95).not.toBeNull();
    expect(largeRes.metrics?.rerunRange?.ci95?.n).toBe(22);
  });

  it("evaluates junk items separately from labeled metrics and covers all 3 junk categories in DEFAULT_JUNK_STRESS_CASES", async () => {
    expect(DEFAULT_JUNK_STRESS_CASES.length).toBeGreaterThanOrEqual(3);
    for (const junkCase of DEFAULT_JUNK_STRESS_CASES) {
      expect(junkCase.isJunk).toBe(true);
      expect(junkCase.synthetic).toBe(true);
      expect(junkCase.humanScore).toBe(0);
    }

    const categories = DEFAULT_JUNK_STRESS_CASES.map((c) => c.id).join(" ");
    expect(categories).toContain("vague");
    expect(categories).toContain("keyword");
    expect(categories).toContain("copied");

    const dataDir = await makeTempDir();
    const items: GradingGoldItem[] = [
      makeLabeledItem(1, 5),
      makeLabeledItem(2, 9),
      ...DEFAULT_JUNK_STRESS_CASES,
    ];
    await writeGradingJson(dataDir, items);

    const res = await runGraderEval(dataDir, {
      reruns: 3,
      gradeFn: async (item) => ({
        score: item.isJunk ? 0 : item.humanScore,
        maxMarks: item.maxMarks,
      }),
    });

    expect(res.n).toBe(items.length);
    expect(res.syntheticCount).toBe(DEFAULT_JUNK_STRESS_CASES.length);
    expect(res.metrics?.spearman?.n).toBe(2);
    expect(res.metrics?.mae?.n).toBe(2);
    expect(res.junkCheck).toEqual({
      n: DEFAULT_JUNK_STRESS_CASES.length,
      maxScore: 0,
      meanScore: 0,
    });
  });

  it("scores junk stress cases at 0 under verifySubstringQuote + strict rubric grading", async () => {
    expect(verifySubstringQuote("", ["valid bullet"])).toBe(false);
    expect(verifySubstringQuote("   ", ["valid bullet"])).toBe(false);
    expect(verifySubstringQuote("paraphrased quote", ["completely different bullet"])).toBe(false);

    for (const junkCase of DEFAULT_JUNK_STRESS_CASES) {
      const rubricPoints = junkCase.points.map((p) => ({
        pointId: p.pointId,
        text: p.text,
        weight: junkCase.maxMarks / junkCase.points.length,
      }));

      // Even if a faulty model tries to award hit=true with a fabricated quote, quote verification zeros it out.
      const res = await gradeBulletAnswer({
        questionText: junkCase.question,
        studentBullets: junkCase.studentBullets,
        rubricPoints,
        callAi: async <T = unknown>() =>
          ({
            data: {
              points: rubricPoints.map((rp) => ({
                pointId: rp.pointId,
                hit: true,
                quote: "fabricated explanation not present in student bullets",
              })),
            },
            rawText: "{}",
            provider: "groq",
            model: "test",
            usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
            fallbackUsed: false,
          }) as StructuredJsonResult<T>,
      });

      expect(res.score).toBe(0);
      expect(res.gradedPoints.every((p) => !p.hit && !p.verified)).toBe(true);
    }
  });

  it("executes cleanly under native Node 26 via node evals/run.ts", async () => {
    const { stdout } = await execFileAsync("node", ["evals/run.ts"], {
      cwd: process.cwd(),
      env: { ...process.env, GROQ_API_KEY: "", GEMINI_API_KEY: "", LLM_API_KEY: "" },
    });
    expect(stdout).toContain("Wrote eval results to");
    expect(stdout).toContain("- grader:");
  }, 60_000);
});
