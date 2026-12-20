import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { getChallengeWindowState } from "@/lib/exam-prep/challenges/window";
import { rankChallengeLeaderboard } from "@/lib/exam-prep/challenges/scoring";
import {
  examChallengeAttempts,
  examChallenges,
  examRubrics,
  users,
} from "@/models";
import { jsonError } from "../../../_shared";

type RouteContext = { params: Promise<{ groupId: string; challengeId: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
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

    const [challenge] = await db
      .select()
      .from(examChallenges)
      .where(and(eq(examChallenges.id, challengeId), eq(examChallenges.groupId, groupId)))
      .limit(1);
    if (!challenge) return jsonError("Not Found: Challenge not found", 404);

    const windowState = getChallengeWindowState(
      challenge.startTime,
      challenge.windowMinutes
    );

    const rows = await db
      .select({
        attemptId: examChallengeAttempts.id,
        userId: examChallengeAttempts.userId,
        userName: users.name,
        score: examChallengeAttempts.score,
        maxMarks: examChallengeAttempts.maxMarks,
        totalSeconds: examChallengeAttempts.totalSeconds,
        tabSwitchCount: examChallengeAttempts.tabSwitchCount,
        gradedPoints: examChallengeAttempts.gradedPoints,
        submittedAt: examChallengeAttempts.submittedAt,
      })
      .from(examChallengeAttempts)
      .leftJoin(users, eq(examChallengeAttempts.userId, users.id))
      .where(
        and(
          eq(examChallengeAttempts.challengeId, challengeId),
          eq(examChallengeAttempts.groupId, groupId),
          isNotNull(examChallengeAttempts.submittedAt)
        )
      );

    const entries = rows.map((r) => ({
      userId: r.userId,
      userName: r.userName ?? "Participant",
      score: r.score,
      maxMarks: r.maxMarks,
      totalSeconds: r.totalSeconds,
      tabSwitchCount: r.tabSwitchCount,
      submittedAt: r.submittedAt,
    }));

    const leaderboard = rankChallengeLeaderboard(entries, windowState.resultsRevealed);

    let revealExtras: {
      gradedPoints: unknown;
      sampleAnswer: string | null;
    } | null = null;

    if (windowState.resultsRevealed) {
      const myRow = rows.find((r) => r.userId === userId);
      const [rubric] = await db
        .select({ sampleAnswer: examRubrics.sampleAnswer })
        .from(examRubrics)
        .where(
          and(eq(examRubrics.id, challenge.rubricId), eq(examRubrics.groupId, groupId))
        )
        .limit(1);

      revealExtras = {
        gradedPoints: myRow?.gradedPoints ?? null,
        sampleAnswer: rubric?.sampleAnswer ?? null,
      };
    }

    return NextResponse.json({
      challenge: {
        id: challenge.id,
        title: challenge.title,
        mode: challenge.mode,
        intensity: challenge.intensity,
        startTime: challenge.startTime,
        windowMinutes: challenge.windowMinutes,
        status: windowState.status,
        windowEnd: windowState.windowEnd,
        resultsRevealed: windowState.resultsRevealed,
      },
      resultsRevealed: windowState.resultsRevealed,
      leaderboard,
      ...(revealExtras ?? {}),
    });
  } catch (err) {
    console.error("Failed to load peer challenge leaderboard:", err);
    return jsonError("Internal Server Error: Failed to load leaderboard", 500);
  }
}
