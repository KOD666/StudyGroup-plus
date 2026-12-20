export interface ChallengeWindowState {
  status: "upcoming" | "open" | "closed";
  windowEnd: Date;
  resultsRevealed: boolean;
}

/**
 * Computes a peer challenge's window lifecycle and whether results are revealed.
 */
export function getChallengeWindowState(
  startTime: Date | string,
  windowMinutes: number,
  now = new Date()
): ChallengeWindowState {
  const startMs = new Date(startTime).getTime();
  const windowEnd = new Date(startMs + windowMinutes * 60_000);
  const nowMs = now.getTime();
  const endMs = windowEnd.getTime();

  const status: ChallengeWindowState["status"] =
    nowMs < startMs ? "upcoming" : nowMs < endMs ? "open" : "closed";

  return {
    status,
    windowEnd,
    resultsRevealed: nowMs >= endMs,
  };
}
