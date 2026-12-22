import {
  DICTATION_SPEECH_CUTOFF_SECONDS,
  DICTATION_WARNING_SECONDS,
  DICTATION_WHISPER_CUTOFF_SECONDS,
  MAX_BULLET_LENGTH,
} from "./grader/constants";

export type DictationEngine = "web-speech" | "whisper";
export type DictationPaceStatus = "on_pace" | "tight" | "cutoff_warning" | "expired";
export type DictationCommand = { type: "next_bullet" | "skip" | "submit"; cleanText: string };

/**
 * Computes per-incomplete-bullet pace and warning status for timed dictation.
 */
export function computeDictationPace(params: {
  remainingSeconds: number;
  totalSeconds: number;
  incompleteCount: number;
}): { perIncompleteSeconds: number; status: DictationPaceStatus } {
  const rem = Number.isFinite(params.remainingSeconds)
    ? Math.max(0, Math.floor(params.remainingSeconds))
    : 0;
  const incompleteCount = Number.isFinite(params.incompleteCount)
    ? Math.max(0, Math.floor(params.incompleteCount))
    : 0;
  const perIncompleteSeconds =
    incompleteCount > 0 ? Math.floor(rem / incompleteCount) : rem;

  let status: DictationPaceStatus = "on_pace";
  if (rem <= 0) {
    status = "expired";
  } else if (rem <= DICTATION_WARNING_SECONDS) {
    status = "cutoff_warning";
  } else if (incompleteCount > 0 && perIncompleteSeconds < 15) {
    status = "tight";
  }

  return { perIncompleteSeconds, status };
}

/**
 * Returns true when remaining time reaches the engine-specific mic auto-stop cutoff.
 */
export function shouldAutoStopMic(
  remainingSeconds: number,
  engine: DictationEngine
): boolean {
  const cutoff =
    engine === "whisper"
      ? DICTATION_WHISPER_CUTOFF_SECONDS
      : DICTATION_SPEECH_CUTOFF_SECONDS;
  const rem = Number.isFinite(remainingSeconds) ? remainingSeconds : 0;
  return rem <= cutoff;
}

/**
 * Parses trailing voice commands from a normalized dictation utterance.
 */
export function parseDictationCommand(
  rawText: string,
  context: "bullets" | "acronym"
): DictationCommand | null {
  const normalized = rawText.trim().replace(/\s+/g, " ");
  if (!normalized) return null;

  if (context === "bullets") {
    const match = /^(?:(.+?)(?:[\s,;:.!?-]+)|^)next bullet[.!?,]*$/i.exec(normalized);
    if (!match) return null;
    return { type: "next_bullet", cleanText: (match[1] ?? "").trim() };
  }

  const submitMatch = /^(?:(.+?)(?:[\s,;:.!?-]+)|^)submit answer[.!?,]*$/i.exec(normalized);
  if (submitMatch) {
    return { type: "submit", cleanText: (submitMatch[1] ?? "").trim() };
  }

  const skipCardMatch = /^(?:(.+?)(?:[\s,;:.!?-]+)|^)skip card[.!?,]*$/i.exec(normalized);
  if (skipCardMatch) {
    return { type: "skip", cleanText: (skipCardMatch[1] ?? "").trim() };
  }

  if (/^skip[.!?,]*$/i.test(normalized)) {
    return { type: "skip", cleanText: "" };
  }

  const trailingSkipMatch = /^(.+?)[.,]\s*skip[.!?,]*$/i.exec(normalized);
  if (trailingSkipMatch) {
    return { type: "skip", cleanText: trailingSkipMatch[1]!.trim() };
  }

  return null;
}

/**
 * Appends a transcribed segment to existing text with clean spacing and length cap.
 */
export function appendTranscriptSegment(
  currentText: string,
  segment: string,
  maxLength = MAX_BULLET_LENGTH
): string {
  const clean = segment.trim();
  if (!clean) return currentText;

  const joined =
    currentText.length === 0
      ? clean
      : /\s$/.test(currentText)
        ? `${currentText}${clean}`
        : `${currentText} ${clean}`;

  return joined.slice(0, maxLength);
}
