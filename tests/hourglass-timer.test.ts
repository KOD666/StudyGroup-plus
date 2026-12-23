import { describe, expect, it } from "vitest";
import {
  createHourglass,
  elapsedMs,
  formatRemaining,
  isDone,
  pause,
  progress,
  remainingMs,
  start,
} from "@/lib/hourglass-timer";

const MIN = 60_000;

describe("hourglass timer", () => {
  it("stays exact over 25 minutes with no ticks in between", () => {
    const s = start(createHourglass(25 * MIN), 1_000);
    expect(remainingMs(s, 1_000 + 25 * MIN - 1)).toBe(1);
    expect(isDone(s, 1_000 + 25 * MIN)).toBe(true);
  });

  it("does not count paused time", () => {
    let s = start(createHourglass(10 * MIN), 0);
    s = pause(s, 3 * MIN);
    expect(elapsedMs(s, 60 * MIN)).toBe(3 * MIN);
    s = start(s, 60 * MIN);
    expect(elapsedMs(s, 62 * MIN)).toBe(5 * MIN);
    expect(progress(s, 62 * MIN)).toBe(0.5);
  });

  it("ignores a second start and a clock that steps back", () => {
    const s = start(createHourglass(MIN), 5_000);
    expect(start(s, 9_000)).toBe(s);
    expect(elapsedMs(s, 1_000)).toBe(0);
  });

  it("clamps at the end and restarts when started again", () => {
    const s = start(createHourglass(MIN), 0);
    expect(elapsedMs(s, 9 * MIN)).toBe(MIN);
    expect(elapsedMs(start(s, 9 * MIN), 9 * MIN)).toBe(0);
  });

  it("rounds the readout up so 00:00 means done", () => {
    expect(formatRemaining(25 * MIN)).toBe("25:00");
    expect(formatRemaining(1)).toBe("00:01");
    expect(formatRemaining(0)).toBe("00:00");
  });
});
