import { NextRequest, NextResponse } from "next/server";
import { eq, and, isNull, desc, inArray } from "drizzle-orm";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { assets, groups, memberships, SupportedFileType } from "@/models";
import {
  canAccessAsset,
  getGroupMembership,
  isGroupMember,
} from "@/lib/permissions";
import { notifyAssetUploaded } from "@/lib/notifications";
import { scheduleAssetIndexing } from "@/lib/rag/indexer";
import { checkRateLimit, rateLimitExceededResponse } from "@/lib/ratelimit";
import {
  MAX_FILE_SIZE_BYTES,
  deleteR2Object,
  isValidAssetR2Key,
  verifyUploadRegistrationToken,
  verifyUploadedR2Object,
} from "@/lib/r2";
import { parseJsonObject } from "@/lib/utils";

const VALID_FILE_TYPES: readonly SupportedFileType[] = [
  "pdf",
  "md",
  "pptx",
  "transcript",
];
const MAX_TITLE_LENGTH = 255;

const FILE_TYPE_MIME_MAP: Record<SupportedFileType, string> = {
  pdf: "application/pdf",
  md: "text/markdown; charset=utf-8",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  transcript: "text/plain; charset=utf-8",
};

interface CreateAssetRequest {
  groupId?: string;
  title?: string;
  fileType?: string;
  sizeBytes?: number;
  r2Key?: string;
  mimeType?: string;
  uploadToken?: string;
}

const errRes = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

// GET /api/assets?groupId=[groupId] or GET /api/assets?recent=true
export async function GET(req: NextRequest) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const { searchParams } = new URL(req.url);
  const groupId = searchParams.get("groupId");
  const isRecent = searchParams.get("recent") === "true";
  if (!groupId && !isRecent) {
    return errRes("Bad Request: groupId query parameter is required", 400);
  }

  const currentUserId = authResult.context.userId;

  try {
    if (isRecent) {
      // Fetch recent assets across all groups the user is an active member of
      const userMemberships = await db
        .select({ groupId: memberships.groupId })
        .from(memberships)
        .where(eq(memberships.userId, currentUserId));

      if (userMemberships.length === 0) {
        return NextResponse.json({ assets: [] }, { status: 200 });
      }

      const memberGroupIds = userMemberships.map((m) => m.groupId);
      const candidates = await db
        .select({
          id: assets.id,
          groupId: assets.groupId,
          groupName: groups.name,
          uploaderId: assets.uploaderId,
          title: assets.title,
          fileType: assets.fileType,
          sizeBytes: assets.sizeBytes,
          mimeType: assets.mimeType,
          indexStatus: assets.indexStatus,
          indexError: assets.indexError,
          indexedAt: assets.indexedAt,
          createdAt: assets.createdAt,
        })
        .from(assets)
        .innerJoin(groups, eq(assets.groupId, groups.id))
        .where(
          and(
            inArray(assets.groupId, memberGroupIds),
            isNull(assets.deletedAt),
            isNull(groups.deletedAt)
          )
        )
        .orderBy(desc(assets.createdAt))
        .limit(24);

      const accessFlags = await Promise.all(
        candidates.map((a) => canAccessAsset(currentUserId, a.id))
      );
      const recentAssets = candidates
        .filter((_, idx) => accessFlags[idx])
        .slice(0, 8);

      return NextResponse.json({ assets: recentAssets }, { status: 200 });
    }

    if (!groupId) {
      return errRes("Bad Request: groupId query parameter is required", 400);
    }

    // 1. Verify membership
    const membership = await getGroupMembership(currentUserId, groupId);
    if (!membership) {
      return errRes("Forbidden: You are not a member of this study group", 403);
    }

    // 2. Verify group exists and is not deleted
    const [group] = await db
      .select({ id: groups.id, creatorId: groups.creatorId })
      .from(groups)
      .where(and(eq(groups.id, groupId), isNull(groups.deletedAt)))
      .limit(1);

    if (!group) return errRes("Not Found: Study group not found", 404);

    // 3. Fetch all active assets for this group
    const groupAssets = await db
      .select()
      .from(assets)
      .where(and(eq(assets.groupId, groupId), isNull(assets.deletedAt)))
      .orderBy(desc(assets.createdAt));

    const isCreator =
      membership.role === "creator" || group.creatorId === currentUserId;

    // 4. Attach canAccess flag for each asset and redact r2Key when unauthorized
    const results = groupAssets.map((asset) => {
      const hasAccess =
        isCreator ||
        asset.uploaderId === currentUserId ||
        membership.assetAccess.includes(asset.id);
      return { ...asset, r2Key: hasAccess ? asset.r2Key : "", canAccess: hasAccess };
    });

    return NextResponse.json({ assets: results }, { status: 200 });
  } catch (error) {
    console.error("Failed to list group assets:", error);
    return errRes("Internal Server Error: Could not list assets", 500);
  }
}

