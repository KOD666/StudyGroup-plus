import {
  pgTable,
  uuid,
  text,
  smallint,
  timestamp,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./User";
import { groups } from "./Group";
import { assets } from "./Asset";

const userRef = () =>
  uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull();
const assetRef = () =>
  uuid("asset_id").references(() => assets.id, { onDelete: "cascade" }).notNull();
const groupRef = () =>
  uuid("group_id").references(() => groups.id, { onDelete: "cascade" }).notNull();
const at = (name: string) => timestamp(name, { withTimezone: true });

export const assetReviews = pgTable(
  "asset_reviews",
  {
    assetId: assetRef(),
    userId: userRef(),
    reviewedAt: at("reviewed_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.userId] })]
);

export const readingHeatOptins = pgTable(
  "reading_heat_optins",
  { groupId: groupRef(), userId: userRef() },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] })]
);

/** Presence only: one row per reader per section, no dwell time. */
export const readingHeat = pgTable(
  "reading_heat",
  {
    assetId: assetRef(),
    userId: userRef(),
    section: smallint("section").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.userId, t.section] })]
);

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: groupRef(),
    userId: userRef(),
    participantSid: text("participant_sid").notNull(),
    joinedAt: at("joined_at").notNull(),
    leftAt: at("left_at"),
  },
  (t) => [
    uniqueIndex("attendance_records_sid_idx").on(t.participantSid),
    index("attendance_records_group_joined_idx").on(t.groupId, t.joinedAt),
  ]
);
