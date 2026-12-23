import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupCreator, isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  BULLET_GAME_MODES,
  INTENSITY_MULTIPLIERS,
  type BulletGameMode,
  type IntensityLevel,
} from "@/lib/exam-prep/grader/constants";
import { getChallengeWindowState } from "@/lib/exam-prep/challenges/window";
import { examChallengeAttempts, examChallenges, examRubrics } from "@/models";
import { jsonError, parseJsonObject, trimNonEmpty } from "../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const userId = authResult.context.userId;
  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rows = await db
      .select({
        id: examChallenges.id,
        groupId: examChallenges.groupId,
        rubricId: examChallenges.rubricId,
        creatorId: examChallenges.creatorId,
        title: examChallenges.title,
        mode: examChallenges.mode,
        intensity: examChallenges.intensity,
        startTime: examChallenges.startTime,
        windowMinutes: examChallenges.windowMinutes,
        createdAt: examChallenges.createdAt,
        questionText: examRubrics.questionText,
        maxMarks: examRubrics.maxMarks,
      })
      .from(examChallenges)
      .innerJoin(examRubrics, eq(examChallenges.rubricId, examRubrics.id))
      .where(eq(examChallenges.groupId, groupId))
      .orderBy(desc(examChallenges.startTime));

    const myAttempts = await db
      .select()
      .from(examChallengeAttempts)
      .where(
        and(
          eq(examChallengeAttempts.groupId, groupId),
          eq(examChallengeAttempts.userId, userId)
        )
      );

    const attemptByChallenge = new Map(myAttempts.map((a) => [a.challengeId, a]));

    const challenges = rows.map((c) => {
      const win = getChallengeWindowState(c.startTime, c.windowMinutes);
      const att = attemptByChallenge.get(c.id);
      const submitted = Boolean(att?.submittedAt);
      return {
        ...c,
        status: win.status,
        windowEnd: win.windowEnd,
        resultsRevealed: win.resultsRevealed,
        started: Boolean(att),
        submitted,
        score: win.resultsRevealed && submitted ? (att?.score ?? null) : null,
      };
    });

    return NextResponse.json({ challenges });
  } catch (err) {
    console.error("Failed to list peer challenges:", err);
    return jsonError("Internal Server Error: Failed to load challenges", 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const userId = authResult.context.userId;
  try {
    if (!(await isGroupCreator(userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can schedule challenges", 403);
    }

    const rateLimit = await checkRateLimit(`challenge_create:${userId}`, {
      windowMs: 60_000,
      maxRequests: 15,
    });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const parsed = await parseJsonObject(req);
    if (!parsed.ok) return parsed.response;

    const rubricId = trimNonEmpty(parsed.body.rubricId, 128);
    if (!rubricId) return jsonError("Validation Error: rubricId is required", 400);

    const title = trimNonEmpty(parsed.body.title, 255);
    if (!title) return jsonError("Validation Error: title is required", 400);

    const mode = parsed.body.mode;
    if (typeof mode !== "string" || !(mode in BULLET_GAME_MODES)) {
      return jsonError("Validation Error: mode must be '3_bullets' or '5_bullets'", 400);
    }

    const intensity = parsed.body.intensity;
    if (typeof intensity !== "string" || !(intensity in INTENSITY_MULTIPLIERS)) {
      return jsonError(
        "Validation Error: intensity must be 'relaxed', 'standard', or 'crunch'",
        400
      );
    }

    const rawStart = parsed.body.startTime;
    const startTime =
      typeof rawStart === "string" || rawStart instanceof Date
        ? new Date(rawStart)
        : new Date(NaN);
    if (Number.isNaN(startTime.getTime())) {
      return jsonError("Validation Error: Invalid startTime", 400);
    }

    const windowMinutes = parsed.body.windowMinutes;
    if (
      typeof windowMinutes !== "number" ||
      !Number.isInteger(windowMinutes) ||
      windowMinutes < 5 ||
      windowMinutes > 180
    ) {
      return jsonError("Validation Error: windowMinutes must be an integer 5..180", 400);
    }

    const [rubric] = await db
      .select()
      .from(examRubrics)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)))
      .limit(1);
    if (!rubric) return jsonError("Not Found: Rubric not found in this lounge", 404);
    if (rubric.status !== "published") {
      return jsonError("Validation Error: Only published rubrics can be used", 400);
    }

    const [challenge] = await db
      .insert(examChallenges)
      .values({
        groupId,
        rubricId: rubric.id,
        creatorId: userId,
        title,
        mode: mode as BulletGameMode,
        intensity: intensity as IntensityLevel,
        startTime,
        windowMinutes,
      })
      .returning();

    return NextResponse.json({ challenge }, { status: 201 });
  } catch (err) {
    console.error("Failed to schedule peer challenge:", err);
    return jsonError("Internal Server Error: Failed to schedule challenge", 500);
  }
}
