import { NextRequest, NextResponse } from "next/server";
import { assetGate, fail } from "@/lib/study-api";
import { isSharingHeat, listHeatRows, recordHeat } from "@/lib/study-data";
import { aggregateHeat, HEAT_MIN_READERS, HEAT_SECTIONS } from "@/lib/study-signals";
import { parseJsonObject } from "@/lib/utils";

type Context = { params: Promise<{ assetId: string }> };

// GET - anonymous aggregate levels, or null under the minimum group size
export async function GET(_req: NextRequest, { params }: Context) {
  const { assetId } = await params;
  const gate = await assetGate("reading_heat", assetId);
  if (!gate.ok) return gate.response;
  const [sharing, rows] = await Promise.all([
    isSharingHeat(gate.groupId, gate.userId),
    listHeatRows(assetId, gate.groupId, gate.userId),
  ]);
  return NextResponse.json({
    sharing,
    minReaders: HEAT_MIN_READERS,
    levels: aggregateHeat(rows),
  });
}

// POST { sections: number[] } - only for callers who opted in
export async function POST(req: NextRequest, { params }: Context) {
  const { assetId } = await params;
  const gate = await assetGate("reading_heat_write", assetId);
  if (!gate.ok) return gate.response;

  const body = await parseJsonObject(req);
  const sections = body?.sections;
  if (
    !body ||
    Object.keys(body).length !== 1 ||
    !Array.isArray(sections) ||
    sections.length < 1 ||
    sections.length > HEAT_SECTIONS ||
    !sections.every((s) => Number.isInteger(s) && s >= 0 && s < HEAT_SECTIONS)
  ) {
    return fail(400, "Invalid sections");
  }
  if (!(await isSharingHeat(gate.groupId, gate.userId))) {
    return fail(403, "Reading heat sharing is off");
  }
  await recordHeat(assetId, gate.userId, [...new Set(sections as number[])]);
  return NextResponse.json({ success: true });
}
