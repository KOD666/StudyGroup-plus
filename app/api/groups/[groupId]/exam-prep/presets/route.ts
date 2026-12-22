import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { isGroupCreator, isGroupMember } from "@/lib/permissions";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { examUniversityPresets } from "@/models";
import { jsonError, parseJsonObject, trimNonEmpty } from "../_shared";

type RouteContext = { params: Promise<{ groupId: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  try {
    if (!(await isGroupMember(authResult.context.userId, groupId))) {
      return jsonError("Forbidden: You are not a member of this study group", 403);
    }
    const presets = await db
      .select()
      .from(examUniversityPresets)
      .where(eq(examUniversityPresets.groupId, groupId));
    return NextResponse.json({ presets });
  } catch (err) {
    console.error("Failed to list university presets:", err);
    return jsonError("Internal Server Error: Failed to load presets", 500);
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;

  try {
    const userId = authResult.context.userId;
    if (!(await isGroupCreator(userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can manage presets", 403);
    }
    const rateLimit = await checkRateLimit(`preset_create:${userId}`, { windowMs: 60_000, maxRequests: 30 });
    if (!rateLimit.success) return rateLimitExceededResponse(rateLimit);
    const name = trimNonEmpty(parsed.body.name, 120);
    const instructions = trimNonEmpty(parsed.body.instructions, 8000);
    if (!name || !instructions) {
      return jsonError("Validation Error: name and instructions are required", 400);
    }
    const [preset] = await db
      .insert(examUniversityPresets)
      .values({ groupId, creatorId: userId, name, instructions })
      .returning();
    return NextResponse.json({ preset }, { status: 201 });
  } catch (err) {
    console.error("Failed to create university preset:", err);
    return jsonError("Internal Server Error: Failed to create preset", 500);
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;

  try {
    if (!(await isGroupCreator(authResult.context.userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can manage presets", 403);
    }
    const presetId = trimNonEmpty(parsed.body.presetId, 128);
    if (!presetId) return jsonError("Validation Error: presetId is required", 400);

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    let changed = false;
    if (parsed.body.name !== undefined) {
      const name = trimNonEmpty(parsed.body.name, 120);
      if (!name) return jsonError("Validation Error: name must be non-empty", 400);
      updates.name = name;
      changed = true;
    }
    if (parsed.body.instructions !== undefined) {
      const instructions = trimNonEmpty(parsed.body.instructions, 8000);
      if (!instructions) return jsonError("Validation Error: instructions must be non-empty", 400);
      updates.instructions = instructions;
      changed = true;
    }
    if (!changed) return jsonError("Validation Error: No valid update fields provided", 400);

    const [preset] = await db
      .update(examUniversityPresets)
      .set(updates)
      .where(and(eq(examUniversityPresets.id, presetId), eq(examUniversityPresets.groupId, groupId)))
      .returning();
    if (!preset) return jsonError("Not Found: Preset not found", 404);
    return NextResponse.json({ preset });
  } catch (err) {
    console.error("Failed to update university preset:", err);
    return jsonError("Internal Server Error: Failed to update preset", 500);
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;
  const { groupId } = await params;
  if (!groupId) return jsonError("Bad Request: Missing groupId parameter", 400);

  let presetId = trimNonEmpty(req.nextUrl.searchParams.get("presetId"), 128);
  if (!presetId) {
    try {
      const raw = (await req.json()) as Record<string, unknown>;
      presetId = trimNonEmpty(raw?.presetId, 128);
    } catch {
      presetId = null;
    }
  }
  if (!presetId) return jsonError("Validation Error: presetId is required", 400);

  try {
    if (!(await isGroupCreator(authResult.context.userId, groupId))) {
      return jsonError("Forbidden: Only the lounge creator can manage presets", 403);
    }
    const [existing] = await db
      .select()
      .from(examUniversityPresets)
      .where(and(eq(examUniversityPresets.id, presetId), eq(examUniversityPresets.groupId, groupId)))
      .limit(1);
    if (!existing) return jsonError("Not Found: Preset not found", 404);

    await db
      .delete(examUniversityPresets)
      .where(and(eq(examUniversityPresets.id, presetId), eq(examUniversityPresets.groupId, groupId)));
    return NextResponse.json({ deleted: true, presetId });
  } catch (err) {
    console.error("Failed to delete university preset:", err);
    return jsonError("Internal Server Error: Failed to delete preset", 500);
  }
}