// POST /api/assets - Register a new asset record after direct R2 upload
export async function POST(req: NextRequest) {
  const authResult = await requireAuth();
  if (!authResult.success) return authResult.response;

  const currentUserId = authResult.context.userId;
  const rateLimitResult = await checkRateLimit(`asset_create:${currentUserId}`, {
    windowMs: 60_000,
    maxRequests: 20,
  });
  if (!rateLimitResult.success) return rateLimitExceededResponse(rateLimitResult);

  const body = await parseJsonObject<CreateAssetRequest>(req);
  if (!body) {
    return errRes("Bad Request: Invalid JSON body", 400);
  }

  const { groupId, title, fileType, sizeBytes, r2Key, uploadToken } = body;

  // 1. Validation
  if (!groupId || typeof groupId !== "string") {
    return errRes("Validation Error: groupId is required", 400);
  }
  if (
    !title ||
    typeof title !== "string" ||
    !title.trim() ||
    title.trim().length > MAX_TITLE_LENGTH
  ) {
    return errRes(
      "Validation Error: title is required, non-empty, and at most 255 characters",
      400
    );
  }
  if (!fileType || !VALID_FILE_TYPES.includes(fileType as SupportedFileType)) {
    return errRes(
      `Validation Error: fileType must be one of: ${VALID_FILE_TYPES.join(", ")}`,
      400
    );
  }
  if (
    typeof sizeBytes !== "number" ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    sizeBytes > MAX_FILE_SIZE_BYTES
  ) {
    return errRes(
      `Validation Error: sizeBytes must be a positive integer <= ${MAX_FILE_SIZE_BYTES} bytes (5MB)`,
      400
    );
  }

  const trimmedKey = typeof r2Key === "string" ? r2Key.trim() : "";
  if (!isValidAssetR2Key(trimmedKey)) {
    return errRes("Validation Error: Invalid r2Key format", 400);
  }

  if (
    !uploadToken ||
    typeof uploadToken !== "string" ||
    !uploadToken.trim() ||
    !verifyUploadRegistrationToken(uploadToken, {
      r2Key: trimmedKey,
      groupId,
      userId: currentUserId,
      fileType,
      sizeBytes,
    })
  ) {
    return errRes("Forbidden: Invalid or expired upload token", 403);
  }

  try {
    // 2. Permission check: Caller must be a member of the group
    const isMember = await isGroupMember(currentUserId, groupId);
    if (!isMember) {
      return errRes("Forbidden: You are not a member of this study group", 403);
    }

    // 3. Verify group exists and is active
    const [group] = await db
      .select({ id: groups.id })
      .from(groups)
      .where(and(eq(groups.id, groupId), isNull(groups.deletedAt)))
      .limit(1);

    if (!group) return errRes("Not Found: Study group not found", 404);

    // 4. Reject if r2Key is already registered
    const [existingAsset] = await db
      .select({ id: assets.id })
      .from(assets)
      .where(eq(assets.r2Key, trimmedKey))
      .limit(1);

    if (existingAsset) {
      return errRes("Conflict: Storage key is already registered", 409);
    }

    // 5. Verify actual uploaded object size & content before registering
    const verification = await verifyUploadedR2Object(
      trimmedKey,
      fileType as SupportedFileType,
      sizeBytes
    );
    if (!verification.valid) {
      if (!verification.missing) {
        await deleteR2Object(trimmedKey).catch((delErr) => {
          console.error("Failed to delete invalid uploaded object:", delErr);
        });
      }
      return errRes(verification.error, 400);
    }

    // 6. Create asset in DB (derive mimeType strictly from fileType)
    let newAsset;
    try {
      const [inserted] = await db
        .insert(assets)
        .values({
          groupId,
          uploaderId: currentUserId,
          title: title.trim(),
          fileType: fileType as SupportedFileType,
          sizeBytes: verification.sizeBytes,
          r2Key: trimmedKey,
          mimeType: FILE_TYPE_MIME_MAP[fileType as SupportedFileType],
        })
        .returning();
      newAsset = inserted;
    } catch (insertErr: unknown) {
      const pgCode =
        (insertErr as { code?: string; cause?: { code?: string } })?.code ||
        (insertErr as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === "23505") {
        return errRes("Conflict: Storage key is already registered", 409);
      }
      throw insertErr;
    }

    if (!newAsset) {
      return errRes("Internal Server Error: Failed to create asset record", 500);
    }

    // Trigger notification to eligible group members
    await notifyAssetUploaded({
      groupId,
      assetId: newAsset.id,
      assetTitle: newAsset.title,
      uploaderUserId: currentUserId,
    });

    scheduleAssetIndexing(newAsset.id);

    return NextResponse.json({ asset: newAsset }, { status: 201 });
  } catch (error) {
    console.error("Failed to register asset:", error);
    return errRes("Internal Server Error: Could not register asset", 500);
  }
}
