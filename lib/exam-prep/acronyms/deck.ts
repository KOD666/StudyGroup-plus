import {
  INTENSITY_MULTIPLIERS,
  type IntensityLevel,
} from "@/lib/exam-prep/grader/constants";

export const ACRONYM_ROUND_BASE_SECONDS = 45;

export function computeAcronymRoundSeconds(intensity: IntensityLevel): number {
  return Math.round(ACRONYM_ROUND_BASE_SECONDS * INTENSITY_MULTIPLIERS[intensity]);
}

export function normalizeExpansionGuess(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-/]+/g, " ")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isExpansionMatch(guess: string, expected: string): boolean {
  const normalizedGuess = normalizeExpansionGuess(guess);
  const normalizedExpected = normalizeExpansionGuess(expected);
  if (!normalizedGuess || !normalizedExpected) return false;
  return normalizedGuess === normalizedExpected;
}
