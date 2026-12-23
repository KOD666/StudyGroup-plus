import { describe, it, expect } from "vitest";

describe("Analog Stopwatch Logic Suite (Item 11)", () => {
  function computeElapsed(
    accumulatedMs: number,
    startTime: number | null,
    now: number
  ) {
    if (startTime === null) return accumulatedMs;
    return accumulatedMs + (now - startTime);
  }

  function computeSecondAngle(
    elapsedMs: number,
    prefersReducedMotion: boolean
  ) {
    const totalSeconds = elapsedMs / 1000;
    if (prefersReducedMotion) {
      return (Math.floor(totalSeconds) % 60) * 6;
    }
    return (totalSeconds % 60) * 6;
  }

  function computeMinuteAngle(elapsedMs: number) {
    const totalMinutes = elapsedMs / 60000;
    return (totalMinutes % 30) * 12;
  }

  function formatTime(elapsedMs: number) {
    const totalSeconds = elapsedMs / 1000;
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.floor(totalSeconds % 60);
    const hundredths = Math.floor((elapsedMs % 1000) / 10);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(
      hundredths
    ).padStart(2, "0")}`;
  }

  it("calculates elapsed time using timestamps without drift", () => {
    const t0 = 100000;
    const t1 = 165432; // 65.432s later
    const elapsed = computeElapsed(0, t0, t1);
    expect(elapsed).toBe(65432);
  });

  it("sweeps smoothly when prefers-reduced-motion is false", () => {
    const elapsedMs = 12500; // 12.5 seconds
    const angle = computeSecondAngle(elapsedMs, false);
    expect(angle).toBe(12.5 * 6); // 75 degrees
  });

  it("steps each whole second when prefers-reduced-motion is true", () => {
    const elapsedMs = 12900; // 12.9 seconds
    const angle = computeSecondAngle(elapsedMs, true);
    expect(angle).toBe(12 * 6); // 72 degrees (stepped to 12s)
  });

  it("calculates 30-minute sub-dial angle accurately", () => {
    const elapsedMs = 15 * 60 * 1000; // 15 minutes
    const angle = computeMinuteAngle(elapsedMs);
    expect(angle).toBe(180); // Halfway around 30-min dial
  });

  it("formats digital readout accurately with hundredths", () => {
    expect(formatTime(65432)).toBe("01:05.43");
    expect(formatTime(0)).toBe("00:00.00");
    expect(formatTime(120999)).toBe("02:00.99");
  });
});
