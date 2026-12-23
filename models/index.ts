import { relations } from "drizzle-orm";
import { users } from "./User";
import { groups } from "./Group";
import { memberships } from "./Membership";
import { assets } from "./Asset";
import { assetChunks } from "./AssetChunk";
import { sessions } from "./Session";
import { groupMessages } from "./GroupMessage";
import { notifications } from "./Notification";
import { scheduledSessions } from "./ScheduledSession";
import { liveSessionMessages } from "./LiveSessionMessage";
import {
  quizQuestionSets,
  quizQuestions,
  quizContests,
  quizAttempts,
  quizAnswers,
} from "./Quiz";
import {
  examBlueprints,
  examPapers,
  examPaperQuestions,
} from "./ExamBlueprint";
import {
  examUniversityPresets,
  examRubrics,
  examBulletAttempts,
} from "./ExamGrader";
import { examAcronyms } from "./ExamAcronym";
import {
  examChallenges,
  examChallengeAttempts,
  loungeAiDailyUsage,
} from "./ExamChallenge";

export * from "./User";
export * from "./Group";
export * from "./Membership";
export * from "./Asset";
export * from "./AssetChunk";
export * from "./Session";
export * from "./GroupMessage";
export * from "./Notification";
export * from "./ScheduledSession";
export * from "./LiveSessionMessage";
export * from "./Quiz";
export * from "./ExamBlueprint";
export * from "./ExamGrader";
export * from "./ExamAcronym";
export * from "./ExamChallenge";
export * from "./RateLimit";
export * from "./StudySignals";

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(memberships),
  createdGroups: many(groups),
  uploadedAssets: many(assets),
  sentMessages: many(groupMessages),
  sentLiveMessages: many(liveSessionMessages),
  notifications: many(notifications),
  createdScheduledSessions: many(scheduledSessions),
}));

export const groupsRelations = relations(groups, ({ one, many }) => ({
  creator: one(users, {
    fields: [groups.creatorId],
    references: [users.id],
  }),
  memberships: many(memberships),
  assets: many(assets),
  sessions: many(sessions),
  messages: many(groupMessages),
  notifications: many(notifications),
  scheduledSessions: many(scheduledSessions),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  user: one(users, {
    fields: [memberships.userId],
    references: [users.id],
  }),
  group: one(groups, {
    fields: [memberships.groupId],
    references: [groups.id],
  }),
}));

export const assetsRelations = relations(assets, ({ one, many }) => ({
  group: one(groups, {
    fields: [assets.groupId],
    references: [groups.id],
  }),
  uploader: one(users, {
    fields: [assets.uploaderId],
    references: [users.id],
  }),
  chunks: many(assetChunks),
  sessions: many(sessions),
}));

