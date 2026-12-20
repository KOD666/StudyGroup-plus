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
import { examBulletAttempts, examRubrics, examUniversityPresets } from "@/models";
import { jsonError, parseJsonObject } from "../../../_shared";

type RouteContext = { params: Promise<{ groupId: string; attemptId: string }> };

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId, attemptId } = await params;
  if (!groupId || !attemptId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  const userId = authResult.context.userId;

  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const rateLimit = checkRateLimit(`bullet_grade:${userId}`, {
      windowMs: 60_000,
      maxRequests: 15,
    });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

    const parsed = await parseJsonObject(req);
    if (!parsed.ok) return parsed.response;

    const [attempt] = await db
      .select()
      .from(examBulletAttempts)
      .where(
        and(
          eq(examBulletAttempts.id, attemptId),
          eq(examBulletAttempts.groupId, groupId),
          eq(examBulletAttempts.userId, userId)
        )
      )
      .limit(1);
    if (!attempt) return jsonError("Not Found: Attempt not found", 404);

    if (attempt.submittedAt !== null && attempt.submittedAt !== undefined) {
      return jsonError("Attempt has already been submitted.", 409);
    }

    if (Date.now() > new Date(attempt.deadlineAt).getTime() + DEADLINE_GRACE_MS) {
      return jsonError("Time limit expired on server.", 409);
    }

    const modeCfg = BULLET_GAME_MODES[attempt.mode as BulletGameMode];
    if (!modeCfg) return jsonError("Invalid attempt mode.", 400);

    const rawBullets = parsed.body.bullets;
    if (!Array.isArray(rawBullets) || rawBullets.length !== modeCfg.bulletCount) {
      return jsonError(
        `Validation Error: Expected exactly ${modeCfg.bulletCount} bullets`,
        400
      );
    }

    const trimmedBullets: string[] = [];
    for (const item of rawBullets) {
      if (typeof item !== "string") {
        return jsonError("Validation Error: Each bullet must be a string", 400);
      }
      const b = item.trim();
      if (b.length < MIN_BULLET_LENGTH || b.length > MAX_BULLET_LENGTH) {
        return jsonError(
          `Validation Error: Each bullet must be ${MIN_BULLET_LENGTH}..${MAX_BULLET_LENGTH} characters`,
          400
        );
      }
      trimmedBullets.push(b);
    }

    const rawSwitches = parsed.body.tabSwitchCount;
    const tabSwitchCount =
      typeof rawSwitches === "number" && Number.isFinite(rawSwitches)
        ? Math.max(0, Math.floor(rawSwitches))
        : 0;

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
        .where(
          and(
            eq(examUniversityPresets.id, rubric.presetId),
            eq(examUniversityPresets.groupId, groupId)
          )
        )
        .limit(1);
      universityPresetText = preset?.instructions;
    }

    const graded = await gradeBulletAnswer({
      questionText: rubric.questionText,
      studentBullets: trimmedBullets,
      rubricPoints: rubric.points,
      universityPresetText,
    });

    const submittedAt = new Date();
    await db
      .update(examBulletAttempts)
      .set({
        bullets: trimmedBullets,
        tabSwitchCount,
        gradedPoints: graded.gradedPoints,
        score: graded.score,
        gradingProvider: graded.provider,
        gradingModel: graded.model,
        submittedAt,
      })
      .where(
        and(
          eq(examBulletAttempts.id, attemptId),
          eq(examBulletAttempts.groupId, groupId),
          eq(examBulletAttempts.userId, userId)
        )
      );

    return NextResponse.json({
      attemptId: attempt.id,
      score: graded.score,
      maxMarks: attempt.maxMarks,
      tabSwitchCount,
      tabSwitchNotice: TAB_SWITCH_NOTICE,
      gradedPoints: graded.gradedPoints,
      sampleAnswer: rubric.sampleAnswer,
      provider: graded.provider,
      model: graded.model,
    });
  } catch (err) {
    if (err instanceof AiRouterError && err.code === "RATE_LIMITED") {
      return jsonError(err.message, 429);
    }
    console.error("Failed to submit bullet game attempt:", err);
    return jsonError("Internal Server Error: Failed to grade attempt", 500);
  }
}
