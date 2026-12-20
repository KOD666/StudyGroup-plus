import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_DATA_DIR, getGitMetadata, writeEvalResult } from "./lib/io.ts";
import type { EvalRunResult } from "./lib/types.ts";
import { runAcronymEval } from "./runners/acronyms.ts";
import { runBlueprintEval } from "./runners/blueprint.ts";
import { runGraderEval } from "./runners/grader.ts";
import { runRetrievalEval } from "./runners/retrieval.ts";

async function loadMeasuredBenchmarks(
  dataDir: string
): Promise<EvalRunResult["benchmarks"]> {
  try {
    const raw = await fs.readFile(
      path.join(dataDir, "benchmark-measured.json"),
      "utf-8"
    );
    return JSON.parse(raw) as EvalRunResult["benchmarks"];
  } catch {
    return null;
  }
}

/**
 * Runs all evaluation suites, persists the result JSON, and returns the written metadata.
 */
export async function runAllEvals(options?: {
  dataDir?: string;
  resultsDir?: string;
}): Promise<{ filepath: string; filename: string; result: EvalRunResult }> {
  const dataDir = options?.dataDir ?? DEFAULT_DATA_DIR;
  const [retrieval, blueprint, grader, acronyms, benchmarks] = await Promise.all([
    runRetrievalEval(dataDir),
    runBlueprintEval(dataDir),
    runGraderEval(dataDir),
    runAcronymEval(dataDir),
    loadMeasuredBenchmarks(dataDir),
  ]);

  const { commit, branch } = getGitMetadata();
  const result: EvalRunResult = {
    generatedAt: new Date().toISOString(),
    commit,
    branch,
    datasets: { retrieval, blueprint, grader, acronyms },
    benchmarks: benchmarks ?? null,
  };

  const { filepath, filename } = await writeEvalResult(result, options?.resultsDir);
  return { filepath, filename, result };
}

function logSummary(filepath: string, result: EvalRunResult): void {
  console.log(`Wrote eval results to ${filepath}`);
  const entries = [
    ["retrieval", result.datasets.retrieval],
    ["blueprint", result.datasets.blueprint],
    ["grader", result.datasets.grader],
    ["acronyms", result.datasets.acronyms],
  ] as const;

  for (const [name, dataset] of entries) {
    const status = dataset.present ? "present" : "missing";
    const note = dataset.note ? ` — ${dataset.note}` : "";
    console.log(
      `  - ${name}: ${status} (n=${dataset.n}, smallSample=${dataset.smallSample})${note}`,
    );
  }
}

async function main(): Promise<void> {
  const { filepath, result } = await runAllEvals();
  logSummary(filepath, result);
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err: unknown) => {
    console.error("Evaluation run failed:", err);
    process.exit(1);
  });
}
