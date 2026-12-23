import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { isGroupCreator } from "@/lib/permissions";
import { parsePyqText } from "@/lib/exam-prep/blueprint/pyq-parser";
import { proposeTopicLabels } from "@/lib/exam-prep/blueprint/topic-grouper";
import type { ParsedExamPaper } from "@/lib/exam-prep/blueprint/types";
import {
  LOUNGE_DAILY_AI_CAP,
  consumeLoungeAiDailyQuota,
  dailyCapExceededResponse,
} from "@/lib/exam-prep/challenges/daily-cap";
import { examBlueprints, examPaperQuestions, examPapers, type ExamBlueprint } from "@/models";
import {
  DEFAULT_PASS_MARK,
  buildBlueprintAnalysis,
  jsonError,
  loadAccessibleNoteContext,
  redactBlueprintPapers,
  resolvePaperSource,
  type PaperInput,
} from "./_helpers";

export interface ValidatedCreateBody {
  blueprintId: string | null;
  subject: string;
  title: string;
  passMark: number | null;
  papers: PaperInput[];
  useAi: boolean;
}

export function validateCreateBody(
  rawBody: unknown
): { ok: true; data: ValidatedCreateBody } | { ok: false; response: NextResponse } {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return { ok: false, response: jsonError("Bad Request: JSON object body required", 400) };
  }
  const body = rawBody as Record<string, unknown>;

  if (!Array.isArray(body.papers) || body.papers.length === 0 || body.papers.length > 20) {
    return { ok: false, response: jsonError("Validation Error: papers must be a non-empty array (max 20)", 400) };
  }
  for (const item of body.papers) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, response: jsonError("Validation Error: Each paper entry must be an object", 400) };
    }
  }
  if (
    body.passMark !== undefined &&
    body.passMark !== null &&
    (typeof body.passMark !== "number" || !Number.isInteger(body.passMark) || body.passMark < 0)
  ) {
    return { ok: false, response: jsonError("Validation Error: passMark must be a non-negative integer", 400) };
  }

  const blueprintId = typeof body.blueprintId === "string" && body.blueprintId.trim() ? body.blueprintId.trim() : null;
  let subject = "";
  let title = "";
  if (!blueprintId) {
    if (typeof body.subject !== "string" || !body.subject.trim()) {
      return { ok: false, response: jsonError("Validation Error: subject is required", 400) };
    }
    subject = body.subject.trim().slice(0, 120);
    title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 255) : `${subject} Pass Blueprint`.slice(0, 255);
  }

  return {
    ok: true,
    data: { blueprintId, subject, title, passMark: typeof body.passMark === "number" ? body.passMark : null, papers: body.papers as PaperInput[], useAi: body.useAi === true },
  };
}

export async function ingestBlueprintPapers(
  userId: string,
  groupId: string,
  input: ValidatedCreateBody
): Promise<NextResponse> {
  let existing: ExamBlueprint | undefined;
  if (input.blueprintId) {
    const [found] = await db.select().from(examBlueprints).where(and(eq(examBlueprints.id, input.blueprintId), eq(examBlueprints.groupId, groupId))).limit(1);
    if (!found) return jsonError("Not Found: Blueprint not found", 404);
    existing = found;

    if (input.passMark !== null) {
      const canEditPassMark =
        existing.creatorId === userId || (await isGroupCreator(userId, groupId));
      if (!canEditPassMark) {
        return jsonError(
          "Forbidden: Only the group creator or blueprint creator can update passMark",
          403
        );
      }
    }
  }

  const parsedEntries: Array<{ sourceAssetId: string | null; parsed: ParsedExamPaper }> = [];
  for (const paperInput of input.papers) {
    const resolved = await resolvePaperSource(userId, groupId, paperInput);
    if (!resolved.ok) return resolved.response;
    const parsed = parsePyqText(resolved.paper.rawText, {
      paperTitle: resolved.paper.paperTitle,
      year: resolved.paper.year,
      defaultMarks: resolved.paper.defaultMarks,
    });
    if (parsed.questions.length === 0) return jsonError("Validation Error: No parseable questions found in paper", 400);
    parsedEntries.push({ sourceAssetId: resolved.paper.sourceAssetId, parsed });
  }

  if (input.useAi) {
    const quota = await consumeLoungeAiDailyQuota(
      groupId,
      LOUNGE_DAILY_AI_CAP,
      undefined,
      input.papers.length
    );
    if (!quota.allowed) return dailyCapExceededResponse(quota.limit);
  }

  const { accessibleSet, noteChunks } = await loadAccessibleNoteContext(userId, groupId);
  const availableSections = Array.from(new Set(noteChunks.map((c) => c.section).filter(Boolean)));

  let blueprint = existing;
  if (!blueprint) {
    const [created] = await db.insert(examBlueprints).values({ groupId, creatorId: userId, subject: input.subject, title: input.title, passMark: input.passMark }).returning();
    if (!created) throw new Error("Failed to insert exam blueprint");
    blueprint = created;
  } else if (input.passMark !== null) {
    await db.update(examBlueprints).set({ passMark: input.passMark, updatedAt: new Date() }).where(and(eq(examBlueprints.id, blueprint.id), eq(examBlueprints.groupId, groupId)));
    blueprint = { ...blueprint, passMark: input.passMark };
  }

  for (const { sourceAssetId, parsed } of parsedEntries) {
    const labels = await proposeTopicLabels(parsed.questions, { availableSections, useAi: input.useAi });
    const totalMarks = parsed.questions.reduce((sum, q) => sum + q.marks, 0);
    const [insertedPaper] = await db
      .insert(examPapers)
      .values({ blueprintId: blueprint.id, groupId, sourceAssetId, paperTitle: parsed.paperTitle.slice(0, 255), year: parsed.year, totalMarks })
      .returning();
    if (!insertedPaper) throw new Error("Failed to insert exam paper");

    await db
      .insert(examPaperQuestions)
      .values(parsed.questions.map((q, idx) => ({ paperId: insertedPaper.id, blueprintId: blueprint.id, orderNum: q.orderNum, questionText: q.questionText, marks: q.marks, topic: (labels[idx] || q.topic || "General").slice(0, 180) })))
      .returning();
  }

  const [allPapers, allQuestions] = await Promise.all([
    db.select().from(examPapers).where(eq(examPapers.blueprintId, blueprint.id)),
    db.select().from(examPaperQuestions).where(eq(examPaperQuestions.blueprintId, blueprint.id)),
  ]);
  const redactedPapers = redactBlueprintPapers(allPapers, accessibleSet);
  const analysis = buildBlueprintAnalysis(redactedPapers, allQuestions, noteChunks, blueprint.passMark ?? DEFAULT_PASS_MARK);

  return NextResponse.json({ blueprint: { ...blueprint, paperCount: redactedPapers.length, papers: redactedPapers }, ...analysis }, { status: 201 });
}
