import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { users } from "./User";
import { groups } from "./Group";
import { assets } from "./Asset";

export interface RubricPointRecord {
  pointId: string;
  text: string;
  weight: number;
}

export interface GradedPointResult {
  pointId: string;
  text: string;
  weight: number;
  hit: boolean;
  quote: string;
  verified: boolean;
}

export const examUniversityPresets = pgTable(
  "exam_university_presets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    creatorId: uuid("creator_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    instructions: text("instructions").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("exam_presets_group_idx").on(table.groupId)]
);

export const examRubrics = pgTable(
  "exam_rubrics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    creatorId: uuid("creator_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    sourceAssetId: uuid("source_asset_id").references(() => assets.id, {
      onDelete: "set null",
    }),
    presetId: uuid("preset_id").references(() => examUniversityPresets.id, {
      onDelete: "set null",
    }),
    questionText: text("question_text").notNull(),
    sampleAnswer: text("sample_answer"),
    points: jsonb("points").$type<RubricPointRecord[]>().notNull(),
    maxMarks: integer("max_marks").notNull(),
    status: varchar("status", { length: 20 }).default("draft").notNull(), // 'draft' | 'published'
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("exam_rubrics_group_status_idx").on(table.groupId, table.status)]
);

export const examBulletAttempts = pgTable(
  "exam_bullet_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    rubricId: uuid("rubric_id")
      .references(() => examRubrics.id, { onDelete: "cascade" })
      .notNull(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    challengeId: uuid("challenge_id"),
    mode: varchar("mode", { length: 20 }).notNull(), // '3_bullets' | '5_bullets'
    intensity: varchar("intensity", { length: 20 }).notNull(), // 'relaxed' | 'standard' | 'crunch'
    timeLimitSeconds: integer("time_limit_seconds").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    bullets: jsonb("bullets").$type<string[]>(),
    tabSwitchCount: integer("tab_switch_count").default(0).notNull(),
    gradedPoints: jsonb("graded_points").$type<GradedPointResult[]>(),
    score: integer("score"),
    maxMarks: integer("max_marks").notNull(),
    gradingProvider: varchar("grading_provider", { length: 30 }),
    gradingModel: varchar("grading_model", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("exam_bullet_attempts_user_idx").on(table.userId, table.groupId),
    index("exam_bullet_attempts_rubric_idx").on(table.rubricId),
  ]
);

export type ExamUniversityPreset = typeof examUniversityPresets.$inferSelect;
export type ExamRubric = typeof examRubrics.$inferSelect;
export type ExamBulletAttempt = typeof examBulletAttempts.$inferSelect;
