import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupCreator } from "@/lib/permissions";
import { examRubrics, examUniversityPresets } from "@/models";
import {
  jsonError,
  parseJsonObject,
  trimNonEmpty,
  validateRubricPoints,
} from "../../_shared";

type RouteContext = { params: Promise<{ groupId: string; rubricId: string }> };

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId, rubricId } = await params;
  if (!groupId || !rubricId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;

  try {
    if (!(await isGroupCreator(authResult.context.userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can edit rubrics", 403);
    }

    const [existing] = await db
      .select()
      .from(examRubrics)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)))
      .limit(1);
    if (!existing) return jsonError("Not Found: Rubric not found", 404);

    const body = parsed.body;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    let changed = false;

    if (body.questionText !== undefined) {
      const qt = trimNonEmpty(body.questionText, 4000);
      if (!qt) return jsonError("Validation Error: questionText must be non-empty", 400);
      updates.questionText = qt;
      changed = true;
    }

    if (body.points !== undefined) {
      const pts = validateRubricPoints(body.points);
      if (!pts) return jsonError("Validation Error: Invalid rubric points", 400);
      updates.points = pts;
      updates.maxMarks = pts.reduce((sum, p) => sum + p.weight, 0);
      changed = true;
    } else {
      updates.maxMarks = existing.points.reduce((sum, p) => sum + p.weight, 0);
    }

    if (body.sampleAnswer !== undefined) {
      if (body.sampleAnswer !== null && typeof body.sampleAnswer !== "string") {
        return jsonError("Validation Error: sampleAnswer must be a string or null", 400);
      }
      updates.sampleAnswer = body.sampleAnswer === null ? null : body.sampleAnswer.trim().slice(0, 12000);
      changed = true;
    }

    if (body.presetId !== undefined) {
      if (body.presetId === null) {
        updates.presetId = null;
      } else {
        const pid = trimNonEmpty(body.presetId, 128);
        if (!pid) return jsonError("Validation Error: Invalid presetId", 400);
        const [preset] = await db
          .select()
          .from(examUniversityPresets)
          .where(and(eq(examUniversityPresets.id, pid), eq(examUniversityPresets.groupId, groupId)))
          .limit(1);
        if (!preset) return jsonError("Not Found: Preset not found", 404);
        updates.presetId = pid;
      }
      changed = true;
    }

    if (body.status !== undefined) {
      if (body.status !== "draft" && body.status !== "published") {
        return jsonError("Validation Error: status must be 'draft' or 'published'", 400);
      }
      updates.status = body.status;
      changed = true;
    }

    if (!changed) return jsonError("Validation Error: No valid update fields provided", 400);

    const [rubric] = await db
      .update(examRubrics)
      .set(updates)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)))
      .returning();

    return NextResponse.json({ rubric });
  } catch (err) {
    console.error("Failed to update exam rubric:", err);
    return jsonError("Internal Server Error: Failed to update rubric", 500);
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId, rubricId } = await params;
  if (!groupId || !rubricId) {
    return jsonError("Bad Request: Missing route parameters", 400);
  }

  try {
    if (!(await isGroupCreator(authResult.context.userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can delete rubrics", 403);
    }

    const [existing] = await db
      .select()
      .from(examRubrics)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)))
      .limit(1);
    if (!existing) return jsonError("Not Found: Rubric not found", 404);

    await db
      .delete(examRubrics)
      .where(and(eq(examRubrics.id, rubricId), eq(examRubrics.groupId, groupId)));

    return NextResponse.json({ deleted: true, rubricId });
  } catch (err) {
    console.error("Failed to delete exam rubric:", err);
    return jsonError("Internal Server Error: Failed to delete rubric", 500);
  }
}
