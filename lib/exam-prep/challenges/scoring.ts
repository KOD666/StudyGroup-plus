export interface ChallengeLeaderboardEntry {
  userId: string;
  userName: string;
  submittedAt: Date | string | null;
  score: number | null;
  maxMarks: number;
  totalSeconds: number | null;
  tabSwitchCount: number;
}

export interface RankedChallengeLeaderboardEntry extends ChallengeLeaderboardEntry {
  submitted: boolean;
  rank: number | null;
}

function toMs(value: Date | string | null): number {
  if (value === null) return Number.MAX_SAFE_INTEGER;
  return new Date(value).getTime();
}

/**
 * Ranks challenge leaderboard entries when results are revealed, or masks
 * scores while the challenge window is still open.
 */
export function rankChallengeLeaderboard(
  entries: ChallengeLeaderboardEntry[],
  resultsRevealed: boolean
): RankedChallengeLeaderboardEntry[] {
  if (!resultsRevealed) {
    return entries.map((entry) => ({
      ...entry,
      score: null,
      submitted: entry.submittedAt !== null,
      rank: null,
    }));
  }

  const sorted = [...entries].sort((a, b) => {
    const aSub = a.submittedAt !== null;
    const bSub = b.submittedAt !== null;
    if (aSub !== bSub) return aSub ? -1 : 1;
    if (!aSub && !bSub) return a.userName.localeCompare(b.userName);

    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;

    const secDiff =
      (a.totalSeconds ?? Number.MAX_SAFE_INTEGER) -
      (b.totalSeconds ?? Number.MAX_SAFE_INTEGER);
    if (secDiff !== 0) return secDiff;

    const timeDiff = toMs(a.submittedAt) - toMs(b.submittedAt);
    if (timeDiff !== 0) return timeDiff;

    return a.userId.localeCompare(b.userId);
  });

  let nextRank = 1;
  return sorted.map((entry) => {
    const submitted = entry.submittedAt !== null;
    return {
      ...entry,
      submitted,
      rank: submitted ? nextRank++ : null,
    };
  });
}
