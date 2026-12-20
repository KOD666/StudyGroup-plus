import type { EvalRunResult, MetricSummary } from "./types.ts";

export const EVAL_START_MARKER = "<!-- EVAL_RESULTS_START -->";
export const EVAL_END_MARKER = "<!-- EVAL_RESULTS_END -->";

const PERCENT_METRIC_PATTERN = /recall|coverage|accuracy|rate|traceable|correct|exact|within/i;
const MS_METRIC_PATTERN = /ms|time|latency/i;

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * Formats a MetricSummary while enforcing the small-sample honesty rule:
 * never emit percentages or confidence intervals when smallSample is true (n < 20).
 */
export function formatMetricSummary(
  summary: MetricSummary,
  options?: { asPercent?: boolean; unit?: string },
): string {
  const unitSuffix = options?.unit ? ` ${options.unit}` : "";

  if (summary.smallSample) {
    if (summary.rawNumerator !== undefined && summary.rawDenominator !== undefined) {
      return `${summary.rawNumerator}/${summary.rawDenominator} (n=${summary.n}, small sample)`;
    }
    if (summary.value !== null) {
      return `${summary.value.toFixed(3)}${unitSuffix} (n=${summary.n}, small sample)`;
    }
    return `n/a (n=${summary.n}, small sample)`;
  }

  if (summary.value === null) return `n/a (n=${summary.n})`;

  if (options?.asPercent) {
    const pct = `${(summary.value * 100).toFixed(1)}%`;
    if (!summary.ci95) return `${pct} (n=${summary.n})`;
    const lo = `${(summary.ci95.lower * 100).toFixed(1)}%`;
    const hi = `${(summary.ci95.upper * 100).toFixed(1)}%`;
    return `${pct} (95% CI [${lo}, ${hi}], n=${summary.n})`;
  }

  const val = `${summary.value.toFixed(3)}${unitSuffix}`;
  if (!summary.ci95) return `${val} (n=${summary.n})`;
  return `${val} (95% CI [${summary.ci95.lower.toFixed(3)}, ${summary.ci95.upper.toFixed(3)}], n=${summary.n})`;
}

function metricOptionsForKey(key: string): { asPercent?: boolean; unit?: string } {
  if (PERCENT_METRIC_PATTERN.test(key)) return { asPercent: true };
  if (MS_METRIC_PATTERN.test(key)) return { unit: "ms" };
  return {};
}

function formatMetricMap(metrics: Record<string, MetricSummary> | null): string {
  if (!metrics) return "—";
  const entries = Object.entries(metrics);
  if (entries.length === 0) return "—";
  return entries
    .map(([key, summary]) => `${key}: ${formatMetricSummary(summary, metricOptionsForKey(key))}`)
    .join("; ");
}

interface DatasetRowInput {
  label: string;
  present: boolean;
  n: number;
  smallSample: boolean;
  syntheticCount: number;
  metrics: Record<string, MetricSummary> | null;
  baselineText: string;
  extraMetricsText?: string;
  note?: string;
}

function formatDatasetRow(row: DatasetRowInput): string {
  if (!row.present) {
    const note = row.note
      ? `Not yet run (awaiting labeled data) — ${row.note}`
      : "Not yet run (awaiting labeled data)";
    return `| ${row.label} | ${escapeCell(note)} | ${row.n} | ${row.smallSample ? "yes" : "no"} | — | — |`;
  }

  const statusParts = ["Evaluated"];
  if (row.syntheticCount > 0) statusParts.push(`${row.syntheticCount} synthetic`);
  if (row.note) statusParts.push(row.note);

  const metricParts = [formatMetricMap(row.metrics)];
  if (row.extraMetricsText) metricParts.push(row.extraMetricsText);
  const metricsText = metricParts.filter((p) => p && p !== "—").join("; ") || "—";

  return `| ${row.label} | ${escapeCell(statusParts.join(" — "))} | ${row.n} | ${row.smallSample ? "yes" : "no"} | ${escapeCell(metricsText)} | ${escapeCell(row.baselineText)} |`;
}

