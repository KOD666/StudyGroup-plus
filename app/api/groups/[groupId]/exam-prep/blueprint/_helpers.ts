import { NextResponse } from "next/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/permissions";
import { getR2Blob } from "@/lib/r2";
import { extractPdfTextWithOcr } from "@/lib/ocr/extract-text";
import { getAccessibleAssetIds, type RetrievedChunk } from "@/lib/rag/retriever";
import { rankBlueprintTopics } from "@/lib/exam-prep/blueprint/ranker";
import { computeMinimumPassTopics } from "@/lib/exam-prep/blueprint/min-pass";
import type { BlueprintQuestionRow } from "@/lib/exam-prep/blueprint/types";
import {
  assetChunks,
  assets,
  type ExamPaper,
  type ExamPaperQuestion,
} from "@/models";

export const DEFAULT_PASS_MARK = 40;
export const MAX_RAW_TEXT_CHARS = 80_000;

export interface PaperInput {
  paperTitle?: unknown;
  year?: unknown;
  assetId?: unknown;
  rawText?: unknown;
  defaultMarks?: unknown;
}

export interface ResolvedPaper {
  sourceAssetId: string | null;
  paperTitle?: string;
  year?: number;
  defaultMarks?: number;
  rawText: string;
}

export function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

export async function loadAccessibleNoteContext(
  userId: string,
  groupId: string
): Promise<{ accessibleSet: Set<string>; noteChunks: RetrievedChunk[] }> {
  const accessibleIds = await getAccessibleAssetIds(userId, groupId);
  const accessibleSet = new Set(accessibleIds);
  if (accessibleIds.length === 0) return { accessibleSet, noteChunks: [] };

  const noteChunks = await db
    .select({
      id: assetChunks.id,
      assetId: assetChunks.assetId,
      groupId: assetChunks.groupId,
      title: assetChunks.title,
      section: assetChunks.section,
      pageStart: assetChunks.pageStart,
      pageEnd: assetChunks.pageEnd,
      chunkIndex: assetChunks.chunkIndex,
      content: assetChunks.content,
      tokenEstimate: assetChunks.tokenEstimate,
    })
    .from(assetChunks)
    .where(
      and(
        inArray(assetChunks.assetId, accessibleIds),
        eq(assetChunks.groupId, groupId)
      )
    );

  return { accessibleSet, noteChunks };
}

export async function getAccessibleNoteChunks(
  userId: string,
  groupId: string
): Promise<RetrievedChunk[]> {
  const { noteChunks } = await loadAccessibleNoteContext(userId, groupId);
  return noteChunks;
}

export function redactBlueprintPapers(
  papers: ExamPaper[],
  accessibleSet: Set<string>
): ExamPaper[] {
  return papers.map((p) => ({
    ...p,
    sourceAssetId:
      p.sourceAssetId && accessibleSet.has(p.sourceAssetId)
        ? p.sourceAssetId
        : null,
  }));
}

export function buildBlueprintAnalysis(
  papers: ExamPaper[],
  questions: ExamPaperQuestion[],
  noteChunks: RetrievedChunk[],
  passMark: number
) {
  const yearByPaperId = new Map<string, number>();
  for (const p of papers) yearByPaperId.set(p.id, p.year);

  const rows: BlueprintQuestionRow[] = questions.map((q) => ({
    paperId: q.paperId,
    year: yearByPaperId.get(q.paperId) ?? new Date().getFullYear(),
    questionText: q.questionText,
    marks: q.marks,
    topic: q.topic,
  }));

  const rankedTopics = rankBlueprintTopics(rows, {
    totalPapers: papers.length,
    noteChunks,
  });
  const minPassPlan = computeMinimumPassTopics(rankedTopics, passMark);
  return { rankedTopics, minPassPlan };
}

export async function resolvePaperSource(
  userId: string,
  groupId: string,
  input: PaperInput
): Promise<{ ok: true; paper: ResolvedPaper } | { ok: false; response: NextResponse }> {
  const paperTitle =
    typeof input.paperTitle === "string" && input.paperTitle.trim()
      ? input.paperTitle.trim().slice(0, 255)
      : undefined;
  const year =
    typeof input.year === "number" && Number.isInteger(input.year) ? input.year : undefined;
  const defaultMarks =
    typeof input.defaultMarks === "number" &&
    Number.isInteger(input.defaultMarks) &&
    input.defaultMarks > 0
      ? input.defaultMarks
      : undefined;

  if (input.assetId !== undefined && input.assetId !== null) {
    if (typeof input.assetId !== "string" || !input.assetId.trim()) {
      return { ok: false, response: jsonError("Validation Error: Invalid assetId", 400) };
    }
    const assetId = input.assetId.trim();
    if (!(await canAccessAsset(userId, assetId))) {
      return { ok: false, response: jsonError("Forbidden: You do not have access to this asset", 403) };
    }

    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.id, assetId), eq(assets.groupId, groupId), isNull(assets.deletedAt)))
      .limit(1);
    if (!asset) {
      return { ok: false, response: jsonError("Not Found: Asset not found in this group", 404) };
    }

    const blob = await getR2Blob(asset.r2Key);
    if (!blob) {
      return { ok: false, response: jsonError("Internal Server Error: Failed to read asset", 500) };
    }

    const extracted =
      asset.fileType === "pdf"
        ? (await extractPdfTextWithOcr(new Uint8Array(blob.buffer))).fullText
        : blob.buffer.toString("utf-8");
    const rawText = extracted.trim().slice(0, MAX_RAW_TEXT_CHARS);
    if (!rawText) {
      return { ok: false, response: jsonError("Validation Error: Extracted paper text is empty", 400) };
    }

    return {
      ok: true,
      paper: { sourceAssetId: asset.id, paperTitle: paperTitle ?? asset.title.slice(0, 255), year, defaultMarks, rawText },
    };
  }

  if (typeof input.rawText !== "string" || !input.rawText.trim()) {
    return {
      ok: false,
      response: jsonError("Validation Error: Each paper requires assetId or non-empty rawText", 400),
    };
  }

  return {
    ok: true,
    paper: {
      sourceAssetId: null,
      paperTitle,
      year,
      defaultMarks,
      rawText: input.rawText.trim().slice(0, MAX_RAW_TEXT_CHARS),
    },
  };
}
