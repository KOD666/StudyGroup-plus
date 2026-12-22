import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { canAccessAsset, isGroupCreator, isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { getAccessibleAssetIds } from "@/lib/rag/retriever";
import { assetChunks, examAcronyms } from "@/models";
import { extractAcronymCandidates, type AcronymCandidate } from "@/lib/exam-prep/acronyms/extractor";
import { filterAndVerifyCandidates } from "@/lib/exam-prep/acronyms/verifier";
import { consumeLoungeAiDailyQuota, dailyCapExceededResponse } from "@/lib/exam-prep/challenges/daily-cap";
import { jsonError, parseJsonObject, trimNonEmpty } from "../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

async function authorizeGroupMember(
  params: RouteContext["params"]
): Promise<{ ok: true; userId: string; groupId: string } | { ok: false; response: NextResponse }> {
  const authResult = await requireAuth();
  if (!authResult.success) return { ok: false, response: authResult.response };
  const { groupId } = await params;
  if (!groupId) return { ok: false, response: jsonError("Bad Request: Missing groupId parameter", 400) };
  const userId = authResult.context.userId;
  if (!(await isGroupMember(userId, groupId))) {
    return { ok: false, response: jsonError("Forbidden: You are not a member of this study group", 403) };
  }
  return { ok: true, userId, groupId };
}

export async function GET(_req: NextRequest, { params }: RouteContext) {
  try {
    const authz = await authorizeGroupMember(params);
    if (!authz.ok) return authz.response;

    const accessibleIds = await getAccessibleAssetIds(authz.userId, authz.groupId);
    if (accessibleIds.length === 0) return NextResponse.json({ pairs: [] });

    const pairs = await db
      .select()
      .from(examAcronyms)
      .where(and(eq(examAcronyms.groupId, authz.groupId), inArray(examAcronyms.assetId, accessibleIds)));

    return NextResponse.json({ pairs });
  } catch (err) {
    console.error("Failed to list exam acronyms:", err);
    return jsonError("Internal Server Error: Failed to load acronyms", 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const authz = await authorizeGroupMember(params);
    if (!authz.ok) return authz.response;

    const rateLimit = await checkRateLimit(`acronym_extract:${authz.userId}`, { windowMs: 60_000, maxRequests: 20 });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const parsed = await parseJsonObject(req);
    if (!parsed.ok) return parsed.response;

    const assetId = trimNonEmpty(parsed.body.assetId, 128);
    if (!assetId) return jsonError("Validation Error: assetId is required", 400);
    const useAi = parsed.body.useAi === true;

    if (!(await canAccessAsset(authz.userId, assetId))) {
      return jsonError("Forbidden: You do not have access to this asset", 403);
    }

    const chunks = await db.select().from(assetChunks).where(and(eq(assetChunks.assetId, assetId), eq(assetChunks.groupId, authz.groupId)));
    if (chunks.length === 0) return jsonError("Document has not been indexed yet", 400);

    const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
    const assetTitle = sorted[0]?.title || "Document";
    const documentText = sorted.map((c) => c.content).join("\n\n");

    const seenLocal = new Set<string>();
    const rawCandidates: AcronymCandidate[] = [];
    for (const chunk of sorted) {
      for (const c of extractAcronymCandidates(chunk.content, chunk.pageStart ?? null)) {
        const key = `${c.acronym.toUpperCase()}::${c.expansion.toLowerCase()}`;
        if (seenLocal.has(key)) continue;
        seenLocal.add(key);
        rawCandidates.push({ ...c, id: `acr-${rawCandidates.length + 1}` });
      }
    }

    if (useAi) {
      const quota = await consumeLoungeAiDailyQuota(authz.groupId);
      if (!quota.allowed) return dailyCapExceededResponse(quota.limit);
    }

    const verified = await filterAndVerifyCandidates(rawCandidates, documentText, { useAi });
    const existing = await db.select().from(examAcronyms).where(eq(examAcronyms.groupId, authz.groupId));
    const existingKeys = new Set(existing.map((e) => `${e.acronym.toUpperCase()}::${e.expansion.toLowerCase()}`));
    const toInsert = verified.filter((c) => !existingKeys.has(`${c.acronym.toUpperCase()}::${c.expansion.toLowerCase()}`));

    if (toInsert.length === 0) return NextResponse.json({ added: 0, pairs: [] }, { status: 201 });

    const pairs = await db
      .insert(examAcronyms)
      .values(toInsert.map((c) => ({ groupId: authz.groupId, assetId, creatorId: authz.userId, acronym: c.acronym.slice(0, 32), expansion: c.expansion, sentence: c.sentence, assetTitle, sourcePage: c.page })))
      .returning();

    return NextResponse.json({ added: pairs.length, pairs }, { status: 201 });
  } catch (err) {
    console.error("Failed to extract exam acronyms:", err);
    return jsonError("Internal Server Error: Failed to extract acronyms", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    const authz = await authorizeGroupMember(params);
    if (!authz.ok) return authz.response;

    const acronymId = trimNonEmpty(req.nextUrl.searchParams.get("acronymId"), 128);
    if (!acronymId) return jsonError("Validation Error: acronymId query parameter is required", 400);

    const [row] = await db.select().from(examAcronyms).where(and(eq(examAcronyms.id, acronymId), eq(examAcronyms.groupId, authz.groupId))).limit(1);
    if (!row) return jsonError("Not Found: Acronym not found", 404);

    const creator = await isGroupCreator(authz.userId, authz.groupId);
    if (!creator && row.creatorId !== authz.userId) {
      return jsonError("Forbidden: Only the creator or group owner can delete this acronym", 403);
    }

    await db.delete(examAcronyms).where(and(eq(examAcronyms.id, acronymId), eq(examAcronyms.groupId, authz.groupId)));
    return NextResponse.json({ deleted: true, id: acronymId });
  } catch (err) {
    console.error("Failed to delete exam acronym:", err);
    return jsonError("Internal Server Error: Failed to delete acronym", 500);
  }
}
