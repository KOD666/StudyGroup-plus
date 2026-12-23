"use client";

import React, { useEffect, useRef, useState } from "react";
import { HEAT_SECTIONS } from "@/lib/study-signals";

const TICK_MS = 5000;
const LEVEL = ["bg-transparent", "bg-amber-500/25", "bg-amber-500/55", "bg-amber-600/90"];

interface Heat {
  sharing: boolean;
  minReaders: number;
  levels: number[] | null;
}

/** Margin strip plus opt-in. Must sit inside a `relative` article. */
export function ReadingHeat({
  groupId,
  assetId,
  articleRef,
}: {
  groupId: string;
  assetId: string;
  articleRef: React.RefObject<HTMLElement | null>;
}) {
  const [heat, setHeat] = useState<Heat | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const sent = useRef(new Set<number>());

  useEffect(() => {
    let cancelled = false;
    sent.current = new Set();
    fetch(`/api/assets/${assetId}/reading-heat`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: Heat) => !cancelled && setHeat(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [assetId]);

  // A section counts once it stays mid-screen for a full tick.
  const sharing = heat?.sharing ?? false;
  useEffect(() => {
    if (!sharing) return;
    let previous = -1;
    const timer = window.setInterval(() => {
      const rect = articleRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0 || document.visibilityState !== "visible") return;
      const at = (window.innerHeight / 2 - rect.top) / rect.height;
      const section = at >= 0 && at < 1 ? Math.floor(at * HEAT_SECTIONS) : -1;
      if (section >= 0 && section === previous && !sent.current.has(section)) {
        sent.current.add(section);
        fetch(`/api/assets/${assetId}/reading-heat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sections: [section] }),
        }).catch(() => sent.current.delete(section));
      }
      previous = section;
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [sharing, assetId, articleRef]);

  async function toggle(share: boolean) {
    setSaving(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/reading-heat`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ share }),
      });
      if (!res.ok) throw new Error();
      sent.current = new Set();
      setHeat((h) => h && { ...h, sharing: share });
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {heat?.levels && (
        <div
          role="img"
          aria-label={`Reading heat: most-read parts are ${
            heat.levels
              .flatMap((level, i) => (level === 3 ? [`${i * (100 / HEAT_SECTIONS)}%`] : []))
              .join(", ") || "not yet distinct"
          } of the way down`}
          className="absolute left-1 sm:left-3 inset-y-4 w-1.5 flex flex-col pointer-events-none"
        >
          {heat.levels.map((level, i) => (
            <span key={i} className={`flex-1 ${LEVEL[level]}`} />
          ))}
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.6875rem] text-[var(--text-secondary)]">
        {heat ? (
          <>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={heat.sharing}
                disabled={saving}
                onChange={(e) => toggle(e.target.checked)}
              />
              Add my reading to the anonymous heat map
            </label>
            {!heat.levels && (
              <span>Appears once at least {heat.minReaders} others have shared.</span>
            )}
          </>
        ) : (
          !failed && <span>Loading reading heat…</span>
        )}
        {failed && <span role="alert">Reading heat is unavailable.</span>}
      </div>
    </>
  );
}
