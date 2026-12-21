"use client";

import React, { useState, useEffect, useCallback } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowsSkeleton } from "@/components/ui/Skeleton";
import { useFlipLeaderboard } from "./useFlipLeaderboard";
import { LoungeStandingEntry } from "./types";

interface LoungeLeaderboardViewProps {
  groupId: string;
}

export function LoungeLeaderboardView({ groupId }: LoungeLeaderboardViewProps) {
  const [range, setRange] = useState<"week" | "all">("week");
  const [standings, setStandings] = useState<LoungeStandingEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchStandings = useCallback(async () => {
    if (!groupId) return;
    setIsLoading(true);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/quizzes/leaderboard?range=${range}`
      );
      if (res.ok) {
        const data = await res.json();
        setStandings(data.standings || []);
      }
    } catch (err) {
      console.error("Failed to fetch lounge leaderboard:", err);
    } finally {
      setIsLoading(false);
    }
  }, [groupId, range]);

  useEffect(() => {
    fetchStandings();
  }, [fetchStandings]);

  const { setRowRef, metaById } = useFlipLeaderboard(
    standings,
    (e) => e.userId,
    (e) => e.rank,
    (e) => e.totalPoints
  );

  return (
    <div className="space-y-4">
      {/* Tab filter: This Week vs All Time */}
      <div className="flex items-center justify-between gap-4">
        <p className="font-sans text-xs text-[var(--text-secondary)]">
          Points earned exclusively from competitive contests in this lounge.
        </p>

        <div className="flex items-center gap-1 p-0.5 bg-[var(--bg-inset)] rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono shrink-0">
          <button
            type="button"
            onClick={() => setRange("week")}
            className={`px-3 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer ${
              range === "week"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            This Week
          </button>
          <button
            type="button"
            onClick={() => setRange("all")}
            className={`px-3 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer ${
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
        <TableRowsSkeleton rows={5} columns={5} label="Loading leaderboard" />
      ) : standings.length === 0 ? (
        <EmptyState
          title="No contest points yet"
          description="Points are earned by participating in timed contests. Schedule or join a contest to appear on the leaderboard."
        />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left text-xs font-sans border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 text-[var(--text-secondary)] font-mono uppercase text-[0.6875rem]">
                <th className="py-3 px-4 w-16 text-center">Rank</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-center">Contests</th>
                <th className="py-3 px-4 text-right">Total Time</th>
                <th className="py-3 px-4 text-right">Points</th>
                <th className="py-3 px-4 w-14 text-right">Move</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {standings.map((entry) => {
                const meta = metaById[entry.userId];
                const delta = meta?.rankDelta ?? 0;
                const displayPoints = meta?.displayScore ?? entry.totalPoints;

                return (
                  <tr
                    key={entry.userId}
                    ref={setRowRef(entry.userId)}
                    className={`relative hover:bg-[var(--bg-inset)]/30 transition-colors ${
                      entry.isCurrentUser ? "bg-[var(--bg-inset)]/50 font-medium" : ""
                    }`}
                  >
                    <td className="py-3 px-4 text-center font-serif text-base tabular-nums text-[var(--text-primary)] relative">
                      {entry.isCurrentUser && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[var(--text-primary)]"
                        />
                      )}
                      {entry.rank}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-6 h-6 rounded-full bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-center font-mono text-[0.6875rem] text-[var(--text-secondary)]">
                          {entry.userName.substring(0, 2).toUpperCase()}
                        </div>
                        <span className="truncate max-w-[200px] text-[var(--text-primary)]">
                          {entry.userName}
                          {entry.isCurrentUser ? " (You)" : ""}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-[var(--text-secondary)]">
                      {entry.contestsPlayed}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {entry.totalSeconds}s
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-sm text-[var(--text-primary)]">
                      {displayPoints} pts
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[0.6875rem] tabular-nums">
                      {delta !== 0 ? (
                        <span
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
