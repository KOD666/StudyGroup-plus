import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EvalRunResult } from "./lib/types.ts";
import { runRetrievalEval } from "./runners/retrieval.ts";

export const GATED_METRICS = ["recall@3", "recall@5", "MRR"] as const;
export type GatedMetric = (typeof GATED_METRICS)[number];

export interface RetrievalThresholdSet {
  "recall@3": number;
  "recall@5": number;
  MRR: number;
}

export interface EvalGateThresholdsFile {
  maxDrop: number;
  ciFixture: RetrievalThresholdSet;
  localGold: RetrievalThresholdSet;
}

export interface GateCheckItem {
  metric: GatedMetric;
  current: number | null;
  baseline: number;
  minAllowed: number;
  delta: number | null;
  passed: boolean;
}

export interface RetrievalGateResult {
  passed: boolean;
  mode: "ciFixture" | "localGold";
  checks: GateCheckItem[];
  reason?: string;
}

export function evaluateRetrievalGate(params: {
  retrieval: EvalRunResult["datasets"]["retrieval"];
  baseline: RetrievalThresholdSet;
  maxDrop: number;
  mode: "ciFixture" | "localGold";
}): RetrievalGateResult {
  const { retrieval, baseline, maxDrop, mode } = params;
  if (!retrieval.present || !retrieval.metrics) {
    return {
      passed: false,
      mode,
      checks: GATED_METRICS.map((metric) => ({
        metric,
        current: null,
        baseline: baseline[metric],
        minAllowed: Math.max(0, baseline[metric] - maxDrop),
        delta: null,
        passed: false,
      })),
      reason: retrieval.note ?? "Retrieval evaluation metrics are missing.",
    };
  }

  const checks: GateCheckItem[] = [];
  for (const metric of GATED_METRICS) {
    const current = retrieval.metrics[metric]?.value ?? null;
    const base = baseline[metric];
    const minAllowed = Math.max(0, base - maxDrop);
    const delta = current === null ? null : current - base;
    const passed = current !== null && current + 1e-12 >= minAllowed;
    checks.push({ metric, current, baseline: base, minAllowed, delta, passed });
  }

  const passed = checks.every((c) => c.passed);
  const failedMetrics = checks.filter((c) => !c.passed).map((c) => c.metric);

  return {
    passed,
    mode,
    checks,
    ...(passed
      ? {}
      : {
          reason: `Retrieval regression detected in: ${failedMetrics.join(", ")}`,
        }),
  };
}

function parseArg(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  return argv[idx + 1];
}

function formatNum(value: number | null): string {
  return value === null ? "missing" : value.toFixed(4);
}

function printReport(result: RetrievalGateResult, maxDrop: number): void {
  console.log(
    `Retrieval eval gate (${result.mode}, maxDrop=${maxDrop.toFixed(4)}): ${result.passed ? "PASS" : "FAIL"}`
  );
  for (const check of result.checks) {
    const deltaStr =
      check.delta === null
        ? "n/a"
        : `${check.delta >= 0 ? "+" : ""}${check.delta.toFixed(4)}`;
    console.log(
      `  [${check.passed ? "PASS" : "FAIL"}] ${check.metric}: current=${formatNum(check.current)} baseline=${formatNum(check.baseline)} minAllowed=${formatNum(check.minAllowed)} delta=${deltaStr}`
    );
  }
  if (result.reason) {
    console.error(`Gate failure: ${result.reason}`);
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const thresholdsPath = path.resolve(
    process.cwd(),
    parseArg(argv, "--baseline") ?? "evals/baseline-thresholds.json"
  );
  const thresholds = JSON.parse(
    await fs.readFile(thresholdsPath, "utf8")
  ) as EvalGateThresholdsFile;

  const maxDropArg = parseArg(argv, "--max-drop");
  const maxDrop =
    maxDropArg !== undefined ? Number(maxDropArg) : thresholds.maxDrop;
  if (!Number.isFinite(maxDrop) || maxDrop < 0) {
    console.error(`Invalid --max-drop value: ${String(maxDropArg)}`);
    process.exit(1);
  }

  const useGold = argv.includes("--use-gold");
  const resultPath = parseArg(argv, "--result");
  const dataDirArg = parseArg(argv, "--data-dir");

  const mode: "ciFixture" | "localGold" = useGold ? "localGold" : "ciFixture";
  const baseline = thresholds[mode];

  let retrieval: EvalRunResult["datasets"]["retrieval"];
  if (resultPath) {
    const raw = await fs.readFile(path.resolve(process.cwd(), resultPath), "utf8");
    const parsed = JSON.parse(raw) as EvalRunResult;
    retrieval = parsed.datasets.retrieval;
  } else {
    const dataDir = path.resolve(
      process.cwd(),
      dataDirArg ?? (useGold ? "evals/data" : "evals/fixtures")
    );
    retrieval = await runRetrievalEval(dataDir);
  }

  const gateResult = evaluateRetrievalGate({
    retrieval,
    baseline,
    maxDrop,
    mode,
  });
  printReport(gateResult, maxDrop);

  if (!gateResult.passed) {
    process.exit(1);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err: unknown) => {
    console.error("Retrieval eval gate error:", err);
    process.exit(1);
  });
}
