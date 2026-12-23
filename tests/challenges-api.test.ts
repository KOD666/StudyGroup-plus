import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { getTableName, type Table } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/exam-prep/grader/strict-grader", () => ({ gradeBulletAnswer: vi.fn() }));
vi.mock("@/lib/exam-prep/challenges/daily-cap", () => ({
  consumeLoungeAiDailyQuota: vi.fn(),
  dailyCapExceededResponse: vi.fn((limit: number) =>
    NextResponse.json({ error: `Daily AI cap (${limit}) exceeded` }, { status: 429 })
  ),
}));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/ratelimit";
import { gradeBulletAnswer } from "@/lib/exam-prep/grader/strict-grader";
import { consumeLoungeAiDailyQuota } from "@/lib/exam-prep/challenges/daily-cap";
import type { ExamChallenge, ExamChallengeAttempt, ExamRubric, Group, Membership } from "@/models";
import { GET as listChallenges, POST as createChallenge } from "@/app/api/groups/[groupId]/exam-prep/challenges/route";
import { POST as startChallenge } from "@/app/api/groups/[groupId]/exam-prep/challenges/[challengeId]/start/route";
import { POST as submitChallenge } from "@/app/api/groups/[groupId]/exam-prep/challenges/[challengeId]/submit/route";
import { GET as getLeaderboard } from "@/app/api/groups/[groupId]/exam-prep/challenges/[challengeId]/leaderboard/route";

function strs(node: unknown, seen = new Set<unknown>()): string[] {
  if (!node || typeof node !== "object" || seen.has(node)) return [];
  seen.add(node);
  const out: string[] = [];
  const val = (node as { value?: unknown }).value;
  if (typeof val === "string") out.push(val);
  else if (Array.isArray(val)) val.forEach((v) => typeof v === "string" && out.push(v));
  for (const k of Object.getOwnPropertyNames(node)) {
    if (k !== "table" && k !== "columns") { try { out.push(...strs((node as Record<string, unknown>)[k], seen)); } catch {} }
  }
  return out;
}

const now = new Date();
let seq = 1;
const nextId = (p: string) => `${p}-${seq++}`;
interface State {
  users: Array<{ id: string; clerkId: string; name: string }>; groups: Partial<Group>[];
  memberships: Membership[]; rubrics: ExamRubric[]; challenges: ExamChallenge[]; attempts: ExamChallengeAttempt[];
}

function wireDb(state: State) {
  const filter = (t: Table, cond: unknown): unknown[] => {
    const n = getTableName(t); const s = strs(cond);
    if (n === "users") return state.users.filter((u) => s.includes(u.clerkId));
    if (n === "groups") return state.groups.filter((g) => !g.deletedAt && (!g.id || s.includes(g.id)));
    if (n === "memberships") return state.memberships.filter((m) => s.includes(m.userId) && s.includes(m.groupId));
    if (n === "exam_rubrics") return state.rubrics.filter((r) => s.includes(r.groupId) && (!s.some((x) => x.startsWith("ru-")) || s.includes(r.id)));
    if (n === "exam_challenges") return state.challenges.filter((c) => s.includes(c.groupId) && (!s.some((x) => x.startsWith("ch-")) || s.includes(c.id)));
    if (n === "exam_challenge_attempts") return state.attempts.filter((a) => (!s.some((x) => x.startsWith("g")) || s.includes(a.groupId)) && (!s.some((x) => x.startsWith("ch-")) || s.includes(a.challengeId)) && (!s.some((x) => x.startsWith("u-")) || s.includes(a.userId)));
    return [];
  };
  const project = (t: Table, rows: unknown[]) => {
    if (getTableName(t) === "exam_challenges") return (rows as ExamChallenge[]).map((c) => ({ ...c, questionText: state.rubrics.find((x) => x.id === c.rubricId)?.questionText ?? "", maxMarks: state.rubrics.find((x) => x.id === c.rubricId)?.maxMarks ?? 0 }));
    if (getTableName(t) === "exam_challenge_attempts") return (rows as ExamChallengeAttempt[]).map((a) => ({ ...a, attemptId: a.id, userName: state.users.find((x) => x.id === a.userId)?.name ?? "User" }));
    return rows;
  };
  vi.mocked(db.select).mockImplementation((() => ({
    from: (t: Table) => {
      const chain = (rows: unknown[]) => ({
        innerJoin: () => chain(rows), leftJoin: () => chain(rows),
        where: (c: unknown) => { const r = project(t, filter(t, c)); return { limit: async (n: number) => r.slice(0, n), orderBy: async () => r, then: (fn: (v: unknown[]) => unknown) => Promise.resolve(r).then(fn) }; },
      });
      return chain([]);
    },
  })) as never);
  vi.mocked(db.insert).mockImplementation(((t: Table) => ({ values: (v: Record<string, unknown> | Array<Record<string, unknown>>) => {
    const n = getTableName(t);
    const ins = (Array.isArray(v) ? v : [v]).map((row) => ({ id: nextId(n === "exam_challenges" ? "ch" : "ca"), createdAt: now, ...row }));
    if (n === "exam_challenges") state.challenges.push(...(ins as ExamChallenge[]));
    if (n === "exam_challenge_attempts") state.attempts.push(...(ins as ExamChallengeAttempt[]));
    return { returning: async () => ins };
  } })) as never);
  vi.mocked(db.update).mockImplementation(((t: Table) => ({ set: (vals: Record<string, unknown>) => ({ where: (c: unknown) => {
    const m = filter(t, c) as Array<Record<string, unknown>>; m.forEach((row) => Object.assign(row, vals));
    return { returning: async () => m, then: (fn: (v: unknown[]) => unknown) => Promise.resolve(m).then(fn) };
  } }) })) as never);
}

