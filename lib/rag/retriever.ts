import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, type DatabaseInstance } from "@/lib/db";
import { getGroupMembership, isGroupCreator } from "@/lib/permissions";
import { assets, assetChunks } from "@/models";
import { rankChunksWithBm25, type Bm25ScoredResult } from "./bm25";

export interface RetrievedChunk {
  id: string;
  assetId: string;
  groupId: string;
  title: string;
  section: string;
  pageStart: number | null;
  pageEnd: number | null;
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
}

export interface RetrieveAccessibleChunksParams {
  userId: string;
  groupId: string;
  query: string;
  topK?: number;
  assetIds?: string[];
  database?: DatabaseInstance;
}

export interface RetrieveAccessibleChunksResult {
  results: Array<Bm25ScoredResult<RetrievedChunk>>;
  accessibleAssetCount: number;
  candidateChunkCount: number;
}

/**
 * Resolves the active (non-deleted) asset IDs in a group that a user is
 * permitted to access, mirroring `canAccessAsset`.
 */
export async function getAccessibleAssetIds(
  userId: string,
  groupId: string,
  database?: DatabaseInstance
): Promise<string[]> {
  const d = database ?? db;

  const [isCreator, membership] = await Promise.all([
    isGroupCreator(userId, groupId, d),
    getGroupMembership(userId, groupId, d),
  ]);

  if (!isCreator && !membership) {
    return [];
  }

  const activeAssets = await d
    .select({ id: assets.id, uploaderId: assets.uploaderId })
    .from(assets)
    .where(and(eq(assets.groupId, groupId), isNull(assets.deletedAt)));

  if (isCreator || membership?.role === "creator") {
    return activeAssets.map((asset) => asset.id);
  }

  const delegated = new Set(membership?.assetAccess ?? []);
  return activeAssets
    .filter((asset) => asset.uploaderId === userId || delegated.has(asset.id))
    .map((asset) => asset.id);
}

/**
 * Retrieves and BM25-ranks chunks strictly within the caller's accessible
 * assets in the target group.
 */
export async function retrieveAccessibleChunks(
  params: RetrieveAccessibleChunksParams
): Promise<RetrieveAccessibleChunksResult> {
  const d = params.database ?? db;
  const accessibleAssetIds = await getAccessibleAssetIds(
    params.userId,
    params.groupId,
    d
  );

  let allowedIds = accessibleAssetIds;
  if (params.assetIds?.length) {
    const requested = new Set(params.assetIds);
    allowedIds = accessibleAssetIds.filter((id) => requested.has(id));
  }

  if (allowedIds.length === 0) {
    return { results: [], accessibleAssetCount: 0, candidateChunkCount: 0 };
  }

  const rows: RetrievedChunk[] = await d
    .select({
      id: assetChunks.id,
      assetId: assetChunks.assetId,
      groupId: assetChunks.groupId,
      title: assetChunks.title,
      section: assetChunks.section,
      pageStart: assetChunks.pageStart,
      pageEnd: assetChunks.pageEnd,
      chunkIndex: assetChunks.chunkIndex,
      content: assetChunks.content,
      tokenEstimate: assetChunks.tokenEstimate,
    })
    .from(assetChunks)
    .where(
      and(
        inArray(assetChunks.assetId, allowedIds),
        eq(assetChunks.groupId, params.groupId)
      )
    );

  const results = rankChunksWithBm25(params.query, rows, {
    topK: params.topK,
  });

  return {
    results,
    accessibleAssetCount: allowedIds.length,
    candidateChunkCount: rows.length,
  };
}
