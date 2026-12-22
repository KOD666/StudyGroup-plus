import { NextRequest, NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { examBlueprints, examPaperQuestions, examPapers } from "@/models";
import {
  DEFAULT_PASS_MARK,
  buildBlueprintAnalysis,
  loadAccessibleNoteContext,
  redactBlueprintPapers,
  jsonError,
} from "./_helpers";
import { ingestBlueprintPapers, validateCreateBody } from "./_ingest";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  try {
    const userId = authResult.context.userId;
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const blueprints = await db
      .select()
      .from(examBlueprints)
      .where(eq(examBlueprints.groupId, groupId));

    if (blueprints.length === 0) {
      return NextResponse.json({ blueprints: [] });
    }

    const bpIds = blueprints.map((b) => b.id);
    const [papers, questions, noteContext] = await Promise.all([
      db.select().from(examPapers).where(eq(examPapers.groupId, groupId)),
      db.select().from(examPaperQuestions).where(inArray(examPaperQuestions.blueprintId, bpIds)),
      loadAccessibleNoteContext(userId, groupId),
    ]);

    const redactedPapers = redactBlueprintPapers(papers, noteContext.accessibleSet);
    const result = blueprints.map((bp) => {
      const bpPapers = redactedPapers.filter((p) => p.blueprintId === bp.id);
      const bpQuestions = questions.filter((q) => q.blueprintId === bp.id);
      const analysis = buildBlueprintAnalysis(
        bpPapers,
        bpQuestions,
        noteContext.noteChunks,
        bp.passMark ?? DEFAULT_PASS_MARK
      );
      return {
        id: bp.id,
        subject: bp.subject,
        title: bp.title,
        passMark: bp.passMark,
        paperCount: bpPapers.length,
        papers: bpPapers,
        ...analysis,
      };
    });

    return NextResponse.json({ blueprints: result });
  } catch (error) {
    console.error("Failed to list exam blueprints:", error);
    return jsonError("Internal Server Error: Failed to load blueprints", 500);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ groupId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const userId = authResult.context.userId;
  const rateLimit = await checkRateLimit(`blueprint_create:${userId}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonError("Bad Request: Invalid JSON body", 400);
  }

  try {
    if (!(await isGroupMember(userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }

    const validated = validateCreateBody(rawBody);
    if (!validated.ok) return validated.response;

    return await ingestBlueprintPapers(userId, groupId, validated.data);
  } catch (error) {
    console.error("Failed to create exam blueprint:", error);
    return jsonError("Internal Server Error: Failed to process exam blueprint", 500);
  }
}
