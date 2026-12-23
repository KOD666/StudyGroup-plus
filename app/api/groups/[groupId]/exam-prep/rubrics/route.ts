import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { canAccessAsset, isGroupCreator, isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { retrieveAccessibleChunks } from "@/lib/rag/retriever";
import { buildRubricDraftPoints } from "@/lib/exam-prep/grader/rubric";
import {
  consumeLoungeAiDailyQuota,
  dailyCapExceededResponse,
} from "@/lib/exam-prep/challenges/daily-cap";
import { getConfiguredProviders } from "@/lib/ai/router";
import { AiRouterError } from "@/lib/ai/types";
import { examRubrics, examUniversityPresets } from "@/models";
import { jsonError, parseJsonObject, sanitizeRubricForTaker, trimNonEmpty } from "../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

export async function GET(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  try {
    const userId = authResult.context.userId;
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }
    const isCreator = await isGroupCreator(userId, groupId);
    const includeDrafts = req.nextUrl.searchParams.get("includeDrafts") === "true";

    const rows = await db.select().from(examRubrics).where(eq(examRubrics.groupId, groupId));
    const rubrics = rows
      .filter((r) => isCreator || r.creatorId === userId || r.status === "published")
      .map((r) => {
        const canViewSecrets = includeDrafts && (isCreator || r.creatorId === userId);
        return canViewSecrets ? { ...r, pointCount: r.points.length } : sanitizeRubricForTaker(r);
      });

    return NextResponse.json({ rubrics });
  } catch (err) {
    console.error("Failed to list exam rubrics:", err);
    return jsonError("Internal Server Error: Failed to load rubrics", 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;

  try {
    const userId = authResult.context.userId;
    if (!(await isGroupCreator(userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can create rubrics", 403);
    }
    const rateLimit = await checkRateLimit(`rubric_create:${userId}`, { windowMs: 60_000, maxRequests: 20 });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const body = parsed.body;
    const questionText = trimNonEmpty(body.questionText, 4000);
    if (!questionText) return jsonError("Validation Error: questionText is required", 400);

    const modelAnswerText = trimNonEmpty(body.modelAnswerText, 12000) ?? undefined;
    const assetId = body.assetId !== undefined && body.assetId !== null ? trimNonEmpty(body.assetId, 128) : undefined;
    if (body.assetId !== undefined && body.assetId !== null && !assetId) {
      return jsonError("Validation Error: Invalid assetId", 400);
    }

    const presetId = body.presetId !== undefined && body.presetId !== null ? trimNonEmpty(body.presetId, 128) : undefined;
    if (body.presetId !== undefined && body.presetId !== null && !presetId) {
      return jsonError("Validation Error: Invalid presetId", 400);
    }

    let targetPointCount: number | undefined;
    if (body.targetPointCount !== undefined) {
      if (typeof body.targetPointCount !== "number" || !Number.isInteger(body.targetPointCount) || body.targetPointCount < 1 || body.targetPointCount > 20) {
        return jsonError("Validation Error: targetPointCount must be 1..20", 400);
      }
      targetPointCount = body.targetPointCount;
    }

    let retrievedContext: string | undefined;
    if (assetId) {
      if (!(await canAccessAsset(userId, assetId))) {
        return jsonError("Forbidden: You do not have access to this asset", 403);
      }
      const chunks = await retrieveAccessibleChunks({ userId, groupId, query: questionText, assetIds: [assetId], topK: 5 });
      if (chunks.results.length > 0) {
        retrievedContext = chunks.results.map((r) => `[${r.chunk.title} - ${r.chunk.section}]: ${r.chunk.content}`).join("\n\n");
      }
    }

    let universityPresetText: string | undefined;
    if (presetId) {
      const [preset] = await db
        .select()
        .from(examUniversityPresets)
        .where(and(eq(examUniversityPresets.id, presetId), eq(examUniversityPresets.groupId, groupId)))
        .limit(1);
      if (!preset) return jsonError("Not Found: Preset not found", 404);
      universityPresetText = preset.instructions;
    }

    const providers = getConfiguredProviders();
    if (providers.groq || providers.gemini) {
      const quota = await consumeLoungeAiDailyQuota(groupId);
      if (!quota.allowed) return dailyCapExceededResponse(quota.limit);
    }

    const draft = await buildRubricDraftPoints({
      questionText,
      modelAnswerText,
      retrievedContext,
      targetPointCount,
      universityPresetText,
    });

    const points = draft.points;
    const sampleAnswer = trimNonEmpty(body.sampleAnswer, 12000) ?? modelAnswerText ?? null;
    const maxMarks = points.reduce((sum, p) => sum + p.weight, 0);

    const [rubric] = await db
      .insert(examRubrics)
      .values({ groupId, creatorId: userId, sourceAssetId: assetId ?? null, presetId: presetId ?? null, questionText, sampleAnswer, points, maxMarks, status: "draft" })
      .returning();

    return NextResponse.json({ rubric }, { status: 201 });
  } catch (err) {
    if (err instanceof AiRouterError && err.code === "RATE_LIMITED") return jsonError(err.message, 429);
    console.error("Failed to create exam rubric:", err);
    return jsonError("Internal Server Error: Failed to create rubric", 500);
  }
}
