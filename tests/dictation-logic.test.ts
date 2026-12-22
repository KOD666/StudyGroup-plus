import { describe, it, expect } from "vitest";
import {
  BULLET_GAME_MODES,
  INTENSITY_MULTIPLIERS,
  MAX_BULLET_LENGTH,
  GAME_INPUT_MODES,
  DICTATION_TIME_MULTIPLIER,
  DICTATION_WARNING_SECONDS,
  DICTATION_WHISPER_CUTOFF_SECONDS,
  DICTATION_SPEECH_CUTOFF_SECONDS,
  computeTimeLimitSeconds,
} from "@/lib/exam-prep/grader/constants";
import {
  computeDictationPace,
  shouldAutoStopMic,
  parseDictationCommand,
  appendTranscriptSegment,
} from "@/lib/exam-prep/dictation";

describe("dictation constants & computeTimeLimitSeconds", () => {
  it("exports expected dictation constants and input modes", () => {
    expect(GAME_INPUT_MODES).toEqual(["typed", "dictated"]);
    expect(DICTATION_TIME_MULTIPLIER).toBe(1.15);
    expect(DICTATION_WARNING_SECONDS).toBe(5);
    expect(DICTATION_WHISPER_CUTOFF_SECONDS).toBe(3);
    expect(DICTATION_SPEECH_CUTOFF_SECONDS).toBe(1);
    expect(BULLET_GAME_MODES["3_bullets"].baseSeconds).toBe(120);
    expect(INTENSITY_MULTIPLIERS.standard).toBe(1.0);
  });

  it("keeps typed/omitted time limits unchanged and multiplies dictated by 1.15 rounded", () => {
    expect(computeTimeLimitSeconds("3_bullets", "standard")).toBe(120);
    expect(computeTimeLimitSeconds("3_bullets", "standard", { inputMode: "typed" })).toBe(120);
    expect(computeTimeLimitSeconds("3_bullets", "standard", { inputMode: "dictated" })).toBe(138);

    expect(computeTimeLimitSeconds("3_bullets", "crunch")).toBe(78);
    expect(computeTimeLimitSeconds("3_bullets", "crunch", { inputMode: "dictated" })).toBe(90);

    expect(computeTimeLimitSeconds("5_bullets", "standard", { inputMode: "dictated" })).toBe(345);
    expect(computeTimeLimitSeconds("5_bullets", "relaxed", { inputMode: "dictated" })).toBe(518);
  });
});

describe("computeDictationPace", () => {
  it("returns expired when remainingSeconds <= 0", () => {
    expect(
      computeDictationPace({ remainingSeconds: 0, totalSeconds: 138, incompleteCount: 3 })
    ).toEqual({ perIncompleteSeconds: 0, status: "expired" });
    expect(
      computeDictationPace({ remainingSeconds: -4, totalSeconds: 138, incompleteCount: 2 })
    ).toEqual({ perIncompleteSeconds: 0, status: "expired" });
  });

  it("returns cutoff_warning when 0 < floor(remainingSeconds) <= DICTATION_WARNING_SECONDS", () => {
    expect(
      computeDictationPace({ remainingSeconds: 5.9, totalSeconds: 138, incompleteCount: 1 })
    ).toEqual({ perIncompleteSeconds: 5, status: "cutoff_warning" });
    expect(
      computeDictationPace({ remainingSeconds: 1, totalSeconds: 138, incompleteCount: 3 })
    ).toEqual({ perIncompleteSeconds: 0, status: "cutoff_warning" });
  });

  it("returns tight when incompleteCount > 0 and perIncompleteSeconds < 15", () => {
    expect(
      computeDictationPace({ remainingSeconds: 29, totalSeconds: 138, incompleteCount: 2 })
    ).toEqual({ perIncompleteSeconds: 14, status: "tight" });
  });

  it("returns on_pace when perIncompleteSeconds >= 15 or incompleteCount === 0 (above warning)", () => {
    expect(
      computeDictationPace({ remainingSeconds: 30, totalSeconds: 138, incompleteCount: 2 })
    ).toEqual({ perIncompleteSeconds: 15, status: "on_pace" });
    expect(
      computeDictationPace({ remainingSeconds: 10, totalSeconds: 138, incompleteCount: 0 })
    ).toEqual({ perIncompleteSeconds: 10, status: "on_pace" });
  });

  it("normalizes non-finite remainingSeconds and incompleteCount safely", () => {
    expect(
      computeDictationPace({ remainingSeconds: Number.NaN, totalSeconds: 138, incompleteCount: 2 })
    ).toEqual({ perIncompleteSeconds: 0, status: "expired" });
    expect(
      computeDictationPace({ remainingSeconds: Number.POSITIVE_INFINITY, totalSeconds: 138, incompleteCount: 2 })
    ).toEqual({ perIncompleteSeconds: 0, status: "expired" });
    expect(
      computeDictationPace({ remainingSeconds: 20, totalSeconds: 138, incompleteCount: Number.NaN })
    ).toEqual({ perIncompleteSeconds: 20, status: "on_pace" });
  });
});

