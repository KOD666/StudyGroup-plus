import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateRetrievalGate } from "../evals/check-gate.ts";
import type { EvalRunResult } from "../evals/lib/types.ts";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

function makeRetrievalDataset(metrics: {
  r3: number;
  r5: number;
  mrr: number;
}): EvalRunResult["datasets"]["retrieval"] {
  const mk = (value: number) => ({
    n: 40,
    smallSample: false,
    value,
    ci95: null,
  });
  return {
    present: true,
    n: 40,
    smallSample: false,
    syntheticCount: 0,
    metrics: {
      "recall@3": mk(metrics.r3),
      "recall@5": mk(metrics.r5),
      MRR: mk(metrics.mrr),
    },
    baseline: null,
    note: "test",
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("Retrieval Eval Gate (R10)", () => {
  const baseline = { "recall@3": 0.95, "recall@5": 0.975, MRR: 0.89 };

  it("passes when metrics match or exceed baseline within maxDrop", () => {
    const result = evaluateRetrievalGate({
      retrieval: makeRetrievalDataset({ r3: 0.94, r5: 0.975, mrr: 0.89 }),
      baseline,
      maxDrop: 0.02,
      mode: "localGold",
    });
    expect(result.passed).toBe(true);
    expect(result.checks.every((c) => c.passed)).toBe(true);
  });

  it("fails when recall@5 drops below baseline - maxDrop", () => {
    const result = evaluateRetrievalGate({
      retrieval: makeRetrievalDataset({ r3: 0.95, r5: 0.92, mrr: 0.89 }),
      baseline,
      maxDrop: 0.02,
      mode: "localGold",
    });
    expect(result.passed).toBe(false);
    expect(result.reason).toContain("recall@5");
    expect(result.checks.find((c) => c.metric === "recall@5")?.passed).toBe(false);
  });

  it("fails when retrieval metrics are missing", () => {
    const result = evaluateRetrievalGate({
      retrieval: {
        present: false,
        n: 0,
        smallSample: true,
        syntheticCount: 0,
        metrics: null,
        baseline: null,
        note: "missing data",
      },
      baseline,
      maxDrop: 0.02,
      mode: "ciFixture",
    });
    expect(result.passed).toBe(false);
    expect(result.reason).toContain("missing data");
  });

  it("CLI passes on committed CI fixture and exits non-zero on a recall drop", async () => {
    const passRun = await execFileAsync("node", ["evals/check-gate.ts"], {
      cwd: process.cwd(),
    });
    expect(passRun.stdout).toContain("PASS");

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "rag-gate-"));
    tempDirs.push(dir);
    const droppedPath = path.join(dir, "dropped.json");
    const fakeResult: EvalRunResult = {
      generatedAt: new Date().toISOString(),
      commit: "test123",
      branch: "rag-accuracy",
      datasets: {
        retrieval: makeRetrievalDataset({ r3: 0.8, r5: 0.85, mrr: 0.7 }),
        blueprint: {
          present: false,
          n: 0,
          smallSample: true,
          syntheticCount: 0,
          metrics: null,
          baselines: null,
        },
        grader: {
          present: false,
          n: 0,
          smallSample: true,
          syntheticCount: 0,
          metrics: null,
          junkCheck: null,
        },
        acronyms: {
          present: false,
          n: 0,
          smallSample: true,
          syntheticCount: 0,
          metrics: null,
        },
      },
      benchmarks: null,
    };
    await fs.writeFile(droppedPath, JSON.stringify(fakeResult), "utf8");

    await expect(
      execFileAsync("node", ["evals/check-gate.ts", "--result", droppedPath], {
        cwd: process.cwd(),
      })
    ).rejects.toMatchObject({ code: 1 });
  });
});
