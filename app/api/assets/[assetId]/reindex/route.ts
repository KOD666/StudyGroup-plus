import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { canAccessAsset, isGroupCreator } from "@/lib/permissions";
import { indexAssetChunks, toPlainIndexError } from "@/lib/rag/indexer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import { assets } from "@/models";

// POST /api/assets/[assetId]/reindex - Force re-index chunks for an asset
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ assetId: string }> }
) {
  const authResult = await requireAuth();
  if (!authResult.success) {
    return authResult.response;
  }

  const { assetId } = await params;
  if (!assetId) {
    return NextResponse.json(
      { error: "Bad Request: Missing assetId parameter" },
      { status: 400 }
    );
  }

  const currentUserId = authResult.context.userId;
  const rateLimitResult = await checkRateLimit(
    `asset_reindex:${currentUserId}:${assetId}`,
    { windowMs: 60_000, maxRequests: 5 }
  );
  if (!rateLimitResult.success) {
    return rateLimitExceededResponse(rateLimitResult);
  }

  try {
    const [asset] = await db
      .select({
        id: assets.id,
        groupId: assets.groupId,
        uploaderId: assets.uploaderId,
      })
      .from(assets)
      .where(and(eq(assets.id, assetId), isNull(assets.deletedAt)))
      .limit(1);

    if (!asset) {
      return NextResponse.json(
        { error: "Not Found: Asset not found" },
        { status: 404 }
      );
    }

    const hasAccess = await canAccessAsset(currentUserId, assetId);
    const isCreator = await isGroupCreator(currentUserId, asset.groupId);
    const isUploader = asset.uploaderId === currentUserId;

    if (!hasAccess || (!isCreator && !isUploader)) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Only the asset uploader or group creator can reindex this asset",
        },
        { status: 403 }
      );
    }

    try {
      const result = await indexAssetChunks(assetId, { force: true });
      return NextResponse.json(
        { indexed: result.indexed, skipped: result.skipped },
        { status: 200 }
      );
    } catch (indexErr) {
      const plainError = toPlainIndexError(indexErr);
      if (typeof (db as { update?: unknown }).update === "function") {
        await db
          .update(assets)
          .set({ indexStatus: "failed", indexError: plainError })
          .where(eq(assets.id, assetId))
          .catch(() => {});
      }
      return NextResponse.json(
        {
          error: plainError,
          indexStatus: "failed",
          indexError: plainError,
        },
        { status: 502 }
      );
    }
  } catch (error) {
    console.error("Failed to reindex asset:", error);
    return NextResponse.json(
      { error: "Internal Server Error: Could not reindex asset" },
      { status: 500 }
    );
  }
}
