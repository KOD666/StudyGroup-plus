import type { BulletGameMode, GradedPointResult, IntensityLevel } from "../bullet-game/types";

export type { BulletGameMode, ExamRubricItem, GradedPointResult, IntensityLevel } from "../bullet-game/types";
export type ChallengeStatus = "upcoming" | "open" | "closed";

export interface PeerChallengeItem {
  id: string; groupId: string; rubricId: string; creatorId: string;
  title: string; mode: BulletGameMode; intensity: IntensityLevel;
  startTime: string; windowMinutes: number; createdAt: string;
  questionText: string; maxMarks: number; status: ChallengeStatus;
  windowEnd: string; resultsRevealed: boolean;
  started: boolean; submitted: boolean; score: number | null;
}

export interface ChallengeStartResponse {
  attemptId: string; challengeId: string; questionText: string;
  mode: BulletGameMode; intensity: IntensityLevel;
  bulletCount: number; minBulletLength: number; timeLimitSeconds: number;
  startedAt: string; deadlineAt: string; tabSwitchNotice: string;
}

export interface ChallengeSubmitResponse {
  attemptId: string; submitted: boolean; resultsRevealed: boolean; tabSwitchCount: number;
  message?: string; score?: number; maxMarks?: number; totalSeconds?: number;
  tabSwitchNotice?: string; gradedPoints?: GradedPointResult[];
  sampleAnswer?: string | null; provider?: string; model?: string;
}

export interface ChallengeLeaderboardEntry {
  userId: string; userName: string; submittedAt: string | null;
  score: number | null; maxMarks: number; totalSeconds: number | null;
  tabSwitchCount: number; submitted: boolean; rank: number | null;
}

export interface ChallengeLeaderboardResponse {
  challenge: {
    id: string; title: string; mode: BulletGameMode; intensity: IntensityLevel;
    startTime: string; windowMinutes: number; status: ChallengeStatus;
    windowEnd: string; resultsRevealed: boolean; questionText?: string;
  };
  resultsRevealed: boolean;
  windowEnd?: string;
  leaderboard: ChallengeLeaderboardEntry[];
  gradedPoints?: GradedPointResult[] | null;
  sampleAnswer?: string | null;
  myAttempt?: ChallengeSubmitResponse | null;
}
