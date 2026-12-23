import { NextRequest, NextResponse } from "next/server";
import { assetGate } from "@/lib/study-api";
import { markReviewed } from "@/lib/study-data";

// POST - the caller marks a document as reviewed now (no body; the server sets the date)
export async function POST(_req: NextRequest, { params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await params;
  const gate = await assetGate("asset_review", assetId);
  if (!gate.ok) return gate.response;
  const reviewedAt = await markReviewed(assetId, gate.userId);
  return NextResponse.json({ reviewedAt });
}
