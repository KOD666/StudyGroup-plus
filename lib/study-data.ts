import { and, eq, gte, inArray, isNull, lt, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  assets,
  assetReviews,
  attendanceRecords,
  memberships,
  readingHeat,
  readingHeatOptins,
} from "@/models";

export async function getAssetGroupId(assetId: string): Promise<string | null> {
  const [row] = await db
    .select({ groupId: assets.groupId })
    .from(assets)
    .where(and(eq(assets.id, assetId), isNull(assets.deletedAt)))
    .limit(1);
  return row?.groupId ?? null;
}

export async function markReviewed(assetId: string, userId: string) {
  const reviewedAt = new Date();
  await db
    .insert(assetReviews)
    .values({ assetId, userId, reviewedAt })
    .onConflictDoUpdate({
      target: [assetReviews.assetId, assetReviews.userId],
      set: { reviewedAt },
    });
  return reviewedAt;
}

/** Only the caller's own review dates. */
export function listReviews(groupId: string, userId: string) {
  return db
    .select({ assetId: assetReviews.assetId, reviewedAt: assetReviews.reviewedAt })
    .from(assetReviews)
    .innerJoin(assets, eq(assetReviews.assetId, assets.id))
    .where(and(eq(assets.groupId, groupId), eq(assetReviews.userId, userId)));
}

export async function isSharingHeat(groupId: string, userId: string) {
  const rows = await db
    .select({ userId: readingHeatOptins.userId })
    .from(readingHeatOptins)
    .where(and(eq(readingHeatOptins.groupId, groupId), eq(readingHeatOptins.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/** Opting out also erases what the caller contributed in this lounge. */
export async function setSharingHeat(groupId: string, userId: string, share: boolean) {
  if (share) {
    await db.insert(readingHeatOptins).values({ groupId, userId }).onConflictDoNothing();
    return;
  }
  await db.transaction(async (tx) => {
    await tx
      .delete(readingHeatOptins)
      .where(and(eq(readingHeatOptins.groupId, groupId), eq(readingHeatOptins.userId, userId)));
    await tx.delete(readingHeat).where(
      and(
        eq(readingHeat.userId, userId),
        inArray(
          readingHeat.assetId,
          tx.select({ id: assets.id }).from(assets).where(eq(assets.groupId, groupId))
        )
      )
    );
  });
}

/**
 * Rows from other current members who are opted in. Today's (UTC) rows are held
 * back so nobody can watch the map change while a particular person reads.
 */
export function listHeatRows(assetId: string, groupId: string, viewerId: string) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return db
    .select({ userId: readingHeat.userId, section: readingHeat.section })
    .from(readingHeat)
    .innerJoin(
      readingHeatOptins,
      and(eq(readingHeatOptins.userId, readingHeat.userId), eq(readingHeatOptins.groupId, groupId))
    )
    .innerJoin(
      memberships,
      and(eq(memberships.userId, readingHeat.userId), eq(memberships.groupId, groupId))
    )
    .where(
      and(
        eq(readingHeat.assetId, assetId),
        ne(readingHeat.userId, viewerId),
        lt(readingHeat.createdAt, today)
      )
    );
}

export async function recordHeat(assetId: string, userId: string, sections: number[]) {
  await db
    .insert(readingHeat)
    .values(sections.map((section) => ({ assetId, userId, section })))
    .onConflictDoNothing();
}

export function listAttendance(groupId: string, since: Date) {
  return db
    .select({
      userId: attendanceRecords.userId,
      joinedAt: attendanceRecords.joinedAt,
      leftAt: attendanceRecords.leftAt,
    })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.groupId, groupId), gte(attendanceRecords.joinedAt, since)));
}

export interface Connection {
  groupId: string;
  userId: string;
  participantSid: string;
  joinedAt: Date;
}

export async function recordJoin(connection: Connection) {
  await db.insert(attendanceRecords).values(connection).onConflictDoNothing();
}

/** Upsert, so a leave that arrives before its join still produces a full record. */
export async function recordLeave(connection: Connection, leftAt: Date) {
  await db
    .insert(attendanceRecords)
    .values({ ...connection, leftAt })
    .onConflictDoUpdate({ target: attendanceRecords.participantSid, set: { leftAt } });
}

export async function closeRoom(groupId: string, at: Date) {
  await db
    .update(attendanceRecords)
    .set({ leftAt: at })
    .where(
      and(
        eq(attendanceRecords.groupId, groupId),
        isNull(attendanceRecords.leftAt),
        lte(attendanceRecords.joinedAt, at)
      )
    );
}
