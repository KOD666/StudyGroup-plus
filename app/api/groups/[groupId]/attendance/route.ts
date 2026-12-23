import { NextRequest, NextResponse } from "next/server";
import { groupGate } from "@/lib/study-api";
import { listAttendance } from "@/lib/study-data";
import { studyWeeks } from "@/lib/study-signals";

// GET - the caller's own study time, plus how many days the lounge met. No identities.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const gate = await groupGate("attendance", groupId);
  if (!gate.ok) return gate.response;
  const since = new Date(Date.now() - 8 * 7 * 86_400_000);
  const spans = await listAttendance(groupId, since);
  return NextResponse.json({ weeks: studyWeeks(spans, gate.userId) });
}
