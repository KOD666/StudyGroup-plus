import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type Table } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn(), insert: vi.fn(), delete: vi.fn() } }));

import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { resetRateLimits } from "@/lib/ratelimit";
import type { Asset, AssetChunk, ExamAcronym, Group, Membership } from "@/models";
import { extractAcronymCandidates } from "@/lib/exam-prep/acronyms/extractor";
import { verifyGroundedAcronymPair, filterAndVerifyCandidates, MAX_AI_ACRONYM_CANDIDATES } from "@/lib/exam-prep/acronyms/verifier";
import {
  ACRONYM_ROUND_BASE_SECONDS,
  computeAcronymRoundSeconds,
  normalizeExpansionGuess,
  isExpansionMatch,
} from "@/lib/exam-prep/acronyms/deck";
import { GET, POST, DELETE } from "@/app/api/groups/[groupId]/exam-prep/acronyms/route";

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
  users: Array<{ id: string; clerkId: string }>;
  groups: Partial<Group>[];
  memberships: Membership[];
  assets: Asset[];
  chunks: AssetChunk[];
  acronyms: ExamAcronym[];
}) {
  const filter = (t: Table, cond: unknown): unknown[] => {
    const name = getTableName(t);
    const s = strs(cond);
    if (name === "users") return state.users.filter((u) => s.includes(u.clerkId));
    if (name === "groups") return state.groups.filter((g) => !g.deletedAt && (!g.id || s.includes(g.id)));
    if (name === "memberships") return state.memberships.filter((m) => s.includes(m.userId) && s.includes(m.groupId));
    if (name === "assets") return state.assets.filter((a) => !a.deletedAt && (s.includes(a.id) || s.includes(a.groupId)));
    if (name === "asset_chunks") return state.chunks.filter((c) => s.includes(c.assetId) && s.includes(c.groupId));
    if (name === "exam_acronyms") {
      return state.acronyms.filter((r) => {
        if (!s.includes(r.groupId)) return false;
        const ids = s.filter((x) => x.startsWith("ac-"));
        if (ids.length > 0) return ids.includes(r.id);
        const assetFilter = s.filter((x) => x.startsWith("asset-"));
        return assetFilter.length > 0 ? assetFilter.includes(r.assetId) : true;
      });
    }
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
      const inserted = (Array.isArray(v) ? v : [v]).map((row) => ({ id: nextId("ac"), createdAt: now, ...row }));
      if (getTableName(t) === "exam_acronyms") state.acronyms.push(...(inserted as unknown as ExamAcronym[]));
      return { returning: async () => inserted };
    },
  })) as never);
  vi.mocked(db.delete).mockImplementation(((t: Table) => ({
    where: async (c: unknown) => {
      if (getTableName(t) === "exam_acronyms") {
        const s = strs(c);
        state.acronyms = state.acronyms.filter((r) => !(s.includes(r.id) && s.includes(r.groupId)));
      }
    },
  })) as never);
}

