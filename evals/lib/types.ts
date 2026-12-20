export interface RetrievalGoldItem {
  id: string;
  subject: string;
  question: string;
  relevantTargets: Array<{
    assetTitle: string;
    assetId?: string;
    page: number;
  }>;
  synthetic?: boolean;
}

export interface PaperQuestionGold {
  questionId: string;
  text: string;
  marks: number;
  topic: string;
}

export interface PaperGold {
  paperId: string;
  subject: string;
  year: number;
  questions: PaperQuestionGold[];
  synthetic?: boolean;
}

export interface GradingRubricPointGold {
  pointId: string;
  text: string;
  hit: boolean;
}

export interface GradingGoldItem {
  id: string;
  subject: string;
  question: string;
  maxMarks: number;
  studentBullets: string[];
  humanScore: number;
  points: GradingRubricPointGold[];
  isJunk?: boolean;
  synthetic?: boolean;
}

export interface AcronymSpotCheckItem {
  id: string;
  acronym: string;
  expansion: string;
  assetTitle: string;
  page: number;
  correct: boolean;
  traceable: boolean;
  synthetic?: boolean;
}

export interface BootstrapInterval {
  mean: number;
  lower: number;
  upper: number;
  n: number;
}

export interface MetricSummary {
  n: number;
  smallSample: boolean;
  rawNumerator?: number;
  rawDenominator?: number;
  value: number | null;
  ci95: BootstrapInterval | null;
}

export interface EvalRunResult {
  generatedAt: string;
  commit: string;
  branch: string;
  datasets: {
    retrieval: {
      present: boolean;
      n: number;
      smallSample: boolean;
      syntheticCount: number;
      metrics: Record<string, MetricSummary> | null;
      baseline: Record<string, MetricSummary> | null;
      note?: string;
    };
    blueprint: {
      present: boolean;
      n: number;
      smallSample: boolean;
      syntheticCount: number;
      metrics: Record<string, MetricSummary> | null;
      baselines: {
        randomTopics: Record<string, MetricSummary>;
        frequencyCount: Record<string, MetricSummary>;
      } | null;
      note?: string;
    };
    grader: {
      present: boolean;
      n: number;
      smallSample: boolean;
      syntheticCount: number;
      metrics: Record<string, MetricSummary> | null;
      junkCheck: { n: number; maxScore: number | null; meanScore: number | null } | null;
      note?: string;
    };
    acronyms: {
      present: boolean;
      n: number;
      smallSample: boolean;
      syntheticCount: number;
      metrics: Record<string, MetricSummary> | null;
      note?: string;
    };
  };
  benchmarks?: {
    sourceAssetTitle: string;
    pageCount: number;
    chunkCount: number;
    indexTimeMs: number;
    searchTimeMsMedian: number;
    heapUsedBytes: number;
    neonStoredBytes: number | null;
    tokensPerGroqCallAvg: number | null;
  } | null;
}