describe("shouldAutoStopMic", () => {
  it("uses engine-specific cutoff seconds and treats non-finite remainingSeconds as cutoff", () => {
    expect(shouldAutoStopMic(3, "whisper")).toBe(true);
    expect(shouldAutoStopMic(3.1, "whisper")).toBe(false);
    expect(shouldAutoStopMic(1, "web-speech")).toBe(true);
    expect(shouldAutoStopMic(2, "web-speech")).toBe(false);
    expect(shouldAutoStopMic(0, "web-speech")).toBe(true);
    expect(shouldAutoStopMic(Number.NaN, "whisper")).toBe(true);
    expect(shouldAutoStopMic(Number.NaN, "web-speech")).toBe(true);
  });
});

describe("parseDictationCommand", () => {
  it("detects next_bullet in bullets context and strips trailing command cleanly", () => {
    expect(parseDictationCommand("  next   bullet! ", "bullets")).toEqual({
      type: "next_bullet",
      cleanText: "",
    });
    expect(parseDictationCommand("Mutual exclusion prevents races, next bullet.", "bullets")).toEqual({
      type: "next_bullet",
      cleanText: "Mutual exclusion prevents races",
    });
    expect(parseDictationCommand("Hold and wait next bullet", "bullets")).toEqual({
      type: "next_bullet",
      cleanText: "Hold and wait",
    });
    expect(parseDictationCommand("The next bullet point is deadlock", "bullets")).toBeNull();
    expect(parseDictationCommand("skip card", "bullets")).toBeNull();
  });

  it("detects skip and submit in acronym context without false-matching 'skip list'", () => {
    expect(parseDictationCommand("skip", "acronym")).toEqual({ type: "skip", cleanText: "" });
    expect(parseDictationCommand("Skip card!", "acronym")).toEqual({ type: "skip", cleanText: "" });
    expect(parseDictationCommand("Transmission control, skip.", "acronym")).toEqual({
      type: "skip",
      cleanText: "Transmission control",
    });
    expect(parseDictationCommand("Transmission control. skip", "acronym")).toEqual({
      type: "skip",
      cleanText: "Transmission control",
    });
    expect(parseDictationCommand("Transmission control skip card", "acronym")).toEqual({
      type: "skip",
      cleanText: "Transmission control",
    });
    expect(parseDictationCommand("skip list", "acronym")).toBeNull();
    expect(parseDictationCommand("do not skip", "acronym")).toBeNull();

    expect(parseDictationCommand("submit answer.", "acronym")).toEqual({
      type: "submit",
      cleanText: "",
    });
    expect(parseDictationCommand("Transmission Control Protocol, submit answer!", "acronym")).toEqual({
      type: "submit",
      cleanText: "Transmission Control Protocol",
    });
    expect(parseDictationCommand("next bullet", "acronym")).toBeNull();
  });
});

describe("appendTranscriptSegment", () => {
  it("trims segment, joins with a single space when needed, and respects maxLength", () => {
    expect(appendTranscriptSegment("", "   hello world  ")).toBe("hello world");
    expect(appendTranscriptSegment("hello", "   ")).toBe("hello");
    expect(appendTranscriptSegment("hello", "world")).toBe("hello world");
    expect(appendTranscriptSegment("hello ", "world")).toBe("hello world");
    expect(appendTranscriptSegment("abc", "defg", 5)).toBe("abc d");
    expect(appendTranscriptSegment("", "a".repeat(MAX_BULLET_LENGTH + 20))).toHaveLength(
      MAX_BULLET_LENGTH
    );
  });
});