const mkState = (): State => ({
  users: [{ id: "u-owner", clerkId: "clerk-owner", name: "Owner" }, { id: "u-peer", clerkId: "clerk-peer", name: "Peer" }, { id: "u-out", clerkId: "clerk-out", name: "Outsider" }],
  groups: [{ id: "g1", creatorId: "u-owner", deletedAt: null }, { id: "g2", creatorId: "u-out", deletedAt: null }],
  memberships: [
    { id: "m1", userId: "u-owner", groupId: "g1", role: "creator", assetAccess: [], joinedAt: now },
    { id: "m2", userId: "u-peer", groupId: "g1", role: "member", assetAccess: [], joinedAt: now },
    { id: "m3", userId: "u-out", groupId: "g2", role: "creator", assetAccess: [], joinedAt: now },
  ],
  rubrics: [
    { id: "ru-pub", groupId: "g1", creatorId: "u-owner", sourceAssetId: null, presetId: null, questionText: "Explain CAP theorem.", sampleAnswer: "Consistency, Availability, Partition tolerance.", points: [{ pointId: "p1", text: "Partition tolerance", weight: 2 }], maxMarks: 2, status: "published", createdAt: now, updatedAt: now },
    { id: "ru-g2", groupId: "g2", creatorId: "u-out", sourceAssetId: null, presetId: null, questionText: "Other lounge?", sampleAnswer: "Secret", points: [{ pointId: "p1", text: "Other", weight: 2 }], maxMarks: 2, status: "published", createdAt: now, updatedAt: now },
  ],
  challenges: [
    { id: "ch-open", groupId: "g1", rubricId: "ru-pub", creatorId: "u-owner", title: "Live CAP", mode: "3_bullets", intensity: "standard", startTime: new Date(Date.now() - 60_000), windowMinutes: 30, createdAt: now },
    { id: "ch-closed", groupId: "g1", rubricId: "ru-pub", creatorId: "u-owner", title: "Past CAP", mode: "3_bullets", intensity: "standard", startTime: new Date(Date.now() - 120 * 60_000), windowMinutes: 30, createdAt: now },
    { id: "ch-other", groupId: "g2", rubricId: "ru-g2", creatorId: "u-out", title: "G2 Only", mode: "3_bullets", intensity: "standard", startTime: new Date(Date.now() - 60_000), windowMinutes: 30, createdAt: now },
  ],
  attempts: [],
});

const req = (u: string, m = "GET", b?: unknown) => new NextRequest(u, { method: m, body: b !== undefined ? JSON.stringify(b) : undefined });
const p = (groupId: string, challengeId?: string) => ({ params: Promise.resolve(challengeId ? { groupId, challengeId } : { groupId }) as never });
const base = "http://localhost/api/groups/g1/exam-prep/challenges";
const validBullets = ["Partition tolerance keeps cluster running across splits.", "Consistency guarantees every read sees recent write.", "Availability ensures every non-failing node responds."];

