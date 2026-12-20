import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLatestEvalResult } from "./lib/io.ts";
import { updateReadmeWithEval } from "./lib/readme-gen.ts";

/**
 * Updates `readmePath` with the newest evaluation result in `resultsDir`.
 * Returns the source filename or null when no eval result file exists.
 */
export async function generateReadmeFromLatestEval(options?: {
  readmePath?: string;
  resultsDir?: string;
}): Promise<string | null> {
  const latest = await readLatestEvalResult(options?.resultsDir);
  if (!latest) return null;

  const readmePath = options?.readmePath ?? path.resolve(process.cwd(), "README.md");
  const current = await fs.readFile(readmePath, "utf8");
  const updated = updateReadmeWithEval(current, latest.result, latest.filename);
  await fs.writeFile(readmePath, updated, "utf8");
  return latest.filename;
}

async function main(): Promise<void> {
  const filename = await generateReadmeFromLatestEval();
  if (!filename) {
    console.error("No eval result file found in evals/results/. Run npm run eval first.");
    process.exit(1);
  }
  console.log(`Updated README.md from evals/results/${filename}`);
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err: unknown) => {
    console.error("Failed to update README.md:", err);
    process.exit(1);
  });
}