export const assetChunksRelations = relations(assetChunks, ({ one }) => ({
  asset: one(assets, {
    fields: [assetChunks.assetId],
    references: [assets.id],
  }),
  group: one(groups, {
    fields: [assetChunks.groupId],
    references: [groups.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  group: one(groups, {
    fields: [sessions.groupId],
    references: [groups.id],
  }),
  asset: one(assets, {
    fields: [sessions.assetId],
    references: [assets.id],
  }),
  liveMessages: many(liveSessionMessages),
}));

export const groupMessagesRelations = relations(groupMessages, ({ one }) => ({
  group: one(groups, {
    fields: [groupMessages.groupId],
    references: [groups.id],
  }),
  sender: one(users, {
    fields: [groupMessages.senderId],
    references: [users.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  recipient: one(users, {
    fields: [notifications.recipientId],
    references: [users.id],
  }),
  group: one(groups, {
    fields: [notifications.groupId],
    references: [groups.id],
  }),
}));

export const scheduledSessionsRelations = relations(
  scheduledSessions,
  ({ one }) => ({
    group: one(groups, {
      fields: [scheduledSessions.groupId],
      references: [groups.id],
    }),
    creator: one(users, {
      fields: [scheduledSessions.creatorId],
      references: [users.id],
    }),
  })
);

export const liveSessionMessagesRelations = relations(
  liveSessionMessages,
  ({ one }) => ({
    session: one(sessions, {
      fields: [liveSessionMessages.sessionId],
      references: [sessions.id],
    }),
    sender: one(users, {
      fields: [liveSessionMessages.senderId],
      references: [users.id],
    }),
  })
);

export const quizQuestionSetsRelations = relations(
  quizQuestionSets,
  ({ one, many }) => ({
    group: one(groups, {
      fields: [quizQuestionSets.groupId],
      references: [groups.id],
    }),
    creator: one(users, {
      fields: [quizQuestionSets.creatorId],
      references: [users.id],
    }),
    questions: many(quizQuestions),
    contests: many(quizContests),
    attempts: many(quizAttempts),
  })
);

export const quizQuestionsRelations = relations(quizQuestions, ({ one, many }) => ({
  set: one(quizQuestionSets, {
    fields: [quizQuestions.setId],
    references: [quizQuestionSets.id],
  }),
  answers: many(quizAnswers),
}));

export const quizContestsRelations = relations(quizContests, ({ one, many }) => ({
  group: one(groups, {
    fields: [quizContests.groupId],
    references: [groups.id],
  }),
  set: one(quizQuestionSets, {
    fields: [quizContests.setId],
    references: [quizQuestionSets.id],
  }),
  creator: one(users, {
    fields: [quizContests.creatorId],
    references: [users.id],
  }),
  attempts: many(quizAttempts),
}));

export const quizAttemptsRelations = relations(quizAttempts, ({ one, many }) => ({
  user: one(users, {
    fields: [quizAttempts.userId],
    references: [users.id],
  }),
  contest: one(quizContests, {
    fields: [quizAttempts.contestId],
    references: [quizContests.id],
  }),
  set: one(quizQuestionSets, {
    fields: [quizAttempts.setId],
    references: [quizQuestionSets.id],
  }),
  answers: many(quizAnswers),
}));

export const quizAnswersRelations = relations(quizAnswers, ({ one }) => ({
  attempt: one(quizAttempts, {
    fields: [quizAnswers.attemptId],
    references: [quizAttempts.id],
  }),
  question: one(quizQuestions, {
    fields: [quizAnswers.questionId],
    references: [quizQuestions.id],
  }),
}));

export const examBlueprintsRelations = relations(
  examBlueprints,
  ({ one, many }) => ({
    group: one(groups, {
      fields: [examBlueprints.groupId],
      references: [groups.id],
    }),
    creator: one(users, {
      fields: [examBlueprints.creatorId],
      references: [users.id],
    }),
    papers: many(examPapers),
    questions: many(examPaperQuestions),
  })
);

export const examPapersRelations = relations(examPapers, ({ one, many }) => ({
  blueprint: one(examBlueprints, {
    fields: [examPapers.blueprintId],
    references: [examBlueprints.id],
  }),
  group: one(groups, {
    fields: [examPapers.groupId],
    references: [groups.id],
  }),
  sourceAsset: one(assets, {
    fields: [examPapers.sourceAssetId],
    references: [assets.id],
  }),
  questions: many(examPaperQuestions),
}));

export const examPaperQuestionsRelations = relations(
  examPaperQuestions,
  ({ one }) => ({
    paper: one(examPapers, {
      fields: [examPaperQuestions.paperId],
      references: [examPapers.id],
    }),
    blueprint: one(examBlueprints, {
      fields: [examPaperQuestions.blueprintId],
      references: [examBlueprints.id],
    }),
  })
);

export const examUniversityPresetsRelations = relations(
  examUniversityPresets,
  ({ one, many }) => ({
    group: one(groups, {
      fields: [examUniversityPresets.groupId],
      references: [groups.id],
    }),
    creator: one(users, {
      fields: [examUniversityPresets.creatorId],
      references: [users.id],
    }),
    rubrics: many(examRubrics),
  })
);

export const examRubricsRelations = relations(examRubrics, ({ one, many }) => ({
  group: one(groups, {
    fields: [examRubrics.groupId],
    references: [groups.id],
  }),
  creator: one(users, {
    fields: [examRubrics.creatorId],
    references: [users.id],
  }),
  sourceAsset: one(assets, {
    fields: [examRubrics.sourceAssetId],
    references: [assets.id],
  }),
  preset: one(examUniversityPresets, {
    fields: [examRubrics.presetId],
    references: [examUniversityPresets.id],
  }),
  attempts: many(examBulletAttempts),
}));

export const examBulletAttemptsRelations = relations(
  examBulletAttempts,
  ({ one }) => ({
    group: one(groups, {
      fields: [examBulletAttempts.groupId],
      references: [groups.id],
    }),
    rubric: one(examRubrics, {
      fields: [examBulletAttempts.rubricId],
      references: [examRubrics.id],
    }),
    user: one(users, {
      fields: [examBulletAttempts.userId],
      references: [users.id],
    }),
  })
);

export const examAcronymsRelations = relations(examAcronyms, ({ one }) => ({
  group: one(groups, {
    fields: [examAcronyms.groupId],
    references: [groups.id],
  }),
  asset: one(assets, {
    fields: [examAcronyms.assetId],
    references: [assets.id],
  }),
  creator: one(users, {
    fields: [examAcronyms.creatorId],
    references: [users.id],
  }),
}));

export const examChallengesRelations = relations(
  examChallenges,
  ({ one, many }) => ({
    group: one(groups, {
      fields: [examChallenges.groupId],
      references: [groups.id],
    }),
    rubric: one(examRubrics, {
      fields: [examChallenges.rubricId],
      references: [examRubrics.id],
    }),
    creator: one(users, {
      fields: [examChallenges.creatorId],
      references: [users.id],
    }),
    attempts: many(examChallengeAttempts),
  })
);

export const examChallengeAttemptsRelations = relations(
  examChallengeAttempts,
  ({ one }) => ({
    challenge: one(examChallenges, {
      fields: [examChallengeAttempts.challengeId],
      references: [examChallenges.id],
    }),
    group: one(groups, {
      fields: [examChallengeAttempts.groupId],
      references: [groups.id],
    }),
    user: one(users, {
      fields: [examChallengeAttempts.userId],
      references: [users.id],
    }),
    rubric: one(examRubrics, {
      fields: [examChallengeAttempts.rubricId],
      references: [examRubrics.id],
    }),
  })
);

export const loungeAiDailyUsageRelations = relations(
  loungeAiDailyUsage,
  ({ one }) => ({
    group: one(groups, {
      fields: [loungeAiDailyUsage.groupId],
      references: [groups.id],
    }),
  })
);
