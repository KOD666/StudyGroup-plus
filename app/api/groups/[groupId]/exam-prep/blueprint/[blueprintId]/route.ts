import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupCreator, isGroupMember } from "@/lib/permissions";
import { examBlueprints, examPaperQuestions, examPapers } from "@/models";
import {
  DEFAULT_PASS_MARK,
  buildBlueprintAnalysis,
  loadAccessibleNoteContext,
  redactBlueprintPapers,
  jsonError,
} from "../_helpers";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ groupId: string; blueprintId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId, blueprintId } = await params;
  if (!groupId || !blueprintId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  try {
    const userId = authResult.context.userId;
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const [blueprint] = await db
      .select()
      .from(examBlueprints)
      .where(and(eq(examBlueprints.id, blueprintId), eq(examBlueprints.groupId, groupId)))
      .limit(1);

    if (!blueprint) {
      return jsonError("Not Found: Blueprint not found", 404);
    }

    const passMarkParam = req.nextUrl.searchParams.get("passMark");
    let effectivePassMark = blueprint.passMark ?? DEFAULT_PASS_MARK;
    if (passMarkParam !== null) {
      const trimmed = passMarkParam.trim();
      const parsed = Number(trimmed);
      if (!trimmed || !Number.isInteger(parsed) || parsed < 0) {
        return jsonError("Validation Error: passMark must be a non-negative integer", 400);
      }
      effectivePassMark = parsed;
    }

    const [papers, questions, noteContext] = await Promise.all([
      db
        .select()
        .from(examPapers)
        .where(and(eq(examPapers.blueprintId, blueprintId), eq(examPapers.groupId, groupId))),
      db
        .select()
        .from(examPaperQuestions)
        .where(eq(examPaperQuestions.blueprintId, blueprintId)),
      loadAccessibleNoteContext(userId, groupId),
    ]);

    const redactedPapers = redactBlueprintPapers(papers, noteContext.accessibleSet);
    const analysis = buildBlueprintAnalysis(
      redactedPapers,
      questions,
      noteContext.noteChunks,
      effectivePassMark
    );

    return NextResponse.json({
      blueprint: {
        id: blueprint.id,
        subject: blueprint.subject,
        title: blueprint.title,
        passMark: blueprint.passMark,
        paperCount: redactedPapers.length,
        papers: redactedPapers,
      },
      ...analysis,
    });
  } catch (error) {
    console.error("Failed to fetch exam blueprint:", error);
    return jsonError("Internal Server Error: Failed to load blueprint", 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ groupId: string; blueprintId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId, blueprintId } = await params;
  if (!groupId || !blueprintId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  try {
    const userId = authResult.context.userId;
    const [member, creator] = await Promise.all([
      isGroupMember(userId, groupId),
      isGroupCreator(userId, groupId),
    ]);

    if (!member && !creator) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const [blueprint] = await db
      .select()
      .from(examBlueprints)
      .where(and(eq(examBlueprints.id, blueprintId), eq(examBlueprints.groupId, groupId)))
      .limit(1);

    if (!blueprint) {
      return jsonError("Not Found: Blueprint not found", 404);
    }

    if (!creator && blueprint.creatorId !== userId) {
      return jsonError(
        "Forbidden: Only the group creator or blueprint creator can delete this blueprint",
        403
      );
    }

    await db
      .delete(examBlueprints)
      .where(and(eq(examBlueprints.id, blueprintId), eq(examBlueprints.groupId, groupId)));

    return NextResponse.json({ deleted: true, blueprintId });
  } catch (error) {
    console.error("Failed to delete exam blueprint:", error);
    return jsonError("Internal Server Error: Failed to delete blueprint", 500);
  }
}
