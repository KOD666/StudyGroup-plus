"use client";

import { useLayoutEffect, useRef, useState } from "react";

export interface FlipLeaderboardMeta {
  rankDelta: number; // positive = moved up, negative = moved down
  displayScore: number;
}

/**
 * Tracks previous row positions, ranks, and scores to run a FLIP transform
 * animation + score count-up whenever leaderboard rows reorder or update.
 */
export function useFlipLeaderboard<T>(
  entries: T[],
  getId: (entry: T) => string,
  getRank: (entry: T) => number | null,
  getScore: (entry: T) => number | null
) {
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const prevScoresRef = useRef<Map<string, number>>(new Map());
  const [metaById, setMetaById] = useState<Record<string, FlipLeaderboardMeta>>(
    {}
  );

  const setRowRef = (id: string) => (el: HTMLElement | null) => {
    if (el) {
      rowRefs.current.set(id, el);
    } else {
      rowRefs.current.delete(id);
    }
  };

  useLayoutEffect(() => {
    if (entries.length === 0) return;

    const isReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const nextTops = new Map<string, number>();
    const nextMeta: Record<string, FlipLeaderboardMeta> = {};
    const scoreAnimations: Array<{
      id: string;
      from: number;
      to: number;
    }> = [];

    entries.forEach((entry) => {
      const id = getId(entry);
      const rank = getRank(entry);
      const score = getScore(entry);
      const el = rowRefs.current.get(id);

      if (el) {
        const currentTop = el.getBoundingClientRect().top;
        nextTops.set(id, currentTop);

        const prevTop = prevTopsRef.current.get(id);
        if (prevTop !== undefined && !isReduced) {
          const dy = prevTop - currentTop;
          if (Math.abs(dy) > 1 && typeof el.animate === "function") {
            const movedUp =
              rank !== null &&
              prevRanksRef.current.get(id) !== undefined &&
              prevRanksRef.current.get(id)! > rank;
            el.animate(
              [
                {
                  transform: `translateY(${dy}px)`,
                  zIndex: movedUp ? 2 : 1,
                },
                {
                  transform: "none",
                  zIndex: movedUp ? 2 : 1,
                },
              ],
              {
                duration: 520,
                easing: "cubic-bezier(0.65, 0, 0.35, 1)",
              }
            );
          }
        }
      }

      const prevRank = prevRanksRef.current.get(id);
      const rankDelta =
        rank !== null && prevRank !== undefined ? prevRank - rank : 0;

      const prevScore = prevScoresRef.current.get(id);
      const targetScore = score ?? 0;

      if (
        score !== null &&
        prevScore !== undefined &&
        prevScore !== targetScore &&
        !isReduced
      ) {
        scoreAnimations.push({ id, from: prevScore, to: targetScore });
        nextMeta[id] = { rankDelta, displayScore: prevScore };
      } else {
        nextMeta[id] = { rankDelta, displayScore: targetScore };
      }

      if (rank !== null) prevRanksRef.current.set(id, rank);
      if (score !== null) prevScoresRef.current.set(id, score);
    });

    prevTopsRef.current = nextTops;
    setMetaById(nextMeta);

    if (scoreAnimations.length === 0) return;

    let rafId = 0;
    const start = performance.now();
    const duration = 520;

    const step = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      setMetaById((prev) => {
        const updated = { ...prev };
        scoreAnimations.forEach(({ id, from, to }) => {
          const current = updated[id] ?? { rankDelta: 0, displayScore: to };
          updated[id] = {
            ...current,
            displayScore: Math.round(from + (to - from) * t),
          };
        });
        return updated;
      });
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);

  return { setRowRef, metaById };
}