const mkState = () => ({
  users: [{ id: "u-a", clerkId: "clerk-a" }, { id: "u-b", clerkId: "clerk-b" }, { id: "u-c", clerkId: "clerk-c" }, { id: "u-out", clerkId: "clerk-out" }],
  groups: [{ id: "g1", creatorId: "u-c", deletedAt: null }],
  memberships: [
    { id: "m1", userId: "u-c", groupId: "g1", role: "creator" as const, assetAccess: [], joinedAt: now },
    { id: "m2", userId: "u-a", groupId: "g1", role: "member" as const, assetAccess: [], joinedAt: now },
    { id: "m3", userId: "u-b", groupId: "g1", role: "member" as const, assetAccess: [], joinedAt: now },
  ],
  assets: [
    { id: "asset-a-own", groupId: "g1", uploaderId: "u-a", title: "Cloud.pdf", fileType: "pdf", sizeBytes: 120, r2Key: "r2/a.pdf", mimeType: "application/pdf", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
    { id: "asset-b-private", groupId: "g1", uploaderId: "u-b", title: "Secret.pdf", fileType: "pdf", sizeBytes: 120, r2Key: "r2/b.pdf", mimeType: "application/pdf", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
    { id: "asset-empty", groupId: "g1", uploaderId: "u-a", title: "Empty.pdf", fileType: "pdf", sizeBytes: 80, r2Key: "r2/e.pdf", mimeType: "application/pdf", indexStatus: "indexed", indexError: null, indexedAt: null, createdAt: now, updatedAt: now, deletedAt: null },
  ],
  chunks: [
    { id: "ch-a", assetId: "asset-a-own", groupId: "g1", title: "Cloud", section: "Intro", pageStart: 3, pageEnd: 3, chunkIndex: 0, content: "Teams use Cyber Threat Intelligence (CTI) and Infrastructure as a Service (IaaS). RBAC (Role-Based Access Control) limits access.", tokenEstimate: 20, contentHash: "h1", embedding: null, createdAt: now, updatedAt: now },
    { id: "ch-b", assetId: "asset-b-private", groupId: "g1", title: "Secret", section: "Auth", pageStart: 1, pageEnd: 1, chunkIndex: 0, content: "DNS stands for Domain Name System.", tokenEstimate: 8, contentHash: "h2", embedding: null, createdAt: now, updatedAt: now },
  ],
  acronyms: [
    { id: "ac-b", groupId: "g1", assetId: "asset-b-private", creatorId: "u-b", acronym: "DNS", expansion: "Domain Name System", sentence: "DNS stands for Domain Name System.", assetTitle: "Secret", sourcePage: 1, createdAt: now },
  ] as ExamAcronym[],
});

const mkReq = (url: string, method = "GET", body?: unknown) =>
  new NextRequest(url, { method, body: body ? JSON.stringify(body) : undefined });

describe("Acronym extraction, verification, deck & API", () => {
  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); seq = 1; });

  it("extracts Expansion (ACRONYM), ACRONYM (Expansion), stands for, dash & deduplicates", () => {
    const text = "Teams use Cyber Threat Intelligence (CTI) and Infrastructure as a Service (IaaS). RBAC (Role-Based Access Control) helps. AIMD stands for Additive Increase Multiplicative Decrease in TCP. DNS - Domain Name System resolves hosts. Cyber Threat Intelligence (CTI) repeats. Bad Phrase (XYZ) ignored.";
    const out = extractAcronymCandidates(text, 4);
    const pairs = out.map((c) => `${c.acronym}:${c.expansion}`);
    expect(pairs).toEqual(expect.arrayContaining([
      "CTI:Cyber Threat Intelligence", "IaaS:Infrastructure as a Service",
      "RBAC:Role-Based Access Control", "AIMD:Additive Increase Multiplicative Decrease", "DNS:Domain Name System",
    ]));
    expect(pairs.filter((p) => p.startsWith("CTI:"))).toHaveLength(1);
    expect(pairs.some((p) => p.startsWith("XYZ:"))).toBe(false);
    expect(out[0]?.page).toBe(4);
    expect(out[0]?.sentence).toContain("Cyber Threat Intelligence (CTI)");
  });

  it("rejects absent expansions and discards bogus AI IDs or altered strings", async () => {
    const doc = "Modern clouds rely on Infrastructure as a Service (IaaS) for compute.";
    const real = { id: "c1", acronym: "IaaS", expansion: "Infrastructure as a Service", sentence: doc, page: 1 };
    const fake = { id: "c2", acronym: "CTI", expansion: "Cosmic Telemetry Index", sentence: "CTI", page: 1 };
    expect(verifyGroundedAcronymPair(real, doc)).toBe(true);
    expect(verifyGroundedAcronymPair(fake, doc)).toBe(false);
    const callAi = vi.fn().mockResolvedValue({
      data: { selectedIds: ["c1", "bogus-id", "Cosmic Telemetry Index"] }, rawText: "{}", provider: "groq", model: "test",
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, fallbackUsed: false,
    });
    expect(await filterAndVerifyCandidates([real, fake], doc, { useAi: true, callAi })).toEqual([real]);
    const failingAi = vi.fn().mockRejectedValue(new Error("timeout"));
    expect(await filterAndVerifyCandidates([real, fake], doc, { useAi: true, callAi: failingAi })).toEqual([real]);

    const many = Array.from({ length: 55 }, (_, i) => ({ id: `id-${i}`, acronym: "IaaS", expansion: "Infrastructure as a Service", sentence: doc, page: 1 }));
    const capAi = vi.fn().mockResolvedValue({ data: { selectedIds: ["id-0"] }, rawText: "{}", provider: "groq", model: "test", usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, fallbackUsed: false });
    const capped = await filterAndVerifyCandidates(many, doc, { useAi: true, callAi: capAi });
    expect(MAX_AI_ACRONYM_CANDIDATES).toBe(50);
    expect(JSON.parse(capAi.mock.calls[0]![0].userPrompt.split("\n")[1]!)).toHaveLength(50);
    expect(capped).toHaveLength(6);
  });

  it("computes round timer across intensities and matches normalized guesses", () => {
    expect(ACRONYM_ROUND_BASE_SECONDS).toBe(45);
    expect([computeAcronymRoundSeconds("relaxed"), computeAcronymRoundSeconds("standard"), computeAcronymRoundSeconds("crunch")]).toEqual([68, 45, 29]);
    expect(normalizeExpansionGuess("  Role-Based Access Control! ")).toBe("role based access control");
    expect(isExpansionMatch("role based access control", "Role-Based Access Control")).toBe(true);
    expect(isExpansionMatch("role access", "Role-Based Access Control")).toBe(false);
  });

  it("enforces auth, canAccessAsset scoping, indexed checks, and delete ownership on API", async () => {
    wireDb(mkState());
    const ctx = { params: Promise.resolve({ groupId: "g1" }) };
    const url = "http://localhost/api/groups/g1/exam-prep/acronyms";
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as never);
    expect((await GET(mkReq(url), ctx)).status).toBe(401);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-out" } as never);
    expect((await GET(mkReq(url), ctx)).status).toBe(403);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    const getA = await GET(mkReq(url), ctx);
    expect(getA.status).toBe(200);
    expect((await getA.json()).pairs).toHaveLength(0);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    expect((await POST(mkReq(url, "POST", { assetId: "asset-b-private" }), ctx)).status).toBe(403);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    const emptyRes = await POST(mkReq(url, "POST", { assetId: "asset-empty" }), ctx);
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).error).toContain("Document has not been indexed yet");
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    const postA = await POST(mkReq(url, "POST", { assetId: "asset-a-own" }), ctx);
    expect(postA.status).toBe(201);
    const postJson = await postA.json();
    expect(postJson.added).toBe(3);
    expect(postJson.pairs[0].sourcePage).toBe(3);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    expect(await (await POST(mkReq(url, "POST", { assetId: "asset-a-own" }), ctx)).json()).toMatchObject({ added: 0, pairs: [] });
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-a" } as never);
    expect((await DELETE(mkReq(`${url}?acronymId=ac-b`, "DELETE"), ctx)).status).toBe(403);
    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk-c" } as never);
    expect((await DELETE(mkReq(`${url}?acronymId=ac-b`, "DELETE"), ctx)).status).toBe(200);
  });
});
