import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getTableName, type Table } from "drizzle-orm";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(), currentUser: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { select: vi.fn() } }));

import { auth } from "@clerk/nextjs/server";
import { db, type DatabaseInstance } from "@/lib/db";
import type { Asset, AssetChunk, Group, Membership } from "@/models";
import { resetRateLimits } from "@/lib/ratelimit";
import { getAccessibleAssetIds, retrieveAccessibleChunks } from "@/lib/rag/retriever";
import { POST as retrievePost } from "@/app/api/groups/[groupId]/exam-prep/retrieve/route";

function extractStrings(node: unknown, seen = new Set<unknown>()): string[] {
  if (!node || typeof node !== "object" || seen.has(node)) return [];
  seen.add(node);
  const out: string[] = [];
  const val = (node as { value?: unknown }).value;
  if (typeof val === "string") out.push(val);
  else if (Array.isArray(val)) val.forEach((v) => typeof v === "string" && out.push(v));
  for (const key of Object.getOwnPropertyNames(node)) {
    if (key === "table" || key === "columns") continue;
    try { out.push(...extractStrings((node as Record<string, unknown>)[key], seen)); } catch {}
  }
  return out;
}

function createFakeDb(data: {
  groups: Partial<Group>[];
  memberships: Membership[];
  assets: Asset[];
  chunks: AssetChunk[];
}) {
  let chunksQueried = false;
  const fakeDb = {
    select: () => ({
      from: (table: Table) => {
        const chain = {
          innerJoin: () => chain,
          where: (condition: unknown) => {
            const tableName = getTableName(table);
            const strs = extractStrings(condition);
            let rows: unknown[] = [];
            if (tableName === "groups") {
              rows = data.groups.filter((g) => !g.deletedAt && (!g.id || strs.includes(g.id)));
            } else if (tableName === "memberships") {
              rows = data.memberships.filter((m) => strs.includes(m.userId) && strs.includes(m.groupId));
            } else if (tableName === "assets") {
              rows = data.assets.filter((a) => a.deletedAt === null && strs.includes(a.groupId));
            } else if (tableName === "asset_chunks") {
              chunksQueried = true;
              rows = data.chunks.filter((c) => strs.includes(c.groupId) && strs.includes(c.assetId));
            }
            return {
              limit: async (n: number) => rows.slice(0, n),
              then: (onFulfilled: (v: unknown[]) => unknown) => Promise.resolve(rows).then(onFulfilled),
            };
          },
        };
        return chain;
      },
    }),
  } as unknown as DatabaseInstance;
  return { db: fakeDb, wasChunksQueried: () => chunksQueried };
}

const now = new Date();
const baseGroup: Partial<Group> = { id: "g1", creatorId: "creator-1", deletedAt: null };
const memberships: Membership[] = [
  { id: "m-c", userId: "creator-1", groupId: "g1", role: "creator", assetAccess: [], joinedAt: now },
  { id: "m-a", userId: "user-a", groupId: "g1", role: "member", assetAccess: ["asset-shared"], joinedAt: now },
  { id: "m-b", userId: "user-b", groupId: "g1", role: "member", assetAccess: [], joinedAt: now },
];
const mkAsset = (id: string, uploaderId: string, deletedAt: Date | null = null): Asset => ({
  id, groupId: "g1", uploaderId, title: id, fileType: "md", sizeBytes: 100,
  r2Key: `r2/${id}`, mimeType: "text/markdown", indexStatus: "indexed", indexError: null, indexedAt: null,
  createdAt: now, updatedAt: now, deletedAt,
});
const assets: Asset[] = [
  mkAsset("asset-a-private", "user-a"),
  mkAsset("asset-b-private", "user-b"),
  mkAsset("asset-shared", "creator-1"),
  mkAsset("asset-deleted", "user-a", now),
];
const mkChunk = (id: string, assetId: string, content: string): AssetChunk => ({
  id, assetId, groupId: "g1", title: assetId, section: "Notes", pageStart: 1, pageEnd: 1,
  chunkIndex: 0, content, tokenEstimate: 10, contentHash: id, embedding: null, createdAt: now, updatedAt: now,
});
const chunks: AssetChunk[] = [
  mkChunk("ch-a", "asset-a-private", "TCP/IP congestion control in secret notes."),
  mkChunk("ch-b", "asset-b-private", "B+Tree indexing in member B notes."),
  mkChunk("ch-s", "asset-shared", "TCP/IP sliding window protocol shared lecture."),
  mkChunk("ch-d", "asset-deleted", "TCP/IP deleted notes must never appear."),
];

