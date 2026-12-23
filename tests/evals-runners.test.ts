import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AcronymSpotCheckItem, EvalRunResult, GradingGoldItem, PaperGold, RetrievalGoldItem } from "../evals/lib/types.ts";
import { getGitMetadata, loadGoldDataset, readLatestEvalResult, writeEvalResult } from "../evals/lib/io.ts";
import { runRetrievalEval } from "../evals/runners/retrieval.ts";
import { runBlueprintEval } from "../evals/runners/blueprint.ts";
import { runGraderEval } from "../evals/runners/grader.ts";
import { runAcronymEval } from "../evals/runners/acronyms.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "evals-test-"));
  tempDirs.push(dir);
  return dir;
}

async function writeJson(dir: string, name: string, data: unknown): Promise<void> {
  await fs.writeFile(path.join(dir, name), JSON.stringify(data), "utf8");
}

function makeEmptyResult(generatedAt: string, commit: string): EvalRunResult {
  const empty = { present: false, n: 0, smallSample: true, syntheticCount: 0, metrics: null };
  return {
    generatedAt,
    commit,
    branch: "main",
    datasets: {
      retrieval: { ...empty, baseline: null },
      blueprint: { ...empty, baselines: null },
      grader: { ...empty, junkCheck: null },
      acronyms: { ...empty },
    },
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("missing datasets return zero invented numbers", () => {
  it("all four runners return present: false, n: 0, metrics: null on empty dir", async () => {
    const dataDir = await makeTempDir();
    const empty = { present: false, n: 0, smallSample: true, syntheticCount: 0, metrics: null };
    expect(await runRetrievalEval(dataDir)).toEqual({ ...empty, baseline: null, note: "Awaiting labeled data in evals/data/retrieval.json" });
    expect(await runBlueprintEval(dataDir)).toEqual({ ...empty, baselines: null, note: "Awaiting PYQ papers in evals/data/papers.json" });
    expect(await runGraderEval(dataDir)).toEqual({ ...empty, junkCheck: null, note: "Awaiting labeled grading data in evals/data/grading.json" });
    expect(await runAcronymEval(dataDir)).toEqual({ ...empty, note: "Awaiting spot-checked acronym pairs in evals/data/acronyms.json" });
  });
});

describe("runBlueprintEval", () => {
  it("computes leave-one-paper-out baselines when >= 2 papers and marks smallSample: true for n < 20", async () => {
    const dataDir = await makeTempDir();
    const papers: PaperGold[] = [
      { paperId: "p1", subject: "OS", year: 2022, synthetic: true, questions: [
        { questionId: "q1", text: "Paging", marks: 10, topic: "paging" },
        { questionId: "q2", text: "Deadlocks", marks: 10, topic: "deadlocks" },
      ]},
      { paperId: "p2", subject: "OS", year: 2023, questions: [
        { questionId: "q3", text: "Page tables", marks: 12, topic: "paging" },
        { questionId: "q4", text: "Scheduling", marks: 8, topic: "scheduling" },
      ]},
      { paperId: "p3", subject: "OS", year: 2024, questions: [
        { questionId: "q5", text: "Replacement", marks: 15, topic: "paging" },
        { questionId: "q6", text: "Semaphores", marks: 5, topic: "sync" },
      ]},
    ];
    await writeJson(dataDir, "papers.json", papers);

    const res = await runBlueprintEval(dataDir);
    const expectedMean = (10 / 20 + 12 / 20 + 15 / 20) / 3;
    const expectedMarksMean = (10 + 12 + 15) / 3;

    expect(res).toMatchObject({
      present: true, n: 3, smallSample: true, syntheticCount: 1,
    });
    expect(res.metrics?.coverageRatio).toMatchObject({ n: 3, smallSample: true, ci95: null });
    expect(res.metrics?.coverageRatio?.value).toBeCloseTo(expectedMean, 10);
    expect(res.metrics?.coveredMarks).toMatchObject({ n: 3, smallSample: true, ci95: null });
    expect(res.metrics?.coveredMarks?.value).toBeCloseTo(expectedMarksMean, 10);
    expect(res.baselines?.frequencyCount.coverageRatio).toMatchObject({ n: 3, smallSample: true, ci95: null });
    expect(res.baselines?.frequencyCount.coverageRatio?.value).toBeCloseTo(expectedMean, 10);
    expect(res.baselines?.randomTopics.coverageRatio).toMatchObject({ n: 3, smallSample: true, ci95: null });
    expect(res.baselines?.randomTopics.coverageRatio?.value).toBeCloseTo(expectedMean, 10);
  });

  it("sets baselines: null when fewer than 2 papers exist", async () => {
    const dataDir = await makeTempDir();
    await writeJson(dataDir, "papers.json", [
      { paperId: "p1", subject: "OS", year: 2024, questions: [{ questionId: "q1", text: "Paging", marks: 10, topic: "paging" }] },
    ] satisfies PaperGold[]);
    expect(await runBlueprintEval(dataDir)).toMatchObject({
      present: true, n: 1, smallSample: true, baselines: null, metrics: null,
    });
  });
});

describe("runAcronymEval", () => {
  it("reports rawNumerator/rawDenominator and ci95 === null when n < 20", async () => {
    const dataDir = await makeTempDir();
    const items: AcronymSpotCheckItem[] = [
      { id: "a1", acronym: "TLB", expansion: "Translation Lookaside Buffer", assetTitle: "OS", page: 4, correct: true, traceable: true },
      { id: "a2", acronym: "PCB", expansion: "Process Control Block", assetTitle: "OS", page: 7, correct: true, traceable: false, synthetic: true },
      { id: "a3", acronym: "DMA", expansion: "Wrong", assetTitle: "OS", page: 12, correct: false, traceable: false },
    ];
    await writeJson(dataDir, "acronyms.json", items);

    const res = await runAcronymEval(dataDir);
    expect(res.present).toBe(true);
    expect(res.n).toBe(3);
    expect(res.smallSample).toBe(true);
    expect(res.syntheticCount).toBe(1);
    expect(res.metrics?.correct).toEqual({ n: 3, smallSample: true, rawNumerator: 2, rawDenominator: 3, value: 2 / 3, ci95: null });
    expect(res.metrics?.traceable).toEqual({ n: 3, smallSample: true, rawNumerator: 1, rawDenominator: 3, value: 1 / 3, ci95: null });
  });

  it("computes non-null ci95 when n >= 20", async () => {
    const dataDir = await makeTempDir();
    const items: AcronymSpotCheckItem[] = Array.from({ length: 22 }, (_, i) => ({
      id: `a-${i}`, acronym: `ACR${i}`, expansion: `Exp ${i}`, assetTitle: "OS", page: i + 1,
      correct: i < 18, traceable: i < 15,
    }));
    await writeJson(dataDir, "acronyms.json", items);

    const res = await runAcronymEval(dataDir);
    expect(res.smallSample).toBe(false);
    expect(res.metrics?.correct).toMatchObject({ n: 22, smallSample: false, rawNumerator: 18, rawDenominator: 22 });
    expect(res.metrics?.correct?.ci95).not.toBeNull();
    expect(res.metrics?.correct?.ci95?.lower).toBeLessThanOrEqual(res.metrics?.correct?.ci95?.mean ?? 0);
    expect(res.metrics?.correct?.ci95?.upper).toBeGreaterThanOrEqual(res.metrics?.correct?.ci95?.mean ?? 0);
    expect(res.metrics?.traceable?.ci95?.n).toBe(22);
  });
});

describe("runRetrievalEval and runGraderEval when present", () => {
  it("loads retrieval gold items and awaits Phase 1 BM25 index", async () => {
    const dataDir = await makeTempDir();
    const items: RetrievalGoldItem[] = [
      { id: "r1", subject: "OS", question: "Thrashing?", relevantTargets: [{ assetTitle: "OS", page: 18 }], synthetic: true },
    ];
    await writeJson(dataDir, "retrieval.json", items);
    expect(await runRetrievalEval(dataDir)).toEqual({
      present: true, n: 1, smallSample: true, syntheticCount: 1, metrics: null, baseline: null,
      note: "Gold data loaded; awaiting Phase 1 BM25 index.",
    });
  });

  it("loads grading gold items and summarizes junkCheck from humanScore", async () => {
    const dataDir = await makeTempDir();
    const items: GradingGoldItem[] = [
      { id: "g1", subject: "OS", question: "Mutex", maxMarks: 5, studentBullets: ["Lock"], humanScore: 4, points: [{ pointId: "p1", text: "Exclusion", hit: true }] },
      { id: "g2", subject: "OS", question: "Mutex", maxMarks: 5, studentBullets: ["pizza"], humanScore: 0, points: [{ pointId: "p1", text: "Exclusion", hit: false }], isJunk: true },
      { id: "g3", subject: "OS", question: "Sem", maxMarks: 5, studentBullets: ["asdf"], humanScore: 1, points: [{ pointId: "p1", text: "Counter", hit: false }], isJunk: true, synthetic: true },
    ];
    await writeJson(dataDir, "grading.json", items);
    expect(await runGraderEval(dataDir)).toEqual({
      present: true, n: 3, smallSample: true, syntheticCount: 1, metrics: null,
      junkCheck: { n: 2, maxScore: 1, meanScore: 0.5 },
      note: "Gold data loaded; set GROQ_API_KEY or GEMINI_API_KEY to run live grader eval.",
    });

    await writeJson(dataDir, "grading.json", [items[0]]);
    expect((await runGraderEval(dataDir)).junkCheck).toEqual({ n: 0, maxScore: null, meanScore: null });
  });
});

describe("io helpers", () => {
  it("loadGoldDataset returns null on ENOENT and throws on invalid JSON or non-array", async () => {
    const dataDir = await makeTempDir();
    expect(await loadGoldDataset("missing.json", dataDir)).toBeNull();
    await writeJson(dataDir, "obj.json", { a: 1 });
    await expect(loadGoldDataset("obj.json", dataDir)).rejects.toThrow();
    await fs.writeFile(path.join(dataDir, "bad.json"), "{bad", "utf8");
    await expect(loadGoldDataset("bad.json", dataDir)).rejects.toThrow();
  });

  it("getGitMetadata falls back to unknown outside a git repo", async () => {
    expect(getGitMetadata(await makeTempDir())).toEqual({ commit: "unknown", branch: "unknown" });
  });

  it("writeEvalResult creates dir and readLatestEvalResult returns newest by filename descending", async () => {
    const resultsDir = path.join(await makeTempDir(), "nested/results");
    expect(await readLatestEvalResult(resultsDir)).toBeNull();

    const older = makeEmptyResult("2026-12-18T10:00:00.000Z", "aaa1111");
    const newer = makeEmptyResult("2026-12-20T06:00:00.000Z", "bbb2222");

    expect((await writeEvalResult(older, resultsDir)).filename).toBe("2026-12-18-aaa1111.json");
    const writtenNewer = await writeEvalResult(newer, resultsDir);
    expect(writtenNewer).toEqual({ filename: "2026-12-20-bbb2222.json", filepath: path.join(resultsDir, "2026-12-20-bbb2222.json") });
    await fs.writeFile(path.join(resultsDir, "ignore.txt"), "text", "utf8");
    expect(await readLatestEvalResult(resultsDir)).toEqual({ filename: "2026-12-20-bbb2222.json", result: newer });

    const sameDayNewerCommit = makeEmptyResult("2026-12-20T07:00:00.000Z", "111aaaa");
    await writeEvalResult(sameDayNewerCommit, resultsDir);
    expect(await readLatestEvalResult(resultsDir)).toEqual({
      filename: "2026-12-20-111aaaa.json",
      result: sameDayNewerCommit,
    });
  });
});
