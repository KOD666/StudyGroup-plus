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

export const examBlueprints = pgTable(
  "exam_blueprints",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    creatorId: uuid("creator_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    subject: varchar("subject", { length: 120 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    passMark: integer("pass_mark"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("exam_blueprints_group_idx").on(table.groupId)]
);

export const examPapers = pgTable(
  "exam_papers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    blueprintId: uuid("blueprint_id")
      .references(() => examBlueprints.id, { onDelete: "cascade" })
      .notNull(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    sourceAssetId: uuid("source_asset_id").references(() => assets.id, {
      onDelete: "set null",
    }),
    paperTitle: varchar("paper_title", { length: 255 }).notNull(),
    year: integer("year").notNull(),
    totalMarks: integer("total_marks").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("exam_papers_blueprint_year_idx").on(table.blueprintId, table.year),
  ]
);

export const examPaperQuestions = pgTable(
  "exam_paper_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    paperId: uuid("paper_id")
      .references(() => examPapers.id, { onDelete: "cascade" })
      .notNull(),
    blueprintId: uuid("blueprint_id")
      .references(() => examBlueprints.id, { onDelete: "cascade" })
      .notNull(),
    orderNum: integer("order_num").notNull(),
    questionText: text("question_text").notNull(),
    marks: integer("marks").notNull(),
    topic: varchar("topic", { length: 180 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("exam_paper_questions_blueprint_idx").on(table.blueprintId),
    index("exam_paper_questions_paper_idx").on(table.paperId, table.orderNum),
  ]
);

export type ExamBlueprint = typeof examBlueprints.$inferSelect;
export type NewExamBlueprint = typeof examBlueprints.$inferInsert;
export type ExamPaper = typeof examPapers.$inferSelect;
export type NewExamPaper = typeof examPapers.$inferInsert;
export type ExamPaperQuestion = typeof examPaperQuestions.$inferSelect;
export type NewExamPaperQuestion = typeof examPaperQuestions.$inferInsert;
