import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type Table } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/r2", () => ({ getR2Blob: vi.fn() }));
vi.mock("@/lib/ocr/extract-text", () => ({ extractPdfTextWithOcr: vi.fn() }));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getR2Blob } from "@/lib/r2";
import { extractPdfTextWithOcr } from "@/lib/ocr/extract-text";
import { resetRateLimits } from "@/lib/ratelimit";
import type { Asset, AssetChunk, ExamBlueprint, ExamPaper, ExamPaperQuestion, Group, Membership } from "@/models";
import { GET as listGet, POST as createPost } from "@/app/api/groups/[groupId]/exam-prep/blueprint/route";
import { GET as detailGet, DELETE as detailDelete } from "@/app/api/groups/[groupId]/exam-prep/blueprint/[blueprintId]/route";

function strs(node: unknown, seen = new Set<unknown>()): string[] {
  if (!node || typeof node !== "object" || seen.has(node)) return [];
  seen.add(node);
  const out: string[] = [];
  const val = (node as { value?: unknown }).value;
  if (typeof val === "string") out.push(val);
  else if (Array.isArray(val)) val.forEach((v) => typeof v === "string" && out.push(v));
  for (const k of Object.getOwnPropertyNames(node)) {
    if (k === "table" || k === "columns") continue;
    try { out.push(...strs((node as Record<string, unknown>)[k], seen)); } catch {}
  }
  return out;
}

const now = new Date();
let seq = 1;
const nextId = (p: string) => `${p}-${seq++}`;

function wireDb(state: {
  groups: Partial<Group>[]; memberships: Membership[]; assets: Asset[]; chunks: AssetChunk[];
  blueprints: ExamBlueprint[]; papers: ExamPaper[]; questions: ExamPaperQuestion[];
  users: Array<{ id: string; clerkId: string }>;
}) {
  const filter = (t: Table, cond: unknown): unknown[] => {
    const name = getTableName(t);
    const s = strs(cond);
    if (name === "users") return state.users.filter((u) => s.includes(u.clerkId));
    if (name === "groups") return state.groups.filter((g) => !g.deletedAt && (!g.id || s.includes(g.id)));
    if (name === "memberships") return state.memberships.filter((m) => s.includes(m.userId) && s.includes(m.groupId));
    if (name === "assets") return state.assets.filter((a) => !a.deletedAt && (s.includes(a.id) || s.includes(a.groupId)));
    if (name === "asset_chunks") return state.chunks.filter((c) => s.includes(c.groupId) && s.includes(c.assetId));
    if (name === "exam_blueprints") return state.blueprints.filter((b) => s.includes(b.groupId) && (!s.some((x) => x.startsWith("bp-")) && !s.some((x) => x.startsWith("ex-")) || s.includes(b.id)));
    if (name === "exam_papers") return state.papers.filter((p) => s.includes(p.groupId) || s.includes(p.blueprintId));
    if (name === "exam_paper_questions") return state.questions.filter((q) => s.includes(q.blueprintId));
    return [];
  };
  vi.mocked(db.select).mockImplementation((() => ({
    from: (t: Table) => {
      const chain = {
        innerJoin: () => chain,
        where: (c: unknown) => {
          const rows = filter(t, c);
          return { limit: async (n: number) => rows.slice(0, n), then: (fn: (v: unknown[]) => unknown) => Promise.resolve(rows).then(fn) };
        },
      };
      return chain;
    },
  })) as never);
  vi.mocked(db.insert).mockImplementation(((t: Table) => ({
    values: (v: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const arr = Array.isArray(v) ? v : [v];
      const name = getTableName(t);
      const inserted = arr.map((row) => ({ id: nextId(name.slice(0, 2)), createdAt: now, updatedAt: now, ...row }));
      if (name === "exam_blueprints") state.blueprints.push(...(inserted as unknown as ExamBlueprint[]));
      if (name === "exam_papers") state.papers.push(...(inserted as unknown as ExamPaper[]));
      if (name === "exam_paper_questions") state.questions.push(...(inserted as unknown as ExamPaperQuestion[]));
      return { returning: async () => inserted };
    },
  })) as never);
  vi.mocked(db.update).mockImplementation((() => ({ set: () => ({ where: async () => [] }) })) as never);
  vi.mocked(db.delete).mockImplementation(((t: Table) => ({
    where: async (c: unknown) => {
      if (getTableName(t) === "exam_blueprints") {
        const s = strs(c);
        state.blueprints = state.blueprints.filter((b) => !(s.includes(b.id) && s.includes(b.groupId)));
      }
    },
  })) as never);
}

