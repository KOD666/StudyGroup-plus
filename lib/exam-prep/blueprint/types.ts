export interface ParsedPaperQuestion {
  orderNum: number;
  questionText: string;
  marks: number;
  topic?: string;
}

export interface ParsedExamPaper {
  paperTitle: string;
  year: number;
  totalMarks: number;
  questions: ParsedPaperQuestion[];
}

export interface BlueprintQuestionRow {
  paperId: string;
  year: number;
  questionText: string;
  marks: number;
  topic: string;
}

export interface NoteSectionLink {
  assetId: string;
  title: string;
  section: string;
  pageStart: number | null;
  score: number;
}

export interface RankedTopicSummary {
  topic: string;
  papersAskedIn: number;
  totalPapers: number;
  years: number[];
  questionCount: number;
  totalMarks: number;
  averageMarks: number;
  weightedScore: number;
  observedFact: string;
  noteLinks: NoteSectionLink[];
}

export interface MinimumPassPlan {
  passMark: number;
  accumulatedObservedMarks: number;
  reachedPassMark: boolean;
  topics: RankedTopicSummary[];
  disclaimer: string;
}
