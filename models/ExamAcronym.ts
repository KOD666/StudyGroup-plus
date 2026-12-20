import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { users } from "./User";
import { groups } from "./Group";
import { assets } from "./Asset";

export const examAcronyms = pgTable(
  "exam_acronyms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    assetId: uuid("asset_id")
      .references(() => assets.id, { onDelete: "cascade" })
      .notNull(),
    creatorId: uuid("creator_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    acronym: varchar("acronym", { length: 32 }).notNull(),
    expansion: text("expansion").notNull(),
    sentence: text("sentence").notNull(),
    assetTitle: text("asset_title").notNull(),
    sourcePage: integer("source_page"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("exam_acronyms_group_idx").on(table.groupId),
    index("exam_acronyms_asset_idx").on(table.assetId),
  ]
);

export type ExamAcronym = typeof examAcronyms.$inferSelect;
export type NewExamAcronym = typeof examAcronyms.$inferInsert;
