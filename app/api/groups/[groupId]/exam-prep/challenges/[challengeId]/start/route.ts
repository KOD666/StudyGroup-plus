import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  BULLET_GAME_MODES,
  MIN_BULLET_LENGTH,
  TAB_SWITCH_NOTICE,
  computeTimeLimitSeconds,
  type BulletGameMode,
  type IntensityLevel,
} from "@/lib/exam-prep/grader/constants";
import { getChallengeWindowState } from "@/lib/exam-prep/challenges/window";
import { examChallengeAttempts, examChallenges, examRubrics } from "@/models";
import { jsonError } from "../../../_shared";

type RouteContext = { params: Promise<{ groupId: string; challengeId: string }> };

export async function POST(_req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId, challengeId } = await params;
  if (!groupId || !challengeId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  const userId = authResult.context.userId;
  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rateLimit = await checkRateLimit(`challenge_start:${userId}`, {
      windowMs: 60_000,
      maxRequests: 20,
    });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const [challenge] = await db
      .select()
      .from(examChallenges)
      .where(and(eq(examChallenges.id, challengeId), eq(examChallenges.groupId, groupId)))
      .limit(1);
    if (!challenge) return jsonError("Not Found: Challenge not found", 404);

    const now = new Date();
    const windowState = getChallengeWindowState(
      challenge.startTime,
      challenge.windowMinutes,
      now
    );
    if (windowState.status !== "open") {
      return jsonError("Challenge window is not currently open.", 409);
    }

    const [rubric] = await db
      .select()
      .from(examRubrics)
      .where(
        and(eq(examRubrics.id, challenge.rubricId), eq(examRubrics.groupId, groupId))
      )
      .limit(1);
    if (!rubric) return jsonError("Not Found: Challenge rubric not found", 404);

    const mode = challenge.mode as BulletGameMode;
    const intensity = challenge.intensity as IntensityLevel;
    const bulletCount = BULLET_GAME_MODES[mode].bulletCount;
    const timeLimitSeconds = computeTimeLimitSeconds(mode, intensity);

    const [existing] = await db
      .select()
      .from(examChallengeAttempts)
      .where(
        and(
          eq(examChallengeAttempts.userId, userId),
          eq(examChallengeAttempts.challengeId, challenge.id)
        )
      )
      .limit(1);

    if (existing) {
      if (existing.submittedAt !== null && existing.submittedAt !== undefined) {
        return jsonError("You have already submitted this challenge.", 409);
      }
      if (now.getTime() <= new Date(existing.deadlineAt).getTime()) {
        return NextResponse.json({
          attemptId: existing.id,
          challengeId: challenge.id,
          questionText: rubric.questionText,
          mode,
          intensity,
          bulletCount,
          minBulletLength: MIN_BULLET_LENGTH,
          timeLimitSeconds,
          startedAt: existing.startedAt,
          deadlineAt: existing.deadlineAt,
          tabSwitchNotice: TAB_SWITCH_NOTICE,
        });
      }
      return jsonError("Your challenge attempt time limit has expired.", 409);
    }

    const startedAt = now;
    const deadlineAt = new Date(
      Math.min(
        startedAt.getTime() + timeLimitSeconds * 1000,
        new Date(windowState.windowEnd).getTime()
      )
    );

    const [attempt] = await db
      .insert(examChallengeAttempts)
      .values({
        challengeId: challenge.id,
        groupId,
        userId,
        rubricId: rubric.id,
        startedAt,
        deadlineAt,
        submittedAt: null,
        maxMarks: rubric.maxMarks,
      })
      .returning();
    if (!attempt) throw new Error("Failed to create challenge attempt");

    return NextResponse.json(
      {
        attemptId: attempt.id,
        challengeId: challenge.id,
        questionText: rubric.questionText,
        mode,
        intensity,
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
    console.error("Failed to start peer challenge:", err);
    return jsonError("Internal Server Error: Failed to start challenge", 500);
  }
}
