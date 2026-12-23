/** Pure rules for note ageing (H2), reading heat (H3) and study weeks (P2). */

const DAY_MS = 86_400_000;

export function noteAge(createdAt: Date, reviewedAt: Date | null, now = new Date()) {
  const days = Math.max(0, Math.floor((now.getTime() - (reviewedAt ?? createdAt).getTime()) / DAY_MS));
  const stage = (days < 3 ? 0 : days < 7 ? 1 : days < 21 ? 2 : 3) as 0 | 1 | 2 | 3;
  return { days, stage };
}

export const HEAT_SECTIONS = 20;
/** Readers other than the viewer needed before anything is shown. */
export const HEAT_MIN_READERS = 5;

/** Coarse 0-3 levels only; null when too few readers. Rows must exclude the viewer. */
export function aggregateHeat(rows: { userId: string; section: number }[]): number[] | null {
  const total = new Set(rows.map((r) => r.userId)).size;
  if (total < HEAT_MIN_READERS) return null;
  return Array.from({ length: HEAT_SECTIONS }, (_, section) => {
    const n = new Set(rows.filter((r) => r.section === section).map((r) => r.userId)).size;
    return n < HEAT_MIN_READERS ? 0 : Math.ceil((n / total) * 3);
  });
}

/** A connection with no leave event counts for at most this long. */
const OPEN_CAP_MS = 4 * 60 * 60 * 1000;

export interface AttendanceSpan {
  userId: string;
  joinedAt: Date;
  leftAt: Date | null;
}

/** Last `count` Monday-based UTC weeks, oldest first. Never returns identities. */
export function studyWeeks(spans: AttendanceSpan[], viewerId: string, now = new Date(), count = 8) {
  const today = Math.floor(now.getTime() / DAY_MS);
  const monday = (today - ((now.getUTCDay() + 6) % 7)) * DAY_MS;
  const sorted = [...spans].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());

  return Array.from({ length: count }, (_, i) => {
    const start = monday - (count - 1 - i) * 7 * DAY_MS;
    const inWeek = sorted.filter((s) => {
      const t = s.joinedAt.getTime();
      return t >= start && t < start + 7 * DAY_MS;
    });
    const day = (s: AttendanceSpan) => Math.floor(s.joinedAt.getTime() / DAY_MS);
    const mine = inWeek.filter((s) => s.userId === viewerId);
    let ms = 0;
    let covered = 0;
    for (const s of mine) {
      const from = Math.max(s.joinedAt.getTime(), covered);
      const to = s.leftAt?.getTime() ?? Math.min(now.getTime(), s.joinedAt.getTime() + OPEN_CAP_MS);
      if (to > from) {
        ms += to - from;
        covered = to;
      }
    }
    return {
      weekStart: new Date(start).toISOString().slice(0, 10),
      myMinutes: Math.round(ms / 60_000),
      myDays: new Set(mine.map(day)).size,
      loungeDays: new Set(inWeek.map(day)).size,
    };
  });
}
