import type {
  MinimumPassPlan,
  NoteSectionLink,
  RankedTopicSummary,
} from "@/lib/exam-prep/blueprint/types";

export type { MinimumPassPlan, NoteSectionLink, RankedTopicSummary };

export interface BlueprintPaperItem {
  id: string;
  blueprintId: string;
  groupId: string;
  sourceAssetId: string | null;
  paperTitle: string;
  year: number;
  totalMarks: number;
  createdAt: string;
}

export interface BlueprintDetail {
  id: string;
  creatorId?: string;
  subject: string;
  title: string;
  passMark: number | null;
  paperCount: number;
  papers: BlueprintPaperItem[];
  rankedTopics: RankedTopicSummary[];
  minPassPlan: MinimumPassPlan;
}

export interface AccessibleAssetOption {
  id: string;
  title: string;
  fileType: string;
  canAccess?: boolean;
}

export interface BlueprintListResponse {
  blueprints: BlueprintDetail[];
}
