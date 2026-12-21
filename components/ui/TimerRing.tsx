"use client";

import React, { useEffect, useRef, useState } from "react";

export interface TimerRingProps {
  remainingSeconds: number;
  totalSeconds: number;
  label?: string;
}

const CIRCUMFERENCE = 113.1; // 2 * PI * 18

function formatTimer(secs: number): string {
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

/**
 * Monochrome draining SVG timer ring (Enhancement 07).
 * Replaces red/amber low-time warnings with geometry and a subtle final-seconds tick.
 */
export function TimerRing({
  remainingSeconds,
  totalSeconds,
  label = "Time remaining",
}: TimerRingProps) {
  const safeTotal = Math.max(1, totalSeconds);
  const clamped = Math.max(0, Math.min(remainingSeconds, safeTotal));
  const progress = clamped / safeTotal;
  const dashOffset = CIRCUMFERENCE * (1 - progress);

  const [tickKey, setTickKey] = useState(0);
  const prevSecRef = useRef(clamped);

  useEffect(() => {
    if (clamped !== prevSecRef.current) {
      prevSecRef.current = clamped;
      if (clamped <= 10 && clamped >= 0) {
        setTickKey((k) => k + 1);
      }
    }
  }, [clamped]);

  return (
    <div
      className="inline-flex items-center gap-2.5"
      role="timer"
      aria-label={`${label}: ${formatTimer(clamped)}`}
    >
      <div className="relative w-10 h-10 shrink-0">
        <svg
          viewBox="0 0 44 44"
          className="w-full h-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="none"
            stroke="var(--border-hairline)"
            strokeWidth="2"
          />
          <circle
            cx="22"
            cy="22"
            r="18"
            fill="none"
            stroke="var(--text-primary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-500 ease-linear"
          />
        </svg>
        <span
          key={tickKey}
          className={`absolute inset-0 grid place-items-center font-mono text-[0.6875rem] tabular-nums text-[var(--text-primary)] ${
            tickKey > 0 ? "sg-tick-pop" : ""
          }`}
        >
          {clamped < 60 ? clamped : Math.ceil(clamped / 60) + "m"}
        </span>
      </div>
      <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
        {formatTimer(clamped)}
      </span>
    </div>
  );
}
