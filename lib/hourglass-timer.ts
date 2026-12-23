/**
 * Timestamp-based countdown. Time is always derived from the clock, never
 * counted in ticks, so throttled or frozen background tabs cannot drift it.
 */
export interface HourglassState {
  durationMs: number;
  /** Time run before the current stretch. */
  accumulatedMs: number;
  /** Clock time the current stretch started, or null while stopped. */
  startedAt: number | null;
}

export const createHourglass = (durationMs: number): HourglassState => ({
  durationMs,
  accumulatedMs: 0,
  startedAt: null,
});

export function elapsedMs(s: HourglassState, now: number): number {
  const live = s.startedAt === null ? 0 : Math.max(0, now - s.startedAt);
  return Math.min(s.durationMs, s.accumulatedMs + live);
}

export const remainingMs = (s: HourglassState, now: number) =>
  s.durationMs - elapsedMs(s, now);

export const progress = (s: HourglassState, now: number) =>
  s.durationMs > 0 ? elapsedMs(s, now) / s.durationMs : 1;

export const isDone = (s: HourglassState, now: number) =>
  remainingMs(s, now) <= 0;

export function start(s: HourglassState, now: number): HourglassState {
  if (isDone(s, now)) return { ...createHourglass(s.durationMs), startedAt: now };
  return s.startedAt === null ? { ...s, startedAt: now } : s;
}

export const pause = (s: HourglassState, now: number): HourglassState => ({
  ...s,
  accumulatedMs: elapsedMs(s, now),
  startedAt: null,
});

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