const mkState = () => ({
  users: [
    { id: "u-a", clerkId: "clerk-a" }, { id: "u-b", clerkId: "clerk-b" },
    { id: "u-c", clerkId: "clerk-c" }, { id: "u-out", clerkId: "clerk-out" },
  ],
  groups: [{ id: "g1", creatorId: "u-c", deletedAt: null }, { id: "g2", creatorId: "u-out", deletedAt: null }],
  memberships: [
    { id: "m1", userId: "u-c", groupId: "g1", role: "creator" as const, assetAccess: [], joinedAt: now },
    { id: "m2", userId: "u-a", groupId: "g1", role: "member" as const, assetAccess: [], joinedAt: now },
    { id: "m3", userId: "u-b", groupId: "g1", role: "member" as const, assetAccess: [], joinedAt: now },
  ],
  assets: [
    { id: "asset-a-own", groupId: "g1", uploaderId: "u-a", title: "A PYQ.pdf", fileType: "pdf", sizeBytes: 120, r2Key: "r2/a.pdf", mimeType: "application/pdf", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
    { id: "asset-b-private", groupId: "g1", uploaderId: "u-b", title: "B Secret.md", fileType: "md", sizeBytes: 50, r2Key: "r2/b.md", mimeType: "text/markdown", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
  ],
  chunks: [
    { id: "ch-a", assetId: "asset-a-own", groupId: "g1", title: "A Notes", section: "TCP Congestion", pageStart: 2, pageEnd: 2, chunkIndex: 0, content: "TCP congestion control AIMD slow start.", tokenEstimate: 8, contentHash: "h1", embedding: null, createdAt: now, updatedAt: now },
    { id: "ch-b", assetId: "asset-b-private", groupId: "g1", title: "B Secret", section: "B+Tree Indexing", pageStart: 1, pageEnd: 1, chunkIndex: 0, content: "Secret B+Tree indexing notes.", tokenEstimate: 6, contentHash: "h2", embedding: null, createdAt: now, updatedAt: now },
  ],
  blueprints: [{ id: "bp-g2", groupId: "g2", creatorId: "u-out", subject: "DB", title: "Other Lounge", passMark: 40, createdAt: now, updatedAt: now }],
  papers: [] as ExamPaper[],
  questions: [] as ExamPaperQuestion[],
});

const mkReq = (url: string, method = "GET", body?: unknown) =>
  new NextRequest(url, { method, body: body ? JSON.stringify(body) : undefined });

describe("Pass Blueprint API endpoints", () => {
  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); seq = 1; });

  it("returns 401 when unauthenticated and 403 for non-members", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as never);
    expect((await listGet(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint"), { params: Promise.resolve({ groupId: "g1" }) })).status).toBe(401);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-out" } as never);
    expect((await createPost(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", { subject: "CN", papers: [{ rawText: "Q1. TCP [10]" }] }), { params: Promise.resolve({ groupId: "g1" }) })).status).toBe(403);
  });

  it("returns 403 for private assetId and 404 for cross-lounge blueprintId", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-a" } as never);
    expect((await createPost(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", { subject: "CN", papers: [{ assetId: "asset-b-private" }] }), { params: Promise.resolve({ groupId: "g1" }) })).status).toBe(403);
    expect((await createPost(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", { blueprintId: "bp-g2", papers: [{ rawText: "Q1. SQL [10]" }] }), { params: Promise.resolve({ groupId: "g1" }) })).status).toBe(404);
    expect((await detailGet(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint/bp-g2"), { params: Promise.resolve({ groupId: "g1", blueprintId: "bp-g2" }) })).status).toBe(404);
    expect((await detailDelete(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint/bp-g2", "DELETE"), { params: Promise.resolve({ groupId: "g1", blueprintId: "bp-g2" }) })).status).toBe(404);
  });

  it("creates blueprint (201), scopes GET ?passMark=30 with disclaimer, enforces DELETE auth, and masks 500s", async () => {
    wireDb(mkState());
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-a" } as never);
    vi.mocked(getR2Blob).mockResolvedValueOnce({ buffer: Buffer.from("pdf") });
    vi.mocked(extractPdfTextWithOcr).mockResolvedValueOnce({
      numPages: 1, ocrPagesCount: 0, pages: [{ pageNumber: 1, text: "Q1. Explain TCP congestion control [15]", source: "pdf-text" }],
      fullText: "2023 Midsem\nQ1. Explain TCP congestion control [15]",
    });

    const res201 = await createPost(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", {
      subject: "Networks", title: "CN Finals", passMark: 40,
      papers: [
        { paperTitle: "2024", year: 2024, rawText: "1. Explain TCP congestion control [20]\n2. Explain B+Tree indexing [12]" },
        { assetId: "asset-a-own", year: 2023 },
      ],
    }), { params: Promise.resolve({ groupId: "g1" }) });
    expect(res201.status).toBe(201);
    const created = await res201.json();
    expect(created.blueprint.paperCount).toBe(2);
    expect(created.blueprint.papers[0].totalMarks).toBe(32);
    expect(created.blueprint.papers[1].totalMarks).toBe(15);

    const listRes = await listGet(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint"), { params: Promise.resolve({ groupId: "g1" }) });
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).blueprints).toHaveLength(1);

    const detailRes = await detailGet(mkReq(`http://localhost/api/groups/g1/exam-prep/blueprint/${created.blueprint.id}?passMark=30`), { params: Promise.resolve({ groupId: "g1", blueprintId: created.blueprint.id }) });
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.minPassPlan.passMark).toBe(30);
    expect(detail.minPassPlan.disclaimer).toBe("based on past papers, not a guarantee");
    expect(detail.rankedTopics.every((t: { noteLinks: Array<{ assetId: string }> }) => t.noteLinks.every((l) => l.assetId === "asset-a-own"))).toBe(true);

    // Another member without access to asset-a-own should see sourceAssetId redacted to null
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-b" } as never);
    const bListRes = await listGet(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint"), { params: Promise.resolve({ groupId: "g1" }) });
    expect(bListRes.status).toBe(200);
    const bList = await bListRes.json();
    expect(bList.blueprints[0].papers.every((p: { sourceAssetId: string | null }) => p.sourceAssetId === null)).toBe(true);

    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-b" } as never);
    expect((await detailDelete(mkReq(`http://localhost/api/groups/g1/exam-prep/blueprint/${created.blueprint.id}`, "DELETE"), { params: Promise.resolve({ groupId: "g1", blueprintId: created.blueprint.id }) })).status).toBe(403);
    expect((await detailDelete(mkReq(`http://localhost/api/groups/g1/exam-prep/blueprint/${created.blueprint.id}`, "DELETE"), { params: Promise.resolve({ groupId: "g1", blueprintId: created.blueprint.id }) })).status).toBe(200);

    vi.mocked(db.select).mockImplementationOnce(() => ({ from: () => ({ where: () => ({ limit: async () => [{ id: "u-a", clerkId: "clerk-a" }] }) }) }) as never)
      .mockImplementationOnce(() => { throw new Error("secret db crash"); });
    const errRes = await listGet(mkReq("http://localhost/api/groups/g1/exam-prep/blueprint"), { params: Promise.resolve({ groupId: "g1" }) });
    expect(errRes.status).toBe(500);
    expect(JSON.stringify(await errRes.json())).not.toContain("secret db crash");
  });

  it("redacts restricted sourceAssetId on POST and forbids non-creator passMark overwrite (S9-4)", async () => {
    const state = mkState();
    wireDb(state);
    vi.mocked(auth).mockResolvedValue({ userId: "clerk-a" } as never);
    vi.mocked(getR2Blob).mockResolvedValueOnce({ buffer: Buffer.from("pdf") });
    vi.mocked(extractPdfTextWithOcr).mockResolvedValueOnce({
      numPages: 1,
      ocrPagesCount: 0,
      pages: [{ pageNumber: 1, text: "Q1. Explain TCP congestion control [15]", source: "pdf-text" }],
      fullText: "2023 Midsem\nQ1. Explain TCP congestion control [15]",
    });

    // User A creates blueprint referencing A's private asset
    const createRes = await createPost(
      mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", {
        subject: "Networks",
        passMark: 40,
        papers: [{ assetId: "asset-a-own", year: 2023 }],
      }),
      { params: Promise.resolve({ groupId: "g1" }) }
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.blueprint.papers[0].sourceAssetId).toBe("asset-a-own");

    // User B (ordinary member) attempts to overwrite passMark on User A's blueprint -> 403
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-b" } as never);
    const forbidPassMarkRes = await createPost(
      mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", {
        blueprintId: created.blueprint.id,
        passMark: 99,
        papers: [{ rawText: "Q1. Explain UDP [10]", year: 2024 }],
      }),
      { params: Promise.resolve({ groupId: "g1" }) }
    );
    expect(forbidPassMarkRes.status).toBe(403);
    expect(state.blueprints.find((b) => b.id === created.blueprint.id)?.passMark).toBe(40);
    expect(state.papers.filter((p) => p.blueprintId === created.blueprint.id)).toHaveLength(1);

    // User B adds a rawText paper without modifying passMark -> 201, with A's sourceAssetId redacted
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-b" } as never);
    const appendRes = await createPost(
      mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", {
        blueprintId: created.blueprint.id,
        papers: [{ rawText: "Q1. Explain UDP [10]", year: 2024 }],
      }),
      { params: Promise.resolve({ groupId: "g1" }) }
    );
    expect(appendRes.status).toBe(201);
    const appended = await appendRes.json();
    expect(appended.blueprint.papers).toHaveLength(2);
    expect(
      appended.blueprint.papers.every((p: { sourceAssetId: string | null }) => p.sourceAssetId === null)
    ).toBe(true);

    // Group creator (u-c) CAN update passMark on User A's blueprint -> 201
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-c" } as never);
    const creatorUpdateRes = await createPost(
      mkReq("http://localhost/api/groups/g1/exam-prep/blueprint", "POST", {
        blueprintId: created.blueprint.id,
        passMark: 50,
        papers: [{ rawText: "Q1. Explain BGP [10]", year: 2025 }],
      }),
      { params: Promise.resolve({ groupId: "g1" }) }
    );
    expect(creatorUpdateRes.status).toBe(201);
    const creatorUpdated = await creatorUpdateRes.json();
    expect(creatorUpdated.blueprint.passMark).toBe(50);
  });
});
