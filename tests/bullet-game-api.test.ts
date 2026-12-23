import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type Table } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/exam-prep/grader/rubric", () => ({ buildRubricDraftPoints: vi.fn() }));
vi.mock("@/lib/exam-prep/grader/strict-grader", () => ({ gradeBulletAnswer: vi.fn() }));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/ratelimit";
import { AiRouterError } from "@/lib/ai/types";
import { buildRubricDraftPoints } from "@/lib/exam-prep/grader/rubric";
import { gradeBulletAnswer } from "@/lib/exam-prep/grader/strict-grader";
import { TAB_SWITCH_NOTICE, MIN_BULLET_LENGTH } from "@/lib/exam-prep/grader/constants";
import type { Asset, AssetChunk, ExamBulletAttempt, ExamChallenge, ExamRubric, ExamUniversityPreset, Group, Membership } from "@/models";
import { GET as presetsGet, POST as presetsPost, PATCH as presetsPatch, DELETE as presetsDelete } from "@/app/api/groups/[groupId]/exam-prep/presets/route";
import { GET as rubricsGet, POST as rubricsPost } from "@/app/api/groups/[groupId]/exam-prep/rubrics/route";
import { PATCH as rubricPatch, DELETE as rubricDelete } from "@/app/api/groups/[groupId]/exam-prep/rubrics/[rubricId]/route";
import { POST as startPost } from "@/app/api/groups/[groupId]/exam-prep/bullet-game/start/route";
import { POST as submitPost } from "@/app/api/groups/[groupId]/exam-prep/bullet-game/[attemptId]/submit/route";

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

const now = new Date(); let seq = 1; const nextId = (p: string) => `${p}-${seq++}`;
interface TestState {
  users: Array<{ id: string; clerkId: string }>; groups: Partial<Group>[]; memberships: Membership[];
  assets: Asset[]; chunks: AssetChunk[]; presets: ExamUniversityPreset[]; rubrics: ExamRubric[]; attempts: ExamBulletAttempt[];
  challenges?: ExamChallenge[];
}

function wireDb(state: TestState) {
  const filter = (t: Table, cond: unknown): unknown[] => {
    const n = getTableName(t); const s = strs(cond);
    if (n === "users") return state.users.filter((u) => s.includes(u.clerkId));
    if (n === "groups") return state.groups.filter((g) => !g.deletedAt && (!g.id || s.includes(g.id)));
    if (n === "memberships") return state.memberships.filter((m) => s.includes(m.userId) && s.includes(m.groupId));
    if (n === "assets") return state.assets.filter((a) => !a.deletedAt && (s.includes(a.id) || s.includes(a.groupId)));
    if (n === "asset_chunks") return state.chunks.filter((c) => s.includes(c.groupId) && s.includes(c.assetId));
    if (n === "exam_university_presets") return state.presets.filter((p) => s.includes(p.groupId) && (!s.some((x) => x.startsWith("pr-")) || s.includes(p.id)));
    if (n === "exam_rubrics") return state.rubrics.filter((r) => s.includes(r.groupId) && (!s.some((x) => x.startsWith("ru-")) || s.includes(r.id)));
    if (n === "exam_challenges") return (state.challenges ?? []).filter((c) => s.includes(c.groupId) && s.includes(c.rubricId));
    if (n === "exam_bullet_attempts") return state.attempts.filter((a) => s.includes(a.groupId) && s.includes(a.userId) && (!s.some((x) => x.startsWith("at-")) || s.includes(a.id)));
    return [];
  };
  const lists: Record<string, unknown[]> = { exam_university_presets: state.presets, exam_rubrics: state.rubrics, exam_bullet_attempts: state.attempts };
  vi.mocked(db.select).mockImplementation((() => ({ from: (t: Table) => { const chain = { innerJoin: () => chain, where: (c: unknown) => { const r = filter(t, c); return { limit: async (n: number) => r.slice(0, n), then: (fn: (v: unknown[]) => unknown) => Promise.resolve(r).then(fn) }; } }; return chain; } })) as never);
  vi.mocked(db.insert).mockImplementation(((t: Table) => ({ values: (v: Record<string, unknown> | Array<Record<string, unknown>>) => {
    const n = getTableName(t);
    const ins = (Array.isArray(v) ? v : [v]).map((row) => ({ id: nextId(n === "exam_university_presets" ? "pr" : n === "exam_rubrics" ? "ru" : "at"), createdAt: now, updatedAt: now, ...row }));
    lists[n]?.push(...ins);
    return { returning: async () => ins };
  } })) as never);
  vi.mocked(db.update).mockImplementation(((t: Table) => ({ set: (vals: Record<string, unknown>) => ({ where: (c: unknown) => {
    const m = filter(t, c) as Array<Record<string, unknown>>; m.forEach((row) => Object.assign(row, vals));
    return { returning: async () => m, then: (fn: (v: unknown[]) => unknown) => Promise.resolve(m).then(fn) };
  } }) })) as never);
  vi.mocked(db.delete).mockImplementation(((t: Table) => ({ where: async (c: unknown) => {
    const n = getTableName(t); const s = strs(c);
    if (n === "exam_university_presets") state.presets = state.presets.filter((p) => !(s.includes(p.id) && s.includes(p.groupId)));
    if (n === "exam_rubrics") state.rubrics = state.rubrics.filter((r) => !(s.includes(r.id) && s.includes(r.groupId)));
  } })) as never);
}

