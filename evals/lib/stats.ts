import type { BootstrapInterval, MetricSummary } from "./types";

export const SMALL_SAMPLE_THRESHOLD = 20;

function mean(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

/** Returns 1 if at least one relevantId appears in the top k unique rankedIds, else 0. */
export function recallAtK(rankedIds: string[], relevantIds: string[], k: number): number {
  if (k <= 0 || relevantIds.length === 0) return 0;
  const relevant = new Set(relevantIds);
  const seen = new Set<string>();
  for (const id of rankedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (relevant.has(id)) return 1;
    if (seen.size >= k) break;
  }
  return 0;
}

/** Mean recall@k across queries, or null if queries is empty. */
export function meanRecallAtK(
  queries: Array<{ rankedIds: string[]; relevantIds: string[] }>,
  k: number,
): number | null {
  if (queries.length === 0) return null;
  return mean(queries.map((q) => recallAtK(q.rankedIds, q.relevantIds, k)));
}

/** Reciprocal rank of the first relevant item in rankedIds, or 0 if none found. */
export function reciprocalRank(rankedIds: string[], relevantIds: string[]): number {
  if (relevantIds.length === 0) return 0;
  const relevant = new Set(relevantIds);
  for (let i = 0; i < rankedIds.length; i++) {
    const id = rankedIds[i];
    if (id !== undefined && relevant.has(id)) return 1 / (i + 1);
  }
  return 0;
}

/** Mean reciprocal rank across queries, or null if queries is empty. */
export function mrr(
  queries: Array<{ rankedIds: string[]; relevantIds: string[] }>,
): number | null {
  if (queries.length === 0) return null;
  return mean(queries.map((q) => reciprocalRank(q.rankedIds, q.relevantIds)));
}

function averageRanks(values: number[]): number[] {
  const indexed = values.map((val, idx) => ({ val, idx }));
  indexed.sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    const current = indexed[i];
    if (!current) break;
    let j = i + 1;
    while (j < indexed.length) {
      const next = indexed[j];
      if (!next || next.val !== current.val) break;
      j++;
    }
    const avgRank = (i + 1 + j) / 2;
    for (let t = i; t < j; t++) {
      const entry = indexed[t];
      if (entry) ranks[entry.idx] = avgRank;
    }
    i = j;
  }
  return ranks;
}

/** Spearman rank correlation with average-rank tie handling; null on invalid or zero-variance inputs. */
export function spearmanCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const rx = averageRanks(xs);
  const ry = averageRanks(ys);
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < rx.length; i++) {
    const dx = (rx[i] ?? 0) - mx;
    const dy = (ry[i] ?? 0) - my;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return null;
  return Math.max(-1, Math.min(1, num / Math.sqrt(denX * denY)));
}

/** Mean absolute error between predicted and actual arrays, or null if empty or length-mismatched. */
export function meanAbsoluteError(predicted: number[], actual: number[]): number | null {
  if (predicted.length === 0 || predicted.length !== actual.length) return null;
  let total = 0;
  for (let i = 0; i < predicted.length; i++) {
    total += Math.abs((predicted[i] ?? 0) - (actual[i] ?? 0));
  }
  return total / predicted.length;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], p: number): number {
  const pos = p * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const loVal = sorted[lo] ?? 0;
  const hiVal = sorted[hi] ?? loVal;
  return lo === hi ? loVal : loVal + (hiVal - loVal) * (pos - lo);
}

/** Non-parametric bootstrap confidence interval for the mean when n >= SMALL_SAMPLE_THRESHOLD. */
export function bootstrapInterval(
  values: number[],
  options?: { resamples?: number; alpha?: number; seed?: number },
): BootstrapInterval | null {
  if (values.length < SMALL_SAMPLE_THRESHOLD) return null;
  const resamples = options?.resamples ?? 1000;
  const alpha = options?.alpha ?? 0.05;
  if (resamples <= 0 || alpha <= 0 || alpha >= 1) return null;

  const rng = mulberry32(options?.seed ?? 42);
  const n = values.length;
  const bootMeans: number[] = [];
  for (let b = 0; b < resamples; b++) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += values[Math.floor(rng() * n)] ?? 0;
    }
    bootMeans.push(sum / n);
  }
  bootMeans.sort((a, b) => a - b);

  return {
    mean: mean(values),
    lower: quantile(bootMeans, alpha / 2),
    upper: quantile(bootMeans, 1 - alpha / 2),
    n,
  };
}

/** Summarize a metric vector with sample count, small-sample flag, mean, and optional bootstrap 95% CI. */
export function summarizeValues(
  values: number[],
  options?: { rawNumerator?: number; rawDenominator?: number; seed?: number },
): MetricSummary {
  const n = values.length;
  const summary: MetricSummary = {
    n,
    smallSample: n < SMALL_SAMPLE_THRESHOLD,
    value: n === 0 ? null : mean(values),
    ci95: bootstrapInterval(
      values,
      options?.seed !== undefined ? { seed: options.seed } : undefined,
    ),
  };
  if (options?.rawNumerator !== undefined) summary.rawNumerator = options.rawNumerator;
  if (options?.rawDenominator !== undefined) summary.rawDenominator = options.rawDenominator;
  return summary;
}
