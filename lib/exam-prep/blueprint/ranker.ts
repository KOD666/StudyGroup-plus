import { rankChunksWithBm25 } from "@/lib/rag/bm25";
import { BLUEPRINT_RANKING_CONFIG } from "./constants";
import type {
  BlueprintQuestionRow,
  NoteSectionLink,
  RankedTopicSummary,
} from "./types";

export interface BlueprintNoteChunk {
  id: string;
  assetId: string;
  title: string;
  section: string;
  pageStart: number | null;
  content: string;
}

/**
 * Computes exponential recency weight floored at minRecencyWeight.
 */
export function computeRecencyWeight(
  questionYear: number,
  newestYear: number
): number {
  const age = Math.max(0, newestYear - questionYear);
  return Math.max(
    BLUEPRINT_RANKING_CONFIG.minRecencyWeight,
    Math.pow(BLUEPRINT_RANKING_CONFIG.recencyDecayPerYear, age)
  );
}

function normalizeTopicKey(topic: string): string {
  const cleaned = topic.trim().replace(/\s+/g, " ").toLowerCase();
  return cleaned || "general topic";
}

function pickCleanestCasing(counts: Map<string, number>): string {
  let best = "General Topic";
  let bestCount = -1;
  let bestUpperCount = -1;

  for (const [label, count] of counts.entries()) {
    const upperCount = (label.match(/[A-Z]/g) ?? []).length;
    if (
      count > bestCount ||
      (count === bestCount && upperCount > bestUpperCount)
    ) {
      best = label;
      bestCount = count;
      bestUpperCount = upperCount;
    }
  }
  return best;
}

/**
 * Aggregates question rows case-insensitively by topic, computes observed
 * counts/marks and recency-weighted scores, attaches top 3 matching note
 * sections via BM25, and sorts deterministically.
 */
export function rankBlueprintTopics(
  rows: BlueprintQuestionRow[],
  options?: {
    totalPapers?: number;
    noteChunks?: BlueprintNoteChunk[];
  }
): RankedTopicSummary[] {
  if (rows.length === 0) return [];

  const newestYear = Math.max(...rows.map((r) => r.year));
  const distinctPaperCount = new Set(rows.map((r) => r.paperId)).size;
  const totalPapers = Math.max(1, options?.totalPapers ?? distinctPaperCount);
  const noteChunks = options?.noteChunks ?? [];

  const groups = new Map<
    string,
    {
      casingCounts: Map<string, number>;
      paperIds: Set<string>;
      years: Set<number>;
      rows: BlueprintQuestionRow[];
    }
  >();

  for (const row of rows) {
    const key = normalizeTopicKey(row.topic);
    const displayLabel = row.topic.trim().replace(/\s+/g, " ") || "General Topic";
    let group = groups.get(key);
    if (!group) {
      group = {
        casingCounts: new Map(),
        paperIds: new Set(),
        years: new Set(),
        rows: [],
      };
      groups.set(key, group);
    }
    group.casingCounts.set(
      displayLabel,
      (group.casingCounts.get(displayLabel) ?? 0) + 1
    );
    group.paperIds.add(row.paperId);
    group.years.add(row.year);
    group.rows.push(row);
  }

  const summaries: RankedTopicSummary[] = [];

  for (const group of groups.values()) {
    const topic = pickCleanestCasing(group.casingCounts);
    const papersAskedIn = group.paperIds.size;
    const years = Array.from(group.years).sort((a, b) => a - b);
    const questionCount = group.rows.length;
    const totalMarks = group.rows.reduce((sum, r) => sum + r.marks, 0);
    const averageMarks = Number((totalMarks / papersAskedIn).toFixed(2));

    const recencySum = group.rows.reduce(
      (sum, r) => sum + r.marks * computeRecencyWeight(r.year, newestYear),
      0
    );
    const weightedScore = Number(
      (
        recencySum +
        BLUEPRINT_RANKING_CONFIG.distinctPaperWeight * papersAskedIn
      ).toFixed(3)
    );

    const observedFact = `asked in ${papersAskedIn} of the last ${totalPapers} papers · ${totalMarks} marks across papers`;

    const queryText = `${topic} ${group.rows.map((r) => r.questionText).join(" ")}`;
    const noteLinks: NoteSectionLink[] =
      noteChunks.length > 0
        ? rankChunksWithBm25(queryText, noteChunks, { topK: 3 }).map(
            ({ chunk, score }) => ({
              assetId: chunk.assetId,
              title: chunk.title,
              section: chunk.section,
              pageStart: chunk.pageStart,
              score: Number(score.toFixed(4)),
            })
          )
        : [];

    summaries.push({
      topic,
      papersAskedIn,
      totalPapers,
      years,
      questionCount,
      totalMarks,
      averageMarks,
      weightedScore,
      observedFact,
      noteLinks,
    });
  }

  summaries.sort((a, b) => {
    if (b.weightedScore !== a.weightedScore) {
      return b.weightedScore - a.weightedScore;
    }
    if (b.totalMarks !== a.totalMarks) return b.totalMarks - a.totalMarks;
    if (b.papersAskedIn !== a.papersAskedIn) {
      return b.papersAskedIn - a.papersAskedIn;
    }
    return a.topic.localeCompare(b.topic);
  });

  return summaries;
}
