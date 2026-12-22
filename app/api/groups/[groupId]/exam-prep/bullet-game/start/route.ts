import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupCreator, isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  BULLET_GAME_MODES,
  GAME_INPUT_MODES,
  INTENSITY_MULTIPLIERS,
  MIN_BULLET_LENGTH,
  TAB_SWITCH_NOTICE,
  computeTimeLimitSeconds,
  type BulletGameMode,
  type GameInputMode,
  type IntensityLevel,
} from "@/lib/exam-prep/grader/constants";
import { examBulletAttempts, examChallenges, examRubrics } from "@/models";
import { jsonError, parseJsonObject, trimNonEmpty } from "../../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const userId = authResult.context.userId;

  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rateLimit = await checkRateLimit(`bullet_start:${userId}`, {
      windowMs: 60_000,
      maxRequests: 20,
    });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const parsed = await parseJsonObject(req);
    if (!parsed.ok) return parsed.response;

    const rubricId = trimNonEmpty(parsed.body.rubricId, 128);
    if (!rubricId) return jsonError("Validation Error: rubricId is required", 400);

    const mode = parsed.body.mode;
    if (typeof mode !== "string" || !(mode in BULLET_GAME_MODES)) {
      return jsonError("Validation Error: mode must be '3_bullets' or '5_bullets'", 400);
    }
    const validMode = mode as BulletGameMode;

    const intensity = parsed.body.intensity;
    if (typeof intensity !== "string" || !(intensity in INTENSITY_MULTIPLIERS)) {
      return jsonError(
        "Validation Error: intensity must be 'relaxed', 'standard', or 'crunch'",
        400
      );
    }
    const validIntensity = intensity as IntensityLevel;

    const rawInputMode = parsed.body.inputMode;
    let validInputMode: GameInputMode = "typed";
    if (rawInputMode !== undefined && rawInputMode !== null) {
      if (
        typeof rawInputMode !== "string" ||
        !(GAME_INPUT_MODES as readonly string[]).includes(rawInputMode)
      ) {
        return jsonError(
          "Validation Error: inputMode must be 'typed' or 'dictated'",
          400
        );
      }
      validInputMode = rawInputMode as GameInputMode;
    }

    const challengeId =
      parsed.body.challengeId !== undefined && parsed.body.challengeId !== null
        ? trimNonEmpty(parsed.body.challengeId, 128)
        : null;

    const [rubric] = await db
      .select()
      .from(examRubrics)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)))
      .limit(1);
    if (!rubric) return jsonError("Not Found: Rubric not found", 404);

    if (rubric.status !== "published") {
      const isCreator = (await isGroupCreator(userId, groupId)) || rubric.creatorId === userId;
      if (!isCreator) {
        return jsonError("Forbidden: This rubric is not published yet", 403);
      }
    }

    const challenges = await db
      .select({
        id: examChallenges.id,
        startTime: examChallenges.startTime,
        windowMinutes: examChallenges.windowMinutes,
      })
      .from(examChallenges)
      .where(
        and(
          eq(examChallenges.rubricId, rubric.id),
          eq(examChallenges.groupId, groupId)
        )
      );

    const nowMs = Date.now();
    if (
      challenges.some(
        (c) => nowMs < new Date(c.startTime).getTime() + c.windowMinutes * 60_000
      )
    ) {
      return jsonError(
        "Solo play is paused while a peer challenge on this rubric is scheduled or active.",
        409
      );
    }

    const startedAt = new Date();
    const timeLimitSeconds = computeTimeLimitSeconds(validMode, validIntensity, {
      inputMode: validInputMode,
    });
    const deadlineAt = new Date(startedAt.getTime() + timeLimitSeconds * 1000);
    const bulletCount = BULLET_GAME_MODES[validMode].bulletCount;

    const [attempt] = await db
      .insert(examBulletAttempts)
      .values({
        groupId,
        rubricId: rubric.id,
        userId,
        challengeId,
        mode: validMode,
        intensity: validIntensity,
        timeLimitSeconds,
        startedAt,
        deadlineAt,
        submittedAt: null,
        maxMarks: rubric.maxMarks,
      })
      .returning();
    if (!attempt) throw new Error("Failed to insert bullet attempt");

    return NextResponse.json(
      {
        attemptId: attempt.id,
        rubricId: rubric.id,
        questionText: rubric.questionText,
        mode: validMode,
        intensity: validIntensity,
        inputMode: validInputMode,
        bulletCount,
        minBulletLength: MIN_BULLET_LENGTH,
        timeLimitSeconds,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        tabSwitchNotice: TAB_SWITCH_NOTICE,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Failed to start bullet game attempt:", err);
    return jsonError("Internal Server Error: Failed to start attempt", 500);
  }
}
