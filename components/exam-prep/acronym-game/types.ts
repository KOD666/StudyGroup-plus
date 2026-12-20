import type { IntensityLevel } from "@/lib/exam-prep/grader/constants";

export type { IntensityLevel };

export interface AccessibleAssetOption {
  id: string;
  title: string;
  fileType: string;
  canAccess?: boolean;
}

export interface AcronymDeckPair {
  id: string;
  groupId: string;
  assetId: string;
  creatorId: string;
  acronym: string;
  expansion: string;
  sentence: string;
  assetTitle: string;
  sourcePage: number;
  createdAt: string;
}

export interface AcronymRoundAnswer {
  pair: AcronymDeckPair;
  userInput: string;
  correct: boolean;
}
