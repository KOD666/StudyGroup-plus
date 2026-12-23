"use client";

import React, { useState, useEffect, useCallback } from "react";
import { X, Trophy, CheckCircle2, AlertCircle, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowsSkeleton } from "@/components/ui/Skeleton";
import { useFlipLeaderboard } from "./useFlipLeaderboard";
import { ContestLeaderboardEntry, QuestionItem } from "./types";

interface ContestLeaderboardModalProps {
  groupId: string;
  contestId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function ContestLeaderboardModal({
  groupId,
  contestId,
  isOpen,
  onClose,
}: ContestLeaderboardModalProps) {
  const [contest, setContest] = useState<{
    id: string;
    title: string;
    deadline: string;
  } | null>(null);
  const [windowClosed, setWindowClosed] = useState(false);
  const [leaderboard, setLeaderboard] = useState<ContestLeaderboardEntry[]>([]);
  const [explanations, setExplanations] = useState<QuestionItem[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchLeaderboard = useCallback(async (isPoll = false) => {
    if (!groupId || !contestId) return;
    if (isPoll) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const res = await fetch(
        `/api/groups/${groupId}/quizzes/contests/${contestId}/leaderboard`
      );
      if (!res.ok) {
        throw new Error("Could not load contest standings. Please try again.");
      }
      const data = await res.json();
      setContest(data.contest);
      setWindowClosed(data.windowClosed);
      setLeaderboard(data.leaderboard || []);
      if (data.explanations) {
        setExplanations(data.explanations);
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load contest standings. Please try again."
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [groupId, contestId]);

  // Polling every 5 seconds, paused when tab is hidden (document.hidden)
  useEffect(() => {
    if (!isOpen) return;

    fetchLeaderboard(false);

    const interval = setInterval(() => {
      if (!document.hidden && !windowClosed) {
        fetchLeaderboard(true);
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [isOpen, fetchLeaderboard, windowClosed]);

  const { setRowRef, metaById } = useFlipLeaderboard(
    leaderboard,
    (e) => e.userId,
    (e) => e.rank,
    (e) => e.score
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[rgba(10,10,10,0.6)] backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[var(--radius-modal)] text-[var(--text-primary)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-[var(--text-primary)]" />
            <div>
              <h2 className="font-serif text-lg sm:text-xl font-normal truncate max-w-md">
                {contest?.title || "Contest Leaderboard"}
              </h2>
              <div className="flex items-center gap-2 font-mono text-[0.6875rem] text-[var(--text-secondary)]">
                <span>{windowClosed ? "Window Closed" : "Live Standings"}</span>
                {!windowClosed && isRefreshing && (
                  <span
                    className="inline-flex items-center gap-1.5 text-[var(--text-primary)]"
                    aria-live="polite"
                  >
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-1" />
                      <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-2" />
                      <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-3" />
                    </span>
                    <span>Updating</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {error && leaderboard.length > 0 && (
            <div
              role="alert"
              className="p-3 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-focus)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                {error}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchLeaderboard(true)}
              >
                Retry
              </Button>
            </div>
          )}

          {isLoading ? (
            <TableRowsSkeleton rows={4} columns={5} label="Loading standings" />
          ) : error && leaderboard.length === 0 ? (
            <EmptyState
              title="Unable to load standings"
              description={error}
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void fetchLeaderboard(false)}
                >
                  Retry
                </Button>
              }
            />
          ) : leaderboard.length === 0 ? (
            <EmptyState
              title="No submissions yet"
              description="Standings will reorder live here as participants submit their attempts."
            />
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)]">
              <table className="w-full text-left text-xs font-sans border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 text-[var(--text-secondary)] font-mono uppercase text-[0.6875rem]">
                    <th className="py-2.5 px-3 w-12 text-center">Rank</th>
                    <th className="py-2.5 px-3">Participant</th>
                    <th className="py-2.5 px-3 text-right">Score</th>
                    <th className="py-2.5 px-3 text-right">Time</th>
                    <th className="py-2.5 px-3 w-12 text-right">Move</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {leaderboard.map((entry) => {
                    const meta = metaById[entry.userId];
                    const delta = meta?.rankDelta ?? 0;
                    const displayScore = meta?.displayScore ?? entry.score;

                    return (
                      <tr
                        key={entry.userId}
                        ref={setRowRef(entry.userId)}
                        className={
                          entry.isCurrentUser
                            ? "bg-[var(--bg-inset)]/50 font-medium"
                            : "hover:bg-[var(--bg-inset)]/30"
                        }
                      >
                        <td className="py-3 px-3 text-center font-serif text-base tabular-nums relative text-[var(--text-primary)]">
                          {entry.isCurrentUser && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[var(--text-primary)]"
                            />
                          )}
                          {entry.rank}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            <div className="w-5 h-5 rounded-full bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-center font-mono text-[0.625rem] text-[var(--text-secondary)]">
                              {entry.userName.substring(0, 2).toUpperCase()}
                            </div>
                            <span className="truncate max-w-[150px]">
                              {entry.userName}
                              {entry.isCurrentUser ? " (You)" : ""}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {displayScore} pts
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {entry.totalSeconds}s
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-[0.6875rem] tabular-nums">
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

          {/* Correct Answers and Explanations (Shown only once window closes) */}
          {windowClosed && explanations && explanations.length > 0 && (
            <div className="space-y-4 pt-4 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--text-primary)]" />
                <h4 className="font-mono text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                  Official Solutions &amp; Explanations
                </h4>
              </div>

              {explanations.map((q) => (
                <div
                  key={q.id}
                  className="p-3.5 rounded-[var(--radius-card)] bg-[var(--bg-inset)]/40 border border-[var(--border-hairline)] text-xs space-y-2"
                >
                  <p className="font-medium text-[var(--text-primary)]">
                    {q.orderNum}. {q.prompt}
                  </p>
                  <div className="space-y-1 pl-2">
                    {q.options.map((opt, idx) => (
                      <div
                        key={idx}
                        className={`flex items-center gap-2 ${
                          idx === q.correctOption
                            ? "text-[var(--text-primary)] font-semibold"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <span className="font-mono">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span>{opt}</span>
                        {idx === q.correctOption && (
                          <span className="text-[0.625rem] font-mono px-1.5 py-0.2 rounded bg-[var(--invert-bg)] text-[var(--invert-text)]">
                            Correct
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {q.explanation && (
                    <div className="border-l-2 border-[var(--border-focus)] pl-2.5 py-0.5 text-[0.6875rem] text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Explanation:{" "}
                      </span>
                      {q.explanation}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end p-4 border-t border-[var(--border-hairline)]">
          <Button variant="secondary" size="md" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