/**
 * Renders the Measured Evaluation Results Markdown section wrapped in HTML markers.
 */
export function renderEvalMarkdown(result: EvalRunResult, resultFilename: string): string {
  const { retrieval, blueprint, grader, acronyms } = result.datasets;
  const blueprintBaseline = blueprint.baselines
    ? `randomTopics: ${formatMetricMap(blueprint.baselines.randomTopics)}; frequencyCount: ${formatMetricMap(blueprint.baselines.frequencyCount)}`
    : "—";
  const junk = grader.junkCheck;
  const junkText =
    junk && junk.n > 0
      ? `junkCheck: n=${junk.n}, maxScore=${junk.maxScore ?? "n/a"}, meanScore=${junk.meanScore !== null ? junk.meanScore.toFixed(3) : "n/a"}`
      : undefined;

  const rows = [
    formatDatasetRow({ label: "Retrieval", ...retrieval, baselineText: formatMetricMap(retrieval.baseline) }),
    formatDatasetRow({ label: "Pass Blueprint", ...blueprint, baselineText: blueprintBaseline }),
    formatDatasetRow({ label: "Bullet Grader", ...grader, baselineText: "—", extraMetricsText: junkText }),
    formatDatasetRow({ label: "Acronym Spot-Check", ...acronyms, baselineText: "—" }),
  ];

  const lines = [
    EVAL_START_MARKER,
    "## Measured Evaluation Results",
    "",
    `Source: \`evals/results/${resultFilename}\` · Commit: \`${result.commit}\` · Branch: \`${result.branch}\` · Generated (UTC): \`${result.generatedAt}\``,
    "",
    "| Dataset | Status / Note | Sample Size (n) | Small Sample | Measured Metrics | Baselines |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ];

  if (result.benchmarks) {
    const b = result.benchmarks;
    const benchRows: Array<[string, string | number]> = [
      ["sourceAssetTitle", escapeCell(b.sourceAssetTitle)],
      ["pageCount", b.pageCount],
      ["chunkCount", b.chunkCount],
      ["indexTimeMs", b.indexTimeMs],
      ["searchTimeMsMedian", b.searchTimeMsMedian],
      ["heapUsedBytes", b.heapUsedBytes],
      ["neonStoredBytes", b.neonStoredBytes ?? "n/a"],
      ["tokensPerGroqCallAvg", b.tokensPerGroqCallAvg ?? "n/a"],
    ];
    lines.push(
      "",
      "### Measured 355-Page Benchmark",
      "",
      "| Metric | Measured Value |",
      "| --- | --- |",
      ...benchRows.map(([k, v]) => `| ${k} | ${v} |`),
    );
  }

  lines.push(EVAL_END_MARKER);
  return lines.join("\n");
}

/**
 * Inserts or idempotently replaces the Measured Evaluation Results block in README.md.
 */
export function updateReadmeWithEval(
  readmeContent: string,
  result: EvalRunResult,
  resultFilename: string,
): string {
  const block = renderEvalMarkdown(result, resultFilename);
  const startIdx = readmeContent.indexOf(EVAL_START_MARKER);
  const endIdx = readmeContent.indexOf(EVAL_END_MARKER);

  if (startIdx !== -1 && endIdx > startIdx) {
    return `${readmeContent.slice(0, startIdx)}${block}${readmeContent.slice(endIdx + EVAL_END_MARKER.length)}`;
  }

  const licenseMatch = /^## License\b/m.exec(readmeContent);
  if (licenseMatch && licenseMatch.index !== undefined) {
    const before = readmeContent.slice(0, licenseMatch.index).replace(/\s+$/, "");
    return `${before}\n\n${block}\n\n${readmeContent.slice(licenseMatch.index)}`;
  }

  const trimmed = readmeContent.replace(/\s+$/, "");
  return trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
}
