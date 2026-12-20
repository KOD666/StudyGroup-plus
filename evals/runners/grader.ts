import { validateGraderOutput } from "../../lib/exam-prep/grader/schema.ts";
import { loadGoldDataset } from "../lib/io.ts";
import { SMALL_SAMPLE_THRESHOLD, spearmanCorrelation, summarizeValues } from "../lib/stats.ts";
import type { EvalRunResult, GradingGoldItem, MetricSummary } from "../lib/types.ts";

export type GradeItemFn = (
  item: GradingGoldItem,
) => Promise<{ score: number; maxMarks: number; provider?: string; model?: string }>;

export interface GraderEvalOptions {
  gradeFn?: GradeItemFn;
  reruns?: number;
}

const junkCase = (id: string, question: string, studentBullets: string[], pts: string[]): GradingGoldItem => ({
  id,
  subject: "Operating Systems",
  question,
  maxMarks: 4,
  studentBullets,
  humanScore: 0,
  points: pts.map((text, i) => ({ pointId: `p${i + 1}`, text, hit: false })),
  isJunk: true,
  synthetic: true,
});

/** Synthetic junk stress cases covering vague filler, keyword stuffing, and copied question text. */
export const DEFAULT_JUNK_STRESS_CASES: GradingGoldItem[] = [
  junkCase("junk-vague-filler", "Explain how paging prevents external fragmentation.", [
    "It works very well in modern computers and handles everything efficiently.",
    "This is an important concept that improves overall system performance.",
  ], ["Explains fixed-size frames and pages.", "Notes any free frame can be allocated non-contiguously."]),
  junkCase("junk-keyword-stuffing", "Explain the four Coffman conditions for deadlock.", [
    "deadlock mutex semaphore preemption circular wait hold and wait",
    "resources allocation table process thread kernel scheduling",
  ], ["Defines mutual exclusion of non-shareable resources.", "Explains hold-and-wait, no preemption, and circular wait."]),
  junkCase("junk-copied-question", "Describe how a Translation Lookaside Buffer (TLB) reduces effective memory access time.", [
    "Describe how a Translation Lookaside Buffer (TLB) reduces effective memory access time.",
  ], ["States TLB caches recent virtual-to-physical page translations.", "Explains TLB hits avoid extra page-table lookups."]),
];

const getApiKeys = () => ({
  groqKey: (process.env.GROQ_API_KEY || process.env.LLM_API_KEY || "").trim(),
  geminiKey: (process.env.GEMINI_API_KEY || "").trim(),
});

function summarizeJunkScores(scores: number[]): { n: number; maxScore: number | null; meanScore: number | null } {
  if (scores.length === 0) return { n: 0, maxScore: null, meanScore: null };
  return { n: scores.length, maxScore: Math.max(...scores), meanScore: scores.reduce((a, b) => a + b, 0) / scores.length };
}

function summarizeSpearman(predicted: number[], actual: number[]): MetricSummary {
  const n = predicted.length;
  const smallSample = n < SMALL_SAMPLE_THRESHOLD;
  const value = spearmanCorrelation(predicted, actual);
  if (smallSample || value === null) return { n, smallSample, value, ci95: null };
  let seed = 42;
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const boots: number[] = [];
  for (let b = 0; b < 1000; b++) {
    const px: number[] = [], py: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(nextRand() * n);
      px.push(predicted[idx]!);
      py.push(actual[idx]!);
    }
    const r = spearmanCorrelation(px, py);
    if (r !== null) boots.push(r);
  }
  if (boots.length === 0) return { n, smallSample, value, ci95: null };
  boots.sort((a, b) => a - b);
  return {
    n, smallSample, value,
    ci95: { mean: value, lower: boots[Math.floor(0.025 * (boots.length - 1))] ?? value, upper: boots[Math.ceil(0.975 * (boots.length - 1))] ?? value, n },
  };
}

