import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { EvalRunResult } from "./types.ts";

export const DEFAULT_DATA_DIR = path.resolve(process.cwd(), "evals/data");
export const DEFAULT_RESULTS_DIR = path.resolve(process.cwd(), "evals/results");

function isEnoent(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "ENOENT"
  );
}

function runGit(args: string[], cwd: string): string {
  try {
    const out = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out.length > 0 ? out : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Loads a JSON array gold dataset from `dataDir/filename`, returning null if missing.
 */
export async function loadGoldDataset<T>(
  filename: string,
  dataDir = DEFAULT_DATA_DIR,
): Promise<T[] | null> {
  const filepath = path.join(dataDir, filename);
  let raw: string;
  try {
    raw = await fs.readFile(filepath, "utf8");
  } catch (err) {
    if (isEnoent(err)) return null;
    throw err;
  }

  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Expected JSON array in ${filepath}`);
  }
  return parsed as T[];
}

/**
 * Returns short commit SHA and current branch name, falling back to "unknown".
 */
export function getGitMetadata(cwd = process.cwd()): { commit: string; branch: string } {
  return {
    commit: runGit(["rev-parse", "--short", "HEAD"], cwd),
    branch: runGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd),
  };
}

/**
 * Writes an evaluation run summary JSON file into `resultsDir`.
 */
export async function writeEvalResult(
  result: EvalRunResult,
  resultsDir = DEFAULT_RESULTS_DIR,
): Promise<{ filepath: string; filename: string }> {
  await fs.mkdir(resultsDir, { recursive: true });
  const filename = `${result.generatedAt.slice(0, 10)}-${result.commit}.json`;
  const filepath = path.join(resultsDir, filename);
  await fs.writeFile(filepath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return { filepath, filename };
}

/**
 * Reads the newest `.json` evaluation result from `resultsDir` sorted descending by filename.
 */
export async function readLatestEvalResult(
  resultsDir = DEFAULT_RESULTS_DIR,
): Promise<{ filename: string; result: EvalRunResult } | null> {
  let entries;
  try {
    entries = await fs.readdir(resultsDir, { withFileTypes: true });
  } catch (err) {
    if (isEnoent(err)) return null;
    throw err;
  }

  const jsonFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name);

  if (jsonFiles.length === 0) return null;

  const withStats = await Promise.all(
    jsonFiles.map(async (filename) => {
      const stat = await fs.stat(path.join(resultsDir, filename));
      return { filename, mtimeMs: stat.mtimeMs };
    }),
  );

  withStats.sort((a, b) => {
    if (a.filename !== b.filename) {
      return a.filename > b.filename ? -1 : 1;
    }
    return b.mtimeMs - a.mtimeMs;
  });

  const latest = withStats[0];
  if (!latest) return null;

  const raw = await fs.readFile(path.join(resultsDir, latest.filename), "utf8");
  const result = JSON.parse(raw) as EvalRunResult;
  return { filename: latest.filename, result };
}
