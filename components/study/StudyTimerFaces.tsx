"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { AnalogStopwatch } from "./AnalogStopwatch";

const SandHourglass = dynamic(() => import("./SandHourglass").then((m) => m.SandHourglass), {
  ssr: false,
  loading: () => <div className="skeleton-shimmer h-[360px] w-[180px] rounded-[var(--radius-card)]" />,
});

/** Stopwatch dial and sand hourglass. Both stay mounted so neither loses time. */
export function StudyTimerFaces() {
  const [face, setFace] = useState<"dial" | "sand">("dial");
  const [sandSeen, setSandSeen] = useState(false);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex gap-1" role="group" aria-label="Timer face">
        {(["dial", "sand"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={face === key}
            onClick={() => {
              setFace(key);
              if (key === "sand") setSandSeen(true);
            }}
            className="min-h-10 px-3 rounded-[var(--radius-button)] border border-transparent text-xs font-mono text-[var(--text-secondary)] aria-pressed:border-[var(--border-hover)] aria-pressed:text-[var(--text-primary)] cursor-pointer"
          >
            {key === "dial" ? "Stopwatch" : "Hourglass"}
          </button>
        ))}
      </div>
      <div hidden={face !== "dial"}>
        <AnalogStopwatch size={200} />
      </div>
      <div hidden={face !== "sand"}>{sandSeen && <SandHourglass />}</div>
    </div>
  );
}