describe("RAG retriever access isolation", () => {
  it("prevents member B from retrieving A's private file even by guessing assetIds", async () => {
    const fake = createFakeDb({ groups: [baseGroup], memberships, assets, chunks });
    const res = await retrieveAccessibleChunks({
      userId: "user-b", groupId: "g1", query: "TCP/IP congestion",
      assetIds: ["asset-a-private"], database: fake.db,
    });
    expect(res).toEqual({ results: [], accessibleAssetCount: 0, candidateChunkCount: 0 });
    expect(fake.wasChunksQueried()).toBe(false);
  });

  it("excludes soft-deleted assets, scopes roles, and intersects assetIds", async () => {
    const fake = createFakeDb({ groups: [baseGroup], memberships, assets, chunks });
    expect(await getAccessibleAssetIds("user-a", "g1", fake.db)).toEqual([
      "asset-a-private", "asset-shared",
    ]);
    expect(await getAccessibleAssetIds("creator-1", "g1", fake.db)).toEqual([
      "asset-a-private", "asset-b-private", "asset-shared",
    ]);
    expect(await getAccessibleAssetIds("outsider", "g1", fake.db)).toEqual([]);

    const scoped = await retrieveAccessibleChunks({
      userId: "user-a", groupId: "g1", query: "TCP/IP",
      assetIds: ["asset-a-private", "asset-b-private"], database: fake.db,
    });
    expect(scoped.accessibleAssetCount).toBe(1);
    expect(scoped.results.map((r) => r.chunk.assetId)).toEqual(["asset-a-private"]);
  });
});

describe("POST /api/groups/[groupId]/exam-prep/retrieve", () => {
  const mkReq = (body: unknown) =>
    new NextRequest("http://localhost:3000/api/groups/g1/exam-prep/retrieve", {
      method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const ctx = { params: Promise.resolve({ groupId: "g1" }) };

  beforeEach(() => { vi.clearAllMocks(); resetRateLimits(); });

  it("returns 401 when unauthenticated and 403 for non-members", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as never);
    expect((await retrievePost(mkReq({ query: "tcp/ip" }), ctx)).status).toBe(401);

    vi.mocked(auth).mockResolvedValueOnce({ userId: "clerk_out" } as never);
    const outFake = createFakeDb({ groups: [baseGroup], memberships, assets, chunks });
    vi.mocked(db.select).mockImplementation((() => ({
      from: (t: Table) => getTableName(t) === "users"
        ? { where: () => ({ limit: async () => [{ id: "outsider", clerkId: "clerk_out" }] }) }
        : outFake.db.select().from(t),
    })) as never);
    expect((await retrievePost(mkReq({ query: "tcp/ip" }), ctx)).status).toBe(403);
  });

  it("validates body, enforces 429 rate limit, masks 500s, and returns 200 results", async () => {
    const fake = createFakeDb({ groups: [baseGroup], memberships, assets, chunks });
    vi.mocked(auth).mockResolvedValue({ userId: "clerk_a" } as never);
    vi.mocked(db.select).mockImplementation((() => ({
      from: (t: Table) => getTableName(t) === "users"
        ? { where: () => ({ limit: async () => [{ id: "user-a", clerkId: "clerk_a" }] }) }
        : fake.db.select().from(t),
    })) as never);

    expect((await retrievePost(mkReq("{bad"), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "a" }), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "x".repeat(501) }), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "tcp", topK: 25 }), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "tcp", assetIds: [123] }), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "tcp", assetIds: Array.from({ length: 51 }, (_, i) => `id-${i}`) }), ctx)).status).toBe(400);
    expect((await retrievePost(mkReq({ query: "tcp", assetIds: ["x".repeat(129)] }), ctx)).status).toBe(400);

    const okRes = await retrievePost(mkReq({ query: "TCP/IP congestion", topK: 1 }), ctx);
    expect(okRes.status).toBe(200);
    const payload = await okRes.json();
    expect(payload.results).toHaveLength(1);
    expect(payload.accessibleAssetCount).toBe(2);

    vi.mocked(db.select)
      .mockReturnValueOnce({ from: () => ({ where: () => ({ limit: async () => [{ id: "user-a", clerkId: "clerk_a" }] }) }) } as never)
      .mockImplementationOnce(() => { throw new Error("secret db crash"); });
    const errRes = await retrievePost(mkReq({ query: "tcp/ip" }), ctx);
    expect(errRes.status).toBe(500);
    expect(JSON.stringify(await errRes.json())).not.toContain("secret db crash");

    for (let i = 0; i < 30; i++) await retrievePost(mkReq({ query: "tcp/ip" }), ctx);
    expect((await retrievePost(mkReq({ query: "tcp/ip" }), ctx)).status).toBe(429);
  });
});
