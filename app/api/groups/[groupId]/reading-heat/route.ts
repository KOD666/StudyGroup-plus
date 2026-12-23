import { NextRequest, NextResponse } from "next/server";
import { fail, groupGate } from "@/lib/study-api";
import { setSharingHeat } from "@/lib/study-data";
import { parseJsonObject } from "@/lib/utils";

// PUT { share: boolean } - the caller's own opt-in for this lounge
export async function PUT(req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const gate = await groupGate("reading_heat_optin", groupId);
  if (!gate.ok) return gate.response;
  const body = await parseJsonObject(req);
  if (!body || Object.keys(body).length !== 1 || typeof body.share !== "boolean") {
    return fail(400, "Expected { share: boolean }");
  }
  await setSharingHeat(groupId, gate.userId, body.share);
  return NextResponse.json({ sharing: body.share });
}
