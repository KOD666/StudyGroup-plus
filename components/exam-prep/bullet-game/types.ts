import type { BulletGameMode, GameInputMode, IntensityLevel } from "@/lib/exam-prep/grader/constants";
import type { GradedPointResult, RubricPointRecord } from "@/models/ExamGrader";
export type { BulletGameMode, GameInputMode, GradedPointResult, IntensityLevel, RubricPointRecord };

export interface AccessibleAssetOption {
  id: string; title: string; fileType: string; canAccess?: boolean;
}

export interface UniversityPresetItem {
  id: string; groupId: string; creatorId: string;
  name: string; instructions: string; createdAt: string; updatedAt: string;
}

export interface ExamRubricItem {
  id: string; groupId: string; creatorId?: string;
  sourceAssetId?: string | null; presetId: string | null;
  questionText: string; sampleAnswer?: string | null;
  points?: RubricPointRecord[]; maxMarks: number;
  pointCount: number; status: "draft" | "published"; createdAt: string;
}

export interface BulletAttemptStartResponse {
  attemptId: string; rubricId: string; questionText: string;
  mode: BulletGameMode; intensity: IntensityLevel;
  inputMode?: GameInputMode;
  bulletCount: number; minBulletLength: number; timeLimitSeconds: number;
  startedAt: string; deadlineAt: string; tabSwitchNotice: string;
}

export interface BulletAttemptSubmitResponse {
  attemptId: string; score: number; maxMarks: number;
  tabSwitchCount: number; tabSwitchNotice: string;
  gradedPoints: GradedPointResult[];
  sampleAnswer: string | null; provider: string; model: string;
}