const mkState = (): TestState => ({
  users: [{ id: "u-owner", clerkId: "clerk-owner" }, { id: "u-taker", clerkId: "clerk-taker" }, { id: "u-other", clerkId: "clerk-other" }],
  groups: [{ id: "g1", creatorId: "u-owner", deletedAt: null }, { id: "g2", creatorId: "u-other", deletedAt: null }],
  memberships: [
    { id: "m1", userId: "u-owner", groupId: "g1", role: "creator", assetAccess: [], joinedAt: now },
    { id: "m2", userId: "u-taker", groupId: "g1", role: "member", assetAccess: [], joinedAt: now },
    { id: "m3", userId: "u-other", groupId: "g1", role: "member", assetAccess: [], joinedAt: now },
  ],
  assets: [
    { id: "asset-own", groupId: "g1", uploaderId: "u-owner", title: "OS.pdf", fileType: "pdf", sizeBytes: 100, r2Key: "r2/os", mimeType: "application/pdf", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
    { id: "asset-priv", groupId: "g2", uploaderId: "u-other", title: "Priv.md", fileType: "md", sizeBytes: 50, r2Key: "r2/p", mimeType: "text/markdown", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
  ],
  chunks: [{ id: "c1", assetId: "asset-own", groupId: "g1", title: "OS", section: "Deadlock", pageStart: 1, pageEnd: 1, chunkIndex: 0, content: "Coffman conditions: mutual exclusion, hold and wait, no preemption, circular wait.", tokenEstimate: 12, contentHash: "h1", embedding: null, createdAt: now, updatedAt: now }],
  presets: [], attempts: [],
  rubrics: [
    { id: "ru-pub", groupId: "g1", creatorId: "u-owner", sourceAssetId: null, presetId: null, questionText: "List 3 Coffman conditions.", sampleAnswer: "Mutual exclusion, hold and wait, circular wait.", points: [{ pointId: "p1", text: "Mutual exclusion", weight: 2 }, { pointId: "p2", text: "Hold and wait", weight: 2 }, { pointId: "p3", text: "Circular wait", weight: 2 }], maxMarks: 6, status: "published", createdAt: now, updatedAt: now },
    { id: "ru-draft", groupId: "g1", creatorId: "u-owner", sourceAssetId: null, presetId: null, questionText: "Hidden draft question.", sampleAnswer: "Secret draft answer.", points: [{ pointId: "d1", text: "Draft point", weight: 3 }], maxMarks: 3, status: "draft", createdAt: now, updatedAt: now },
  ],
});

const mkReq = (url: string, method = "GET", body?: unknown) => new NextRequest(url, { method, body: body !== undefined ? JSON.stringify(body) : undefined });
const p = (groupId: string, extra?: Record<string, string>) => ({ params: Promise.resolve({ groupId, ...extra }) as never });
const base = "http://localhost/api/groups/g1/exam-prep";

describe("Bullet Game, Rubrics & Presets API", () => {
  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); seq = 1; });

  it("manages university presets for group creator and blocks non-creators", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-taker" } as never);
    expect((await presetsPost(mkReq(`${base}/presets`, "POST", { name: "VTU", instructions: "Strict definitions" }), p("g1"))).status).toBe(403);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-owner" } as never);
    const created = await presetsPost(mkReq(`${base}/presets`, "POST", { name: "VTU", instructions: "Require key terms." }), p("g1"));
    expect(created.status).toBe(201);
    const { preset } = await created.json();
    expect((await presetsGet(mkReq(`${base}/presets`), p("g1"))).status).toBe(200);
    expect((await presetsPatch(mkReq(`${base}/presets`, "PATCH", { presetId: preset.id, name: "VTU 2025" }), p("g1"))).status).toBe(200);
    expect((await presetsDelete(mkReq(`${base}/presets?presetId=${preset.id}`, "DELETE"), p("g1"))).status).toBe(200);
  });

  it("GET /rubrics conceals points and sampleAnswer from non-creator takers and reveals to creator with ?includeDrafts=true", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-taker" } as never);
    const takerRes = await rubricsGet(mkReq(`${base}/rubrics?includeDrafts=true`), p("g1"));
    expect(takerRes.status).toBe(200);
    const takerBody = await takerRes.json();
    expect(takerBody.rubrics).toHaveLength(1);
    expect(takerBody.rubrics[0]).toMatchObject({ id: "ru-pub", pointCount: 3, maxMarks: 6, status: "published" });
    expect("points" in takerBody.rubrics[0]).toBe(false);
    expect("sampleAnswer" in takerBody.rubrics[0]).toBe(false);

    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-owner" } as never);
    const ownerRes = await rubricsGet(mkReq(`${base}/rubrics?includeDrafts=true`), p("g1"));
    const ownerBody = await ownerRes.json();
    expect(ownerBody.rubrics).toHaveLength(2);
    expect(ownerBody.rubrics[0].points).toHaveLength(3);
    expect(ownerBody.rubrics[0].sampleAnswer).toBeTruthy();
  });

  it("creates, updates (recomputing maxMarks), and deletes rubrics with asset access check", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-owner" } as never);
    expect((await rubricsPost(mkReq(`${base}/rubrics`, "POST", { questionText: "Explain?", assetId: "asset-priv" }), p("g1"))).status).toBe(403);
    vi.mocked(buildRubricDraftPoints).mockResolvedValueOnce({ points: [{ pointId: "p1", text: "Mutual exclusion", weight: 2 }], source: "deterministic" });
    const postRes = await rubricsPost(mkReq(`${base}/rubrics`, "POST", { questionText: "What prevents deadlock?", assetId: "asset-own", modelAnswerText: "Mutual exclusion prevents race." }), p("g1"));
    expect(postRes.status).toBe(201);
    const { rubric } = await postRes.json();
    const patchRes = await rubricPatch(mkReq(`${base}/rubrics/${rubric.id}`, "PATCH", { points: [{ pointId: "p1", text: "A", weight: 3 }, { pointId: "p2", text: "B", weight: 4 }], status: "published" }), p("g1", { rubricId: rubric.id }));
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).rubric.maxMarks).toBe(7);
    expect((await rubricDelete(mkReq(`${base}/rubrics/${rubric.id}`, "DELETE"), p("g1", { rubricId: rubric.id }))).status).toBe(200);
  });

  it("POST /bullet-game/start does NOT leak points or sampleAnswer", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-taker" } as never);
    const res = await startPost(mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "standard" }), p("g1"));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ rubricId: "ru-pub", mode: "3_bullets", intensity: "standard", inputMode: "typed", bulletCount: 3, minBulletLength: MIN_BULLET_LENGTH, timeLimitSeconds: 120, tabSwitchNotice: TAB_SWITCH_NOTICE });
    expect("points" in body).toBe(false);
    expect("sampleAnswer" in body).toBe(false);
  });

  it("POST /bullet-game/start supports inputMode 'dictated' (+15% time) and rejects invalid inputMode with 400", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-taker" } as never);

    const dictatedRes = await startPost(
      mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "standard", inputMode: "dictated" }),
      p("g1")
    );
    expect(dictatedRes.status).toBe(201);
    expect(await dictatedRes.json()).toMatchObject({ inputMode: "dictated", timeLimitSeconds: 138 });

    const invalidRes = await startPost(
      mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "standard", inputMode: "voice" }),
      p("g1")
    );
    expect(invalidRes.status).toBe(400);
    expect((await invalidRes.json()).error).toBe("Validation Error: inputMode must be 'typed' or 'dictated'");
  });

  it("POST /bullet-game/[attemptId]/submit validates bullets, deadlines, ownership, tabSwitchCount, and reveals results", async () => {
    const state = mkState(); wireDb(state);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-taker" } as never);
    const s1 = await (await startPost(mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "standard" }), p("g1"))).json();
    const validBullets = ["Mutual exclusion means one process holds a resource.", "Hold and wait holds one resource while waiting.", "Circular wait forms a closed chain of waiting processes."];
    const sub = (id: string, body: unknown) => submitPost(mkReq(`${base}/bullet-game/${id}/submit`, "POST", body), p("g1", { attemptId: id }));
    expect((await sub(s1.attemptId, { bullets: ["too short", validBullets[1], validBullets[2]] })).status).toBe(400);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-other" } as never);
    expect((await sub(s1.attemptId, { bullets: validBullets })).status).toBe(404);
    vi.mocked(gradeBulletAnswer).mockRejectedValueOnce(new AiRouterError("Rate limited", "RATE_LIMITED", 429));
    expect((await sub(s1.attemptId, { bullets: validBullets })).status).toBe(429);
    vi.mocked(gradeBulletAnswer).mockRejectedValueOnce(new Error("secret internal key xyz"));
    const errRes = await sub(s1.attemptId, { bullets: validBullets });
    expect(errRes.status).toBe(500);
    expect(JSON.stringify(await errRes.json())).not.toContain("secret internal key");
    const gradedPoints = [{ pointId: "p1", text: "Mutual exclusion", weight: 2, hit: true, quote: validBullets[0], verified: true }];
    vi.mocked(gradeBulletAnswer).mockResolvedValueOnce({ gradedPoints, score: 2, maxMarks: 6, provider: "groq", model: "llama" } as never);
    const okRes = await sub(s1.attemptId, { bullets: validBullets, tabSwitchCount: 2 });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({ attemptId: s1.attemptId, score: 2, maxMarks: 6, tabSwitchCount: 2, tabSwitchNotice: TAB_SWITCH_NOTICE, gradedPoints, sampleAnswer: "Mutual exclusion, hold and wait, circular wait.", provider: "groq", model: "llama" });
    expect((await sub(s1.attemptId, { bullets: validBullets })).status).toBe(409);
    const s2 = await (await startPost(mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "crunch" }), p("g1"))).json();
    state.attempts.find((a) => a.id === s2.attemptId)!.deadlineAt = new Date(Date.now() - 10_000);
    const expRes = await sub(s2.attemptId, { bullets: validBullets });
    expect(expRes.status).toBe(409);
    expect((await expRes.json()).error).toBe("Time limit expired on server.");
  });

  it("POST /bullet-game/start returns 409 when a peer challenge on the rubric is active or upcoming", async () => {
    const state = mkState();
    state.challenges = [{
      id: "ch-active",
      groupId: "g1",
      rubricId: "ru-pub",
      creatorId: "u-owner",
      title: "Live Challenge",
      mode: "3_bullets",
      intensity: "standard",
      startTime: new Date(Date.now() + 60_000),
      windowMinutes: 30,
      createdAt: now,
    }];
    wireDb(state);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-taker" } as never);
    const res = await startPost(mkReq(`${base}/bullet-game/start`, "POST", { rubricId: "ru-pub", mode: "3_bullets", intensity: "standard" }), p("g1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Solo play is paused while a peer challenge on this rubric is scheduled or active.");
  });
});