describe("Peer Challenges API", () => {
  beforeEach(() => {
    vi.clearAllMocks(); resetRateLimits(); seq = 1;
    vi.mocked(consumeLoungeAiDailyQuota).mockResolvedValue({ allowed: true, remaining: 19, limit: 20, usageDate: "2026-12-20" });
    vi.mocked(gradeBulletAnswer).mockResolvedValue({ gradedPoints: [{ pointId: "p1", text: "Partition tolerance", weight: 2, hit: true, quote: validBullets[0], verified: true }], score: 2, maxMarks: 2, provider: "groq", model: "llama", retriesUsed: 0, usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } } as never);
  });

  it("enforces 401/403 non-member guards, creator-only POST, and 404 cross-lounge IDOR", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as never);
    expect((await listChallenges(req(base), p("g1"))).status).toBe(401);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-out" } as never);
    expect((await listChallenges(req(base), p("g1"))).status).toBe(403);
    expect((await startChallenge(req(`${base}/ch-open/start`, "POST"), p("g1", "ch-open"))).status).toBe(403);
    expect((await getLeaderboard(req(`${base}/ch-open/leaderboard`), p("g1", "ch-open"))).status).toBe(403);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-peer" } as never);
    expect((await createChallenge(req(base, "POST", { rubricId: "ru-pub", title: "No", mode: "3_bullets", intensity: "standard", startTime: new Date().toISOString(), windowMinutes: 15 }), p("g1"))).status).toBe(403);
    expect((await startChallenge(req(`${base}/ch-other/start`, "POST"), p("g1", "ch-other"))).status).toBe(404);
    expect((await submitChallenge(req(`${base}/ch-other/submit`, "POST", { bullets: validBullets }), p("g1", "ch-other"))).status).toBe(404);
    expect((await getLeaderboard(req(`${base}/ch-other/leaderboard`), p("g1", "ch-other"))).status).toBe(404);
  });

  it("enforces open window, 1-attempt-only after submit, and pre-close concealment vs post-close reveal", async () => {
    const state = mkState(); wireDb(state);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-owner" } as never);
    expect((await createChallenge(req(base, "POST", { rubricId: "ru-pub", title: "Scheduled", mode: "3_bullets", intensity: "standard", startTime: new Date().toISOString(), windowMinutes: 20 }), p("g1"))).status).toBe(201);

    vi.mocked(auth).mockResolvedValue({ userId: "clerk-peer" } as never);
    expect((await startChallenge(req(`${base}/ch-closed/start`, "POST"), p("g1", "ch-closed"))).status).toBe(409);

    const startRes = await startChallenge(req(`${base}/ch-open/start`, "POST"), p("g1", "ch-open"));
    expect(startRes.status).toBe(201);
    const started = await startRes.json();
    expect("points" in started).toBe(false);
    expect("sampleAnswer" in started).toBe(false);

    const subRes = await submitChallenge(req(`${base}/ch-open/submit`, "POST", { bullets: validBullets, tabSwitchCount: 1 }), p("g1", "ch-open"));
    expect(subRes.status).toBe(200);
    const subBody = await subRes.json();
    expect(subBody).toMatchObject({ submitted: true, resultsRevealed: false, tabSwitchCount: 1 });
    expect("score" in subBody).toBe(false);
    expect("gradedPoints" in subBody).toBe(false);
    expect("sampleAnswer" in subBody).toBe(false);

    expect((await startChallenge(req(`${base}/ch-open/start`, "POST"), p("g1", "ch-open"))).status).toBe(409);
    const listPre = await (await listChallenges(req(base), p("g1"))).json();
    expect(listPre.challenges.find((c: { id: string }) => c.id === "ch-open")?.score).toBeNull();

    const lbPre = await (await getLeaderboard(req(`${base}/ch-open/leaderboard`), p("g1", "ch-open"))).json();
    expect(lbPre.resultsRevealed).toBe(false);
    expect(lbPre.leaderboard[0].score).toBeNull();
    expect("gradedPoints" in lbPre).toBe(false);
    expect("sampleAnswer" in lbPre).toBe(false);

    state.challenges[0]!.startTime = new Date(Date.now() - 120 * 60_000);
    const lbPost = await (await getLeaderboard(req(`${base}/ch-open/leaderboard`), p("g1", "ch-open"))).json();
    expect(lbPost.resultsRevealed).toBe(true);
    expect(lbPost.leaderboard[0].score).toBe(2);
    expect(lbPost.gradedPoints).toHaveLength(1);
    expect(lbPost.sampleAnswer).toContain("Consistency");
  });

  it("enforces lounge daily AI cap with 429 on submit", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-peer" } as never);
    expect((await startChallenge(req(`${base}/ch-open/start`, "POST"), p("g1", "ch-open"))).status).toBe(201);
    vi.mocked(consumeLoungeAiDailyQuota).mockResolvedValueOnce({ allowed: false, remaining: 0, limit: 20, usageDate: "2026-12-20" });
    const res = await submitChallenge(req(`${base}/ch-open/submit`, "POST", { bullets: validBullets }), p("g1", "ch-open"));
    expect(res.status).toBe(429);
    expect(gradeBulletAnswer).not.toHaveBeenCalled();
  });
});
