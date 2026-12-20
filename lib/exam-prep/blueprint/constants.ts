/**
 * Documented Pass Blueprint ranking formula constants.
 *
 * For each topic, every observed question q in paper year y contributes:
 *   weight(q) = max(minRecencyWeight, recencyDecayPerYear ** (newestYear - y))
 *   weightedScore = sum(q.marks * weight(q)) + distinctPaperWeight * papersAskedIn
 *
 * Counts, years, and marks are strictly deterministic arithmetic on parsed papers.
 */
export const BLUEPRINT_RANKING_CONFIG = {
  recencyDecayPerYear: 0.85,
  minRecencyWeight: 0.25,
  distinctPaperWeight: 0,
} as const;

export const MIN_PASS_DISCLAIMER = "based on past papers, not a guarantee" as const;

export const DEFAULT_QUESTION_MARKS = 5;
