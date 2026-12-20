import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { users } from "./User";
import { groups } from "./Group";
import { examRubrics, GradedPointResult } from "./ExamGrader";

export const examChallenges = pgTable(
  "exam_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    rubricId: uuid("rubric_id")
      .references(() => examRubrics.id, { onDelete: "cascade" })
      .notNull(),
    creatorId: uuid("creator_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    mode: varchar("mode", { length: 20 }).notNull(), // '3_bullets' | '5_bullets'
    intensity: varchar("intensity", { length: 20 }).notNull(), // 'relaxed' | 'standard' | 'crunch'
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    windowMinutes: integer("window_minutes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("exam_challenges_group_start_idx").on(table.groupId, table.startTime),
  ]
);

export const examChallengeAttempts = pgTable(
  "exam_challenge_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    challengeId: uuid("challenge_id")
      .references(() => examChallenges.id, { onDelete: "cascade" })
      .notNull(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    rubricId: uuid("rubric_id")
      .references(() => examRubrics.id, { onDelete: "cascade" })
      .notNull(),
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
    totalSeconds: integer("total_seconds"),
    gradingProvider: varchar("grading_provider", { length: 30 }),
    gradingModel: varchar("grading_model", { length: 120 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("exam_challenge_attempts_user_challenge_idx").on(
      table.userId,
      table.challengeId
    ),
    index("exam_challenge_attempts_leaderboard_idx").on(
      table.challengeId,
      table.score,
      table.totalSeconds
    ),
  ]
);

export const loungeAiDailyUsage = pgTable(
  "lounge_ai_daily_usage",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupId: uuid("group_id")
      .references(() => groups.id, { onDelete: "cascade" })
      .notNull(),
    usageDate: varchar("usage_date", { length: 10 }).notNull(),
    callCount: integer("call_count").default(0).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("lounge_ai_daily_usage_group_date_idx").on(
      table.groupId,
      table.usageDate
    ),
  ]
);

export type ExamChallenge = typeof examChallenges.$inferSelect;
export type ExamChallengeAttempt = typeof examChallengeAttempts.$inferSelect;
export type LoungeAiDailyUsage = typeof loungeAiDailyUsage.$inferSelect;
