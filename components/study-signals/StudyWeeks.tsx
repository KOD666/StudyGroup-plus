"use client";

import React, { useCallback, useEffect, useState } from "react";

interface Week {
  weekStart: string;
  myMinutes: number;
  myDays: number;
  loungeDays: number;
}

const label = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

const duration = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`);

export function StudyWeeks({ groupId }: { groupId: string }) {
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    setFailed(false);
    fetch(`/api/groups/${groupId}/attendance`, { signal })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { weeks: Week[] }) => {
        if (!signal?.aborted) setWeeks(data.weeks);
      })
      .catch(() => {
        if (!signal?.aborted) setFailed(true);
      });
  }, [groupId]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const max = Math.max(1, ...(weeks ?? []).map((w) => w.myMinutes));

  return (
    <section
      aria-labelledby="study-weeks-title"
      className="p-5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
    >
      <h2 id="study-weeks-title" className="font-sans text-sm font-semibold text-[var(--text-primary)]">
        Study weeks at a glance
      </h2>
      <p className="font-mono text-[0.6875rem] text-[var(--text-secondary)] mb-4">
        Your time in this lounge&apos;s live room. Only you see it. Weeks start Monday (UTC).
      </p>
      {failed ? (
        <p role="alert" className="text-xs text-[var(--text-secondary)]">
          Could not load your study weeks.{" "}
          <button type="button" onClick={() => load()} className="underline cursor-pointer">
            Retry
          </button>
        </p>
      ) : !weeks ? (
        <div role="status" aria-label="Loading study weeks" className="h-28 skeleton-shimmer rounded-[var(--radius-button)]" />
      ) : weeks.every((w) => w.loungeDays === 0) ? (
        <p className="text-xs text-[var(--text-secondary)]">
          Nothing recorded yet. Join a live study session and it will show up here.
        </p>
      ) : (
        <ol className="space-y-2 font-mono text-[0.6875rem] tabular-nums text-[var(--text-secondary)]">
          {weeks.map((week) => (
            <li key={week.weekStart} className="grid grid-cols-[auto_1fr] sm:grid-cols-[4rem_1fr_auto] items-center gap-x-3 gap-y-1">
              <span>{label(week.weekStart)}</span>
              <span aria-hidden="true" className="h-2 bg-[var(--bg-inset)] rounded-full overflow-hidden">
                <span
                  className="block h-full bg-[var(--accent-warm)] origin-left"
                  style={{ transform: `scaleX(${week.myMinutes / max})` }}
                />
              </span>
              <span className="col-span-2 sm:col-span-1 text-left sm:text-right">
                {duration(week.myMinutes)}, {week.myDays} of {week.loungeDays} lounge days
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
