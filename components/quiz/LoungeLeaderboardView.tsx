"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AlertCircle, ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRowSkeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toaster";
import { LoungeStandingEntry } from "./types";

interface LoungeLeaderboardViewProps {
  groupId: string;
}

export function LoungeLeaderboardView({ groupId }: LoungeLeaderboardViewProps) {
  const [range, setRange] = useState<"week" | "all">("week");
  const [standings, setStandings] = useState<LoungeStandingEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rankDeltas, setRankDeltas] = useState<Record<string, number>>({});
  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const requestIdRef = useRef(0);
  const shouldReduceMotion = useReducedMotion();

  const fetchStandings = useCallback(
    async (notifyOnError = false) => {
      if (!groupId) return;
      const reqId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/groups/${groupId}/quizzes/leaderboard?range=${range}`
        );
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(
            typeof payload.error === "string"
              ? payload.error
              : "Could not load leaderboard standings."
          );
        }
        const data = await res.json();
        if (reqId !== requestIdRef.current) return;

        const nextStandings: LoungeStandingEntry[] = Array.isArray(data.standings)
          ? data.standings
          : [];

        const nextDeltas: Record<string, number> = {};
        nextStandings.forEach((entry) => {
          const prevRank = prevRanksRef.current.get(entry.userId);
          nextDeltas[entry.userId] =
            prevRank !== undefined ? prevRank - entry.rank : 0;
          prevRanksRef.current.set(entry.userId, entry.rank);
        });

        setRankDeltas(nextDeltas);
        setStandings(nextStandings);
      } catch (err: unknown) {
        if (reqId !== requestIdRef.current) return;
        const message =
          err instanceof Error
            ? err.message
            : "Could not load leaderboard standings.";
        setError(message);
        if (notifyOnError) {
          toast.error("Leaderboard unavailable", message);
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [groupId, range]
  );

  useEffect(() => {
    prevRanksRef.current.clear();
    setRankDeltas({});
    void fetchStandings(false);
  }, [fetchStandings]);

  return (
    <div className="space-y-4">
      {/* Tab filter: This Week vs All Time */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="font-sans text-xs text-[var(--text-secondary)]">
          Points earned exclusively from competitive contests in this lounge.
        </p>

        <div
          role="tablist"
          aria-label="Leaderboard timeframe"
          className="flex items-center gap-1 p-0.5 bg-[var(--bg-inset)] rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={range === "week"}
            onClick={() => setRange("week")}
            className={`px-3 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] ${
              range === "week"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            This Week
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={range === "all"}
            onClick={() => setRange("all")}
            className={`px-3 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] ${
              range === "all"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            All Time
          </button>
        </div>
      </div>

      {isLoading ? (
        <ListRowSkeleton rows={5} label="Loading leaderboard standings" />
      ) : error ? (
        <div
          role="alert"
          className="p-6 sm:p-8 rounded-[var(--radius-card)] border border-dashed border-[var(--border-focus)] bg-[var(--bg-elevated)] flex flex-col items-start gap-3"
        >
          <div className="flex items-start gap-2.5 text-[var(--text-primary)]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-lg font-normal leading-snug">
                Unable to load leaderboard
              </h4>
              <p className="font-sans text-xs text-[var(--text-secondary)] mt-1">
                {error}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => void fetchStandings(true)}
          >
            Retry
          </Button>
        </div>
      ) : standings.length === 0 ? (
        <EmptyState
          title="No contest points yet"
          description="Points are earned by participating in timed contests. Schedule or join a contest to appear on the leaderboard."
        />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
          <div
            role="table"
            aria-label="Lounge leaderboard standings"
            className="min-w-[34rem] w-full text-left text-xs font-sans"
          >
            <div role="rowgroup">
              <div
                role="row"
                className="grid grid-cols-[4rem_minmax(0,1fr)_5.5rem_6.5rem_6.5rem_3.75rem] items-center border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 text-[var(--text-secondary)] font-mono uppercase text-[0.6875rem]"
              >
                <div role="columnheader" className="py-3 px-3 text-center">
                  Rank
                </div>
                <div role="columnheader" className="py-3 px-4">
                  Member
                </div>
                <div role="columnheader" className="py-3 px-3 text-center">
                  Contests
                </div>
                <div role="columnheader" className="py-3 px-3 text-right">
                  Total Time
                </div>
                <div role="columnheader" className="py-3 px-3 text-right">
                  Points
                </div>
                <div role="columnheader" className="py-3 px-3 text-right">
                  Move
                </div>
              </div>
            </div>

            <div role="rowgroup" className="divide-y divide-[var(--border-hairline)]">
              {standings.map((entry) => {
                const delta = rankDeltas[entry.userId] ?? 0;

                return (
                  <motion.div
                    key={entry.userId}
                    role="row"
                    layout={shouldReduceMotion ? false : "position"}
                    initial={shouldReduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={
                      shouldReduceMotion
                        ? { duration: 0.1 }
                        : {
                            layout: {
                              duration: 0.45,
                              ease: [0.16, 1, 0.3, 1],
                            },
                            opacity: { duration: 0.2 },
                          }
                    }
                    className={`relative grid grid-cols-[4rem_minmax(0,1fr)_5.5rem_6.5rem_6.5rem_3.75rem] items-center hover:bg-[var(--bg-inset)]/30 transition-colors ${
                      entry.isCurrentUser ? "bg-[var(--bg-inset)]/50 font-medium" : ""
                    }`}
                  >
                    <div
                      role="cell"
                      className="py-3 px-3 text-center font-serif text-base tabular-nums text-[var(--text-primary)] relative"
                    >
                      {entry.isCurrentUser && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[var(--text-primary)]"
                        />
                      )}
                      {entry.rank}
                    </div>
                    <div role="cell" className="py-3 px-4 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-6 h-6 rounded-full shrink-0 bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-center font-mono text-[0.6875rem] text-[var(--text-secondary)]">
                          {entry.userName.substring(0, 2).toUpperCase()}
                        </div>
                        <span className="truncate text-[var(--text-primary)]">
                          {entry.userName}
                          {entry.isCurrentUser ? " (You)" : ""}
                        </span>
                      </div>
                    </div>
                    <div
                      role="cell"
                      className="py-3 px-3 text-center font-mono tabular-nums text-[var(--text-secondary)]"
                    >
                      {entry.contestsPlayed}
                    </div>
                    <div
                      role="cell"
                      className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]"
                    >
                      {entry.totalSeconds}s
                    </div>
                    <div
                      role="cell"
                      className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-sm text-[var(--text-primary)]"
                    >
                      {entry.totalPoints} pts
                    </div>
                    <div
                      role="cell"
                      className="py-3 px-3 text-right font-mono text-[0.6875rem] tabular-nums"
                    >
                      {delta !== 0 ? (
                        <span
                          aria-label={
                            delta > 0
                              ? `Moved up ${delta}`
                              : `Moved down ${Math.abs(delta)}`
                          }
                          className={`sg-rise-in inline-flex items-center justify-end gap-0.5 ${
                            delta > 0
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {delta > 0 ? (
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          )}
                          {Math.abs(delta)}
                        </span>
                      ) : (
                        <span className="text-[var(--text-disabled)]">—</span>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
