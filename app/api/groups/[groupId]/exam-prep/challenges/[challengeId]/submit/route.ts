import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  BULLET_GAME_MODES,
  DEADLINE_GRACE_MS,
  MAX_BULLET_LENGTH,
  MIN_BULLET_LENGTH,
  TAB_SWITCH_NOTICE,
  type BulletGameMode,
} from "@/lib/exam-prep/grader/constants";
import { gradeBulletAnswer } from "@/lib/exam-prep/grader/strict-grader";
import { AiRouterError } from "@/lib/ai/types";
import { getChallengeWindowState } from "@/lib/exam-prep/challenges/window";
import { consumeLoungeAiDailyQuota, dailyCapExceededResponse } from "@/lib/exam-prep/challenges/daily-cap";
import { examChallengeAttempts, examChallenges, examRubrics, examUniversityPresets } from "@/models";
import { jsonError, parseJsonObject } from "../../../_shared";

type RouteContext = { params: Promise<{ groupId: string; challengeId: string }> };

function validateBullets(raw: unknown, expectedCount: number): string[] | NextResponse {
  if (!Array.isArray(raw) || raw.length !== expectedCount) {
    return jsonError(`Validation Error: Expected exactly ${expectedCount} bullets`, 400);
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") return jsonError("Validation Error: Each bullet must be a string", 400);
    const trimmed = item.trim();
    if (trimmed.length < MIN_BULLET_LENGTH || trimmed.length > MAX_BULLET_LENGTH) {
      return jsonError(`Validation Error: Each bullet must be ${MIN_BULLET_LENGTH}..${MAX_BULLET_LENGTH} characters`, 400);
    }
    out.push(trimmed);
  }
  return out;
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId, challengeId } = await params;
  if (!groupId || !challengeId) return jsonError("Bad Request: Missing route parameters", 400);

  const userId = authResult.context.userId;
  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rateLimit = await checkRateLimit(`challenge_submit:${userId}`, { windowMs: 60_000, maxRequests: 15 });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const parsed = await parseJsonObject(req);
    if (!parsed.ok) return parsed.response;

    const [challenge] = await db
      .select()
      .from(examChallenges)
      .where(and(eq(examChallenges.id, challengeId), eq(examChallenges.groupId, groupId)))
      .limit(1);
    if (!challenge) return jsonError("Not Found: Challenge not found", 404);

    const [attempt] = await db
      .select()
      .from(examChallengeAttempts)
      .where(and(eq(examChallengeAttempts.challengeId, challengeId), eq(examChallengeAttempts.groupId, groupId), eq(examChallengeAttempts.userId, userId)))
      .limit(1);
    if (!attempt) return jsonError("Not Found: Challenge attempt not found", 404);
    if (attempt.submittedAt !== null && attempt.submittedAt !== undefined) {
      return jsonError("You have already submitted this challenge.", 409);
    }

    if (Date.now() > new Date(attempt.deadlineAt).getTime() + DEADLINE_GRACE_MS) {
      return jsonError("Time limit expired on server.", 409);
    }

    const modeCfg = BULLET_GAME_MODES[challenge.mode as BulletGameMode];
    if (!modeCfg) return jsonError("Invalid challenge mode.", 400);
    const validated = validateBullets(parsed.body.bullets, modeCfg.bulletCount);
    if (validated instanceof NextResponse) return validated;

    const rawSwitches = parsed.body.tabSwitchCount;
    const tabSwitchCount =
      typeof rawSwitches === "number" && Number.isFinite(rawSwitches) ? Math.max(0, Math.floor(rawSwitches)) : 0;

    const quota = await consumeLoungeAiDailyQuota(groupId);
    if (!quota.allowed) return dailyCapExceededResponse(quota.limit);

    const [rubric] = await db
      .select()
      .from(examRubrics)
      .where(and(eq(examRubrics.id, attempt.rubricId), eq(examRubrics.groupId, groupId)))
      .limit(1);
    if (!rubric) return jsonError("Not Found: Rubric not found", 404);

    let universityPresetText: string | undefined;
    if (rubric.presetId) {
      const [preset] = await db
        .select()
        .from(examUniversityPresets)
        .where(and(eq(examUniversityPresets.id, rubric.presetId), eq(examUniversityPresets.groupId, groupId)))
        .limit(1);
      universityPresetText = preset?.instructions;
    }

    const graded = await gradeBulletAnswer({
      questionText: rubric.questionText,
      studentBullets: validated,
      rubricPoints: rubric.points,
      universityPresetText,
    });

    const submittedAt = new Date();
    const totalSeconds = Math.max(0, Math.round((submittedAt.getTime() - new Date(attempt.startedAt).getTime()) / 1000));

    await db
      .update(examChallengeAttempts)
      .set({
        bullets: validated,
        tabSwitchCount,
        gradedPoints: graded.gradedPoints,
        score: graded.score,
        totalSeconds,
        gradingProvider: graded.provider,
        gradingModel: graded.model,
        submittedAt,
      })
      .where(and(eq(examChallengeAttempts.id, attempt.id), eq(examChallengeAttempts.groupId, groupId), eq(examChallengeAttempts.userId, userId)));

    const { resultsRevealed } = getChallengeWindowState(challenge.startTime, challenge.windowMinutes, submittedAt);
    if (!resultsRevealed) {
      return NextResponse.json({
        attemptId: attempt.id,
        submitted: true,
        resultsRevealed: false,
        tabSwitchCount,
        message: "Submitted! Scores and rubric feedback will be revealed once the challenge window closes.",
      });
    }

    return NextResponse.json({
      attemptId: attempt.id,
      submitted: true,
      resultsRevealed: true,
      score: graded.score,
      maxMarks: attempt.maxMarks,
      totalSeconds,
      tabSwitchCount,
      tabSwitchNotice: TAB_SWITCH_NOTICE,
      gradedPoints: graded.gradedPoints,
      sampleAnswer: rubric.sampleAnswer,
      provider: graded.provider,
      model: graded.model,
    });
  } catch (err) {
    if (err instanceof AiRouterError && err.code === "RATE_LIMITED") return jsonError(err.message, 429);
    console.error("Failed to submit peer challenge:", err);
    return jsonError("Internal Server Error: Failed to grade challenge", 500);
  }
}
