import { NextRequest, NextResponse } from "next/server";
import type { ExamRubric, RubricPointRecord } from "@/models";

export function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status });
}

export async function parseJsonObject(
  req: NextRequest
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: NextResponse }
> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: jsonError("Bad Request: Invalid JSON body", 400) };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, response: jsonError("Bad Request: JSON object body required", 400) };
  }
  return { ok: true, body: raw as Record<string, unknown> };
}

export function trimNonEmpty(val: unknown, maxLen: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export function sanitizeRubricForTaker(r: ExamRubric) {
  return {
    id: r.id,
    groupId: r.groupId,
    questionText: r.questionText,
    presetId: r.presetId,
    maxMarks: r.maxMarks,
    pointCount: r.points.length,
    status: r.status,
    createdAt: r.createdAt,
  };
}

export function validateRubricPoints(raw: unknown): RubricPointRecord[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return null;
  const out: RubricPointRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const obj = item as Record<string, unknown>;
    const pointId = trimNonEmpty(obj.pointId, 64);
    const text = trimNonEmpty(obj.text, 500);
    if (
      !pointId ||
      !text ||
      typeof obj.weight !== "number" ||
      !Number.isInteger(obj.weight) ||
      obj.weight < 1
    ) {
      return null;
    }
    out.push({ pointId, text, weight: obj.weight });
  }
  return out;
}