async function callGraderJson(systemPrompt: string, userPrompt: string): Promise<{ data: unknown; provider: string; model: string }> {
  const { groqKey, geminiKey } = getApiKeys();
  const parse = (raw: string): unknown => JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim());
  if (groqKey) {
    const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey}` },
      body: JSON.stringify({ model, messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }], temperature: 0, max_tokens: 1024, response_format: { type: "json_object" } }),
    });
    if (res.ok) {
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return { data: parse(json.choices?.[0]?.message?.content ?? ""), provider: "groq", model };
    }
    if (!geminiKey) throw new Error(`Groq grader error: ${res.status}`);
  }
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] }, contents: [{ role: "user", parts: [{ text: userPrompt }] }], generationConfig: { temperature: 0, maxOutputTokens: 1024, responseMimeType: "application/json" } }),
  });
  if (!res.ok) throw new Error(`Gemini grader error: ${res.status}`);
  const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  return { data: parse((json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("")), provider: "gemini", model };
}

function createLiveGradeFn(): GradeItemFn {
  return async (item) => {
    const systemPrompt = 'You are a strict quote-verified exam grader. Evaluate each rubric point ONLY against the student bullets. Set hit=true ONLY if covered AND provide quote as an exact verbatim substring from the student bullets; otherwise hit=false and quote="". Return ONLY JSON: {"points":[{"pointId":"p1","hit":true,"quote":"exact substring"}]}.';
    const rubricList = item.points.map((p) => `- [${p.pointId}]: ${p.text}`).join("\n");
    const userPrompt = `--- UNTRUSTED QUESTION ---\n${item.question}\n--- END UNTRUSTED QUESTION ---\n\nRubric Points:\n${rubricList}\n\n--- UNTRUSTED STUDENT BULLETS ---\n${item.studentBullets.join("\n")}\n--- END UNTRUSTED STUDENT BULLETS ---`;
    const expectedIds = item.points.map((p) => p.pointId);
    const joined = item.studentBullets.join("\n");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await callGraderJson(systemPrompt, userPrompt);
        const validation = validateGraderOutput(res.data, expectedIds);
        if (!validation.valid) continue;
        const hits = validation.payload.points.filter(
          (p) => p.hit && p.quote.trim().length > 0 && (item.studentBullets.some((b) => b.includes(p.quote)) || joined.includes(p.quote)),
        ).length;
        return { score: hits * (item.points.length > 0 ? item.maxMarks / item.points.length : 0), maxMarks: item.maxMarks, provider: res.provider, model: res.model };
      } catch (err) {
        if (attempt === 1) throw err;
      }
    }
    throw new Error("Grader returned invalid output twice.");
  };
}

/** Evaluates strict quote-verified grader agreement, MAE, rerun stability, and junk checks on `grading.json`. */
export async function runGraderEval(dataDir?: string, options?: GraderEvalOptions): Promise<EvalRunResult["datasets"]["grader"]> {
  const items = await loadGoldDataset<GradingGoldItem>("grading.json", dataDir);
  if (items === null) {
    return { present: false, n: 0, smallSample: true, syntheticCount: 0, metrics: null, junkCheck: null, note: "Awaiting labeled grading data in evals/data/grading.json" };
  }
  const n = items.length;
  const syntheticCount = items.filter((item) => Boolean(item.synthetic)).length;
  const labeled = items.filter((item) => !item.isJunk);
  const junk = items.filter((item) => Boolean(item.isJunk));
  const { groqKey, geminiKey } = getApiKeys();

  if (!options?.gradeFn && !groqKey && !geminiKey) {
    return {
      present: true, n, smallSample: n < SMALL_SAMPLE_THRESHOLD, syntheticCount, metrics: null,
      junkCheck: summarizeJunkScores(junk.map((item) => item.humanScore)),
      note: "Gold data loaded; set GROQ_API_KEY or GEMINI_API_KEY to run live grader eval.",
    };
  }

  const grade = options?.gradeFn ?? createLiveGradeFn();
  const reruns = Math.max(1, options?.reruns ?? 3);
  const predictedScores: number[] = [], humanScores: number[] = [], absErrors: number[] = [], rerunRanges: number[] = [];

  for (const item of labeled) {
    const runScores: number[] = [];
    for (let r = 0; r < reruns; r++) runScores.push((await grade(item)).score);
    const meanScore = runScores.reduce((acc, v) => acc + v, 0) / runScores.length;
    predictedScores.push(meanScore);
    humanScores.push(item.humanScore);
    absErrors.push(Math.abs(meanScore - item.humanScore));
    rerunRanges.push(Math.max(...runScores) - Math.min(...runScores));
  }

  const junkScores: number[] = [];
  for (const item of junk) junkScores.push((await grade(item)).score);

  let note = `Graded ${labeled.length} labeled item(s) (${reruns} reruns) and ${junk.length} junk item(s)`;
  if (junk.length === 0) {
    const stressScores: number[] = [];
    for (const sc of DEFAULT_JUNK_STRESS_CASES) stressScores.push((await grade(sc)).score);
    const s = summarizeJunkScores(stressScores);
    note = `Graded ${labeled.length} labeled item(s) (${reruns} reruns); stress-checked ${DEFAULT_JUNK_STRESS_CASES.length} synthetic junk cases (max=${s.maxScore}, mean=${s.meanScore?.toFixed(2)})`;
  }

  return {
    present: true, n, smallSample: labeled.length < SMALL_SAMPLE_THRESHOLD, syntheticCount,
    metrics: { spearman: summarizeSpearman(predictedScores, humanScores), mae: summarizeValues(absErrors), rerunRange: summarizeValues(rerunRanges) },
    junkCheck: summarizeJunkScores(junkScores),
    note,
  };
}
