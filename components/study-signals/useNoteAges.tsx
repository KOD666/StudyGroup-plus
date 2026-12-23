"use client";

import React, { useEffect, useState } from "react";
import { noteAge } from "@/lib/study-signals";

/** Own review dates for a lounge, as assetId -> ISO date. null while loading or on failure. */
export function useReviewDates(groupId: string) {
  const [dates, setDates] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/groups/${groupId}/reviews`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { reviews: { assetId: string; reviewedAt: string }[] }) => {
        if (!cancelled) setDates(new Map(data.reviews.map((r) => [r.assetId, r.reviewedAt])));
      })
      .catch(() => {
        // No chip is better than a wrong age.
        if (!cancelled) setDates(null);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId]);
  return dates;
}

const PAPER = [
  "",
  "bg-amber-500/5",
  "bg-amber-600/10 border-dashed",
  "bg-amber-800/20 border-dashed -rotate-1",
];

export function NoteAgeChip({ createdAt, reviewedAt }: { createdAt: string; reviewedAt?: string }) {
  const { days, stage } = noteAge(new Date(createdAt), reviewedAt ? new Date(reviewedAt) : null);
  const label = reviewedAt
    ? days === 0
      ? "Reviewed today"
      : `Reviewed ${days}d ago`
    : `Not reviewed, ${days}d old`;
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] font-mono text-[0.625rem] font-normal text-[var(--text-secondary)] ${PAPER[stage]}`}
    >
      {label}
    </span>
  );
}
