import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { PaperGold } from "../evals/lib/types.ts";
import { runBlueprintEval } from "../evals/runners/blueprint.ts";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "blueprint-backtest-"));
  tempDirs.push(dir);
  return dir;
}

async function writePapers(dir: string, papers: PaperGold[]): Promise<void> {
  await fs.writeFile(path.join(dir, "papers.json"), JSON.stringify(papers), "utf8");
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("Pass Blueprint leave-one-paper-out backtest", () => {
  it("groups by subject, skips single-paper subjects, and scores leave-one-paper-out folds", async () => {
    const dataDir = await makeTempDir();
    const papers: PaperGold[] = [
      {
        paperId: "os-2022",
        subject: "OS",
        year: 2022,
        synthetic: true,
        questions: [
          { questionId: "o1", text: "Paging", marks: 10, topic: "paging" },
          { questionId: "o2", text: "Deadlocks", marks: 10, topic: "deadlocks" },
        ],
      },
      {
        paperId: "os-2023",
        subject: "OS",
        year: 2023,
        questions: [
          { questionId: "o3", text: "Page tables", marks: 12, topic: "paging" },
          { questionId: "o4", text: "Scheduling", marks: 8, topic: "scheduling" },
        ],
      },
      {
        paperId: "os-2024",
        subject: "OS",
        year: 2024,
        questions: [
          { questionId: "o5", text: "Replacement", marks: 15, topic: "paging" },
          { questionId: "o6", text: "Semaphores", marks: 5, topic: "sync" },
        ],
      },
      {
        paperId: "db-2023",
        subject: "DBMS",
        year: 2023,
        questions: [
          { questionId: "d1", text: "Normalization", marks: 10, topic: "normalization" },
          { questionId: "d2", text: "B-Trees", marks: 10, topic: "indexing" },
        ],
      },
      {
        paperId: "db-2024",
        subject: "DBMS",
        year: 2024,
        questions: [
          { questionId: "d3", text: "BCNF", marks: 14, topic: "normalization" },
          { questionId: "d4", text: "Locks", marks: 6, topic: "transactions" },
        ],
      },
      {
        paperId: "cn-2024",
        subject: "CN",
        year: 2024,
        questions: [{ questionId: "c1", text: "TCP", marks: 20, topic: "tcp" }],
      },
    ];
    await writePapers(dataDir, papers);

    const res = await runBlueprintEval(dataDir);

    // 3 OS folds + 2 DBMS folds = 5 evaluated held-out papers (CN skipped since count < 2).
    // OS ratios: 10/20, 12/20, 15/20; DBMS ratios: 10/20, 14/20.
    const expectedRatioMean = (10 / 20 + 12 / 20 + 15 / 20 + 10 / 20 + 14 / 20) / 5;
    const expectedMarksMean = (10 + 12 + 15 + 10 + 14) / 5;

    expect(res.present).toBe(true);
    expect(res.n).toBe(5);
    expect(res.smallSample).toBe(true);
    expect(res.syntheticCount).toBe(1);
    expect(res.metrics).not.toBeNull();
    expect(res.metrics?.coverageRatio).toMatchObject({ n: 5, smallSample: true, ci95: null });
    expect(res.metrics?.coverageRatio?.value).toBeCloseTo(expectedRatioMean, 10);
    expect(res.metrics?.coveredMarks).toMatchObject({ n: 5, smallSample: true, ci95: null });
    expect(res.metrics?.coveredMarks?.value).toBeCloseTo(expectedMarksMean, 10);
  });

  it("outperforms randomTopics and frequencyCount when recent high-mark topics repeat", async () => {
    const dataDir = await makeTempDir();
    // 3 older low-mark papers (2018-2020) and 4 recent high-mark papers (2021-2024).
    // On each recent fold, z-core-* and a-old-* tie on 3-paper frequency, so frequencyCount
    // breaks ties alphabetically toward a-old-*, whereas Blueprint ranks by recency + marks.
    const papers: PaperGold[] = [
      ...[2018, 2019, 2020].map((year) => ({
        paperId: `old-${year}`,
        subject: "Systems",
        year,
        questions: [1, 2, 3, 4, 5].map((k) => ({
          questionId: `o-${year}-${k}`,
          text: `Old ${k}`,
          marks: 2,
          topic: `a-old-${k}`,
        })),
      })),
      ...[2021, 2022, 2023, 2024].map((year, idx) => ({
        paperId: `new-${year}`,
        subject: "Systems",
        year,
        questions: [
          ...[1, 2, 3, 4, 5].map((k) => ({
            questionId: `n-${year}-${k}`,
            text: `Core ${k}`,
            marks: 10,
            topic: `z-core-${k}`,
          })),
          {
            questionId: `n-${year}-noise`,
            text: `One-off ${idx}`,
            marks: 1,
            topic: `m-noise-${idx}`,
          },
        ],
      })),
    ];
    await writePapers(dataDir, papers);

    const res = await runBlueprintEval(dataDir);
    const bpVal = res.metrics?.coverageRatio?.value ?? 0;
    const randVal = res.baselines?.randomTopics.coverageRatio?.value ?? 0;
    const freqVal = res.baselines?.frequencyCount.coverageRatio?.value ?? 0;

    expect(bpVal).toBeCloseTo((4 * (50 / 51)) / 7, 10);
    expect(bpVal).toBeGreaterThan(randVal);
    expect(bpVal).toBeGreaterThan(freqVal);
    expect(res.metrics?.coveredMarks?.value).toBeCloseTo((4 * 50) / 7, 10);
  });

  it("computes bootstrap 95% CI when evaluated n >= 20 and sets smallSample: false", async () => {
    const dataDir = await makeTempDir();
    const papers: PaperGold[] = Array.from({ length: 20 }, (_, i) => ({
      paperId: `p-${i}`,
      subject: i < 10 ? "OS" : "DBMS",
      year: 2015 + (i % 10),
      questions: [
        { questionId: `q-${i}-a`, text: "Core", marks: 10 + (i % 5), topic: "core-topic" },
        { questionId: `q-${i}-b`, text: "Unique", marks: 5, topic: `unique-${i}` },
      ],
    }));
    await writePapers(dataDir, papers);

    const res = await runBlueprintEval(dataDir);

    expect(res.n).toBe(20);
    expect(res.smallSample).toBe(false);
    expect(res.metrics?.coverageRatio?.smallSample).toBe(false);
    expect(res.metrics?.coverageRatio?.ci95).not.toBeNull();
    expect(res.metrics?.coverageRatio?.ci95?.n).toBe(20);
    expect(res.metrics?.coverageRatio?.ci95?.lower).toBeLessThanOrEqual(
      res.metrics?.coverageRatio?.ci95?.mean ?? 0,
    );
    expect(res.metrics?.coverageRatio?.ci95?.upper).toBeGreaterThanOrEqual(
      res.metrics?.coverageRatio?.ci95?.mean ?? 0,
    );
    expect(res.metrics?.coveredMarks?.ci95).not.toBeNull();
    expect(res.baselines?.randomTopics.coverageRatio?.ci95).not.toBeNull();
    expect(res.baselines?.frequencyCount.coverageRatio?.ci95).not.toBeNull();
  });

  it("returns null metrics and baselines when no subject has >= 2 papers", async () => {
    const dataDir = await makeTempDir();
    await writePapers(dataDir, [
      {
        paperId: "p1",
        subject: "OS",
        year: 2023,
        questions: [{ questionId: "q1", text: "Paging", marks: 10, topic: "paging" }],
      },
      {
        paperId: "p2",
        subject: "DBMS",
        year: 2024,
        questions: [{ questionId: "q2", text: "SQL", marks: 10, topic: "sql" }],
      },
    ]);

    const res = await runBlueprintEval(dataDir);
    expect(res).toMatchObject({
      present: true,
      n: 2,
      smallSample: true,
      metrics: null,
      baselines: null,
    });
  });

  it("executes cleanly under native Node 26 without a bundler", async () => {
    const dataDir = await makeTempDir();
    const resultsDir = await makeTempDir();
    await writePapers(dataDir, [
      {
        paperId: "p1",
        subject: "OS",
        year: 2023,
        questions: [{ questionId: "q1", text: "Paging", marks: 10, topic: "paging" }],
      },
      {
        paperId: "p2",
        subject: "OS",
        year: 2024,
        questions: [{ questionId: "q2", text: "Paging", marks: 10, topic: "paging" }],
      },
    ]);

    const script = [
      'import { runAllEvals } from "./evals/run.ts";',
      `const out = await runAllEvals({ dataDir: ${JSON.stringify(dataDir)}, resultsDir: ${JSON.stringify(resultsDir)} });`,
      "console.log(JSON.stringify(out.result.datasets.blueprint));",
    ].join(" ");

    const { stdout } = await execFileAsync("node", ["--input-type=module", "-e", script], {
      cwd: process.cwd(),
      encoding: "utf8",
    });

    const parsed = JSON.parse(stdout.trim()) as {
      present: boolean;
      n: number;
      metrics: { coverageRatio?: { value: number }; coveredMarks?: { value: number } } | null;
    };
    expect(parsed.present).toBe(true);
    expect(parsed.n).toBe(2);
    expect(parsed.metrics?.coverageRatio?.value).toBe(1);
    expect(parsed.metrics?.coveredMarks?.value).toBe(10);
  });
});
