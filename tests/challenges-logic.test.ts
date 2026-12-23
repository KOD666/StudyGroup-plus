import { describe, it, expect, vi, beforeEach } from "vitest";
import { getChallengeWindowState } from "@/lib/exam-prep/challenges/window";
import {
  rankChallengeLeaderboard,
  type ChallengeLeaderboardEntry,
} from "@/lib/exam-prep/challenges/scoring";
import {
  LOUNGE_DAILY_AI_CAP,
  getUtcDateKey,
  consumeLoungeAiDailyQuota,
  resetInMemoryDailyQuotas,
  dailyCapExceededResponse,
} from "@/lib/exam-prep/challenges/daily-cap";
import type { DatabaseInstance } from "@/lib/db";

describe("Peer Challenges window state", () => {
  const start = "2026-05-01T10:00:00.000Z";

  it("returns upcoming before startTime with resultsRevealed=false", () => {
    const state = getChallengeWindowState(start, 30, new Date("2026-05-01T09:59:59.000Z"));
    expect(state.status).toBe("upcoming");
    expect(state.resultsRevealed).toBe(false);
    expect(state.windowEnd.toISOString()).toBe("2026-05-01T10:30:00.000Z");
  });

  it("returns open at startTime and before windowEnd with resultsRevealed=false", () => {
    const atStart = getChallengeWindowState(new Date(start), 30, new Date("2026-05-01T10:00:00.000Z"));
    expect(atStart.status).toBe("open");
    expect(atStart.resultsRevealed).toBe(false);

    const mid = getChallengeWindowState(start, 30, new Date("2026-05-01T10:29:59.999Z"));
    expect(mid.status).toBe("open");
    expect(mid.resultsRevealed).toBe(false);
  });

  it("returns closed at and after windowEnd with resultsRevealed=true", () => {
    const atEnd = getChallengeWindowState(start, 30, new Date("2026-05-01T10:30:00.000Z"));
    expect(atEnd.status).toBe("closed");
    expect(atEnd.resultsRevealed).toBe(true);

    const after = getChallengeWindowState(start, 30, new Date("2026-05-01T11:00:00.000Z"));
    expect(after.status).toBe("closed");
    expect(after.resultsRevealed).toBe(true);
  });
});

describe("Peer Challenges leaderboard ranking & masking", () => {
  const entries: ChallengeLeaderboardEntry[] = [
    { userId: "u1", userName: "Alice", submittedAt: "2026-05-01T10:15:00.000Z", score: 8, maxMarks: 10, totalSeconds: 90, tabSwitchCount: 1 },
    { userId: "u2", userName: "Bob", submittedAt: "2026-05-01T10:12:00.000Z", score: 8, maxMarks: 10, totalSeconds: 60, tabSwitchCount: 0 },
    { userId: "u3", userName: "Cara", submittedAt: "2026-05-01T10:10:00.000Z", score: 8, maxMarks: 10, totalSeconds: 60, tabSwitchCount: 2 },
    { userId: "u4", userName: "Dan", submittedAt: null, score: null, maxMarks: 10, totalSeconds: null, tabSwitchCount: 0 },
    { userId: "u5", userName: "Eve", submittedAt: "2026-05-01T10:20:00.000Z", score: 10, maxMarks: 10, totalSeconds: 110, tabSwitchCount: 0 },
  ];

  it("masks scores to null before resultsRevealed while preserving submission metadata", () => {
    const masked = rankChallengeLeaderboard(entries, false);
    expect(masked).toHaveLength(5);
    for (const row of masked) {
      expect(row.score).toBeNull();
      expect(row.rank).toBeNull();
    }
    const dan = masked.find((r) => r.userId === "u4");
    const eve = masked.find((r) => r.userId === "u5");
    expect(dan).toMatchObject({ userId: "u4", userName: "Dan", submitted: false, maxMarks: 10, tabSwitchCount: 0 });
    expect(eve).toMatchObject({ userId: "u5", userName: "Eve", submitted: true, maxMarks: 10, tabSwitchCount: 0 });
  });

  it("sorts by score DESC, totalSeconds ASC, submittedAt ASC, puts unsubmitted last, and sets 1-indexed rank", () => {
    const ranked = rankChallengeLeaderboard(entries, true);
    expect(ranked.map((r) => [r.userId, r.rank, r.score, r.submitted])).toEqual([
      ["u5", 1, 10, true],
      ["u3", 2, 8, true],
      ["u2", 3, 8, true],
      ["u1", 4, 8, true],
      ["u4", null, null, false],
    ]);
  });
});

describe("Lounge daily AI cap", () => {
  beforeEach(() => {
    resetInMemoryDailyQuotas();
  });

  it("formats UTC date keys and enforces default cap of 100 in memory fallback", async () => {
    expect(LOUNGE_DAILY_AI_CAP).toBe(100);
    expect(getUtcDateKey(new Date("2026-12-20T23:59:59.000Z"))).toBe("2026-12-20");

    const mockNoExecDb = {} as DatabaseInstance;
    const first = await consumeLoungeAiDailyQuota("g1", 2, mockNoExecDb);
    expect(first).toEqual({ allowed: true, remaining: 1, limit: 2, usageDate: getUtcDateKey() });

    const second = await consumeLoungeAiDailyQuota("g1", 2, mockNoExecDb);
    expect(second).toEqual({ allowed: true, remaining: 0, limit: 2, usageDate: getUtcDateKey() });

    const third = await consumeLoungeAiDailyQuota("g1", 2, mockNoExecDb);
    expect(third).toEqual({ allowed: false, remaining: 0, limit: 2, usageDate: getUtcDateKey() });

    const otherGroup = await consumeLoungeAiDailyQuota("g2", 2, mockNoExecDb);
    expect(otherGroup.allowed).toBe(true);
    expect(otherGroup.remaining).toBe(1);

    resetInMemoryDailyQuotas();
    const afterReset = await consumeLoungeAiDailyQuota("g1", 2, mockNoExecDb);
    expect(afterReset.allowed).toBe(true);

    resetInMemoryDailyQuotas();
    const batch = await consumeLoungeAiDailyQuota("g-cost", 5, mockNoExecDb, 3);
    expect(batch).toEqual({ allowed: true, remaining: 2, limit: 5, usageDate: getUtcDateKey() });
    const overBatch = await consumeLoungeAiDailyQuota("g-cost", 5, mockNoExecDb, 3);
    expect(overBatch).toEqual({ allowed: false, remaining: 0, limit: 5, usageDate: getUtcDateKey() });
  });

  it("uses atomic SQL upsert when database.execute is available", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ call_count: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    const mockDb = { execute } as unknown as DatabaseInstance;

    const ok = await consumeLoungeAiDailyQuota("g-sql", 50, mockDb);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(ok).toEqual({ allowed: true, remaining: 49, limit: 50, usageDate: getUtcDateKey() });

    const blocked = await consumeLoungeAiDailyQuota("g-sql", 50, mockDb);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(blocked).toEqual({ allowed: false, remaining: 0, limit: 50, usageDate: getUtcDateKey() });
  });

  it("returns 429 dailyCapExceededResponse with expected message", async () => {
    const res = dailyCapExceededResponse(100);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "This study lounge has reached its daily AI call limit. Please try again tomorrow UTC.",
    });
  });
});
