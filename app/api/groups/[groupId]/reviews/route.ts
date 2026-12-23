import { NextRequest, NextResponse } from "next/server";
import { groupGate } from "@/lib/study-api";
import { listReviews } from "@/lib/study-data";

// GET - the caller's own review dates in this lounge
export async function GET(_req: NextRequest, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const gate = await groupGate("asset_reviews", groupId);
  if (!gate.ok) return gate.response;
  return NextResponse.json({ reviews: await listReviews(groupId, gate.userId) });
}
