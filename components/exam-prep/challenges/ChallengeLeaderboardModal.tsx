"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { TAB_SWITCH_NOTICE } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowsSkeleton } from "@/components/ui/Skeleton";
import {
  HairlineTable, HairlineTableBody, HairlineTableCell,
  HairlineTableHead, HairlineTableHeadCell, HairlineTableRow,
} from "@/components/ui/HairlineTable";
import { useFlipLeaderboard } from "@/components/quiz/useFlipLeaderboard";
import { BulletResultView } from "../bullet-game/BulletResultView";
import type { BulletAttemptSubmitResponse } from "../bullet-game/types";
import type { ChallengeLeaderboardResponse, PeerChallengeItem } from "./types";

export interface ChallengeLeaderboardModalProps {
  groupId: string;
  challenge: PeerChallengeItem | null;
  currentUserId?: string;
  isOpen: boolean;
  onClose: () => void;
}

const formatDuration = (seconds: number | null) =>
  seconds === null || !Number.isFinite(seconds) ? "—" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function buildMyResult(data: ChallengeLeaderboardResponse, challengeId: string, currentUserId?: string): BulletAttemptSubmitResponse | null {
  const myAttempt = data.myAttempt;
  const myEntry = currentUserId ? data.leaderboard.find((e) => e.userId === currentUserId) : undefined;
  const gradedPoints = myAttempt?.gradedPoints ?? data.gradedPoints;
  if (!data.resultsRevealed || !Array.isArray(gradedPoints) || gradedPoints.length === 0) return null;
  return {
    attemptId: myAttempt?.attemptId ?? challengeId,
    score: myAttempt?.score ?? myEntry?.score ?? 0,
    maxMarks: myAttempt?.maxMarks ?? myEntry?.maxMarks ?? 0,
    tabSwitchCount: myAttempt?.tabSwitchCount ?? myEntry?.tabSwitchCount ?? 0,
    tabSwitchNotice: myAttempt?.tabSwitchNotice ?? TAB_SWITCH_NOTICE,
    gradedPoints,
    sampleAnswer: myAttempt?.sampleAnswer ?? data.sampleAnswer ?? null,
    provider: myAttempt?.provider ?? "Grader",
    model: myAttempt?.model ?? "Rubric",
  };
}

export function ChallengeLeaderboardModal({ groupId, challenge, currentUserId, isOpen, onClose }: ChallengeLeaderboardModalProps) {
  const [data, setData] = useState<ChallengeLeaderboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (silent = false) => {
    if (!challenge) return;
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/challenges/${challenge.id}/leaderboard`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to load leaderboard");
      setData(body as ChallengeLeaderboardResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load leaderboard");
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [groupId, challenge]);

  useEffect(() => {
    if (!isOpen || !challenge) return;
    setData(null);
    loadLeaderboard(false);
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, challenge, loadLeaderboard, onClose]);

  useEffect(() => {
    if (!isOpen || !challenge || data?.resultsRevealed) return;
    const id = window.setInterval(() => { if (!document.hidden) loadLeaderboard(true); }, 10_000);
    return () => window.clearInterval(id);
  }, [isOpen, challenge, data?.resultsRevealed, loadLeaderboard]);

  const entries = data?.leaderboard ?? [];
  const { setRowRef, metaById } = useFlipLeaderboard(
    entries,
    (e) => e.userId,
    (e) => e.rank,
    (e) => e.score
  );

  if (!isOpen || !challenge) return null;

  const revealed = Boolean(data?.resultsRevealed);
  const windowEnd = data?.windowEnd ?? data?.challenge?.windowEnd ?? challenge.windowEnd;
  const myResult = data ? buildMyResult(data, challenge.id, currentUserId) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="leaderboard-modal-title">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="leaderboard-modal-title" className="font-serif text-lg font-normal truncate">{challenge.title} Leaderboard</h2>
            <p className="font-mono text-xs text-[var(--text-secondary)] mt-0.5">Window closes {new Date(windowEnd).toLocaleString()}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close modal"><X className="w-4 h-4" /></Button>
        </div>

        <div className="p-6 space-y-5">
          {!revealed && (
            <div className="p-3.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] flex flex-wrap items-center justify-between gap-2">
              <p className="font-sans text-sm text-[var(--text-primary)]">Scores and rubric answers reveal after the window closes</p>
              <Badge variant="subtle">Polling every 10s</Badge>
            </div>
          )}

          {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}

          {isLoading && !data ? (
            <TableRowsSkeleton rows={4} columns={5} label="Loading challenge leaderboard" />
          ) : data && data.leaderboard.length === 0 ? (
            <EmptyState
              title="No submissions yet"
              description="Standings will reorder live here as participants submit."
            />
          ) : data ? (
            <HairlineTable>
              <HairlineTableHead>
                <HairlineTableRow>
                  <HairlineTableHeadCell>Rank</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Member</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Score</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Time</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Tab Switches</HairlineTableHeadCell>
                  <HairlineTableHeadCell className="text-right">Move</HairlineTableHeadCell>
                </HairlineTableRow>
              </HairlineTableHead>
              <HairlineTableBody>
                {data.leaderboard.map((entry) => {
                  const isMe = Boolean(currentUserId && entry.userId === currentUserId);
                  const meta = metaById[entry.userId];
                  const delta = meta?.rankDelta ?? 0;
                  const displayScore = meta?.displayScore ?? entry.score;

                  return (
                    <HairlineTableRow
                      key={entry.userId}
                      ref={setRowRef(entry.userId)}
                      className={isMe ? "bg-[var(--bg-inset)]/50 font-medium" : ""}
                    >
                      <HairlineTableCell className="font-serif text-base tabular-nums relative">
                        {isMe && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[var(--text-primary)]"
                          />
                        )}
                        {revealed && entry.rank !== null ? entry.rank : "—"}
                      </HairlineTableCell>
                      <HairlineTableCell className="font-sans text-sm">{entry.userName}{isMe ? " (You)" : ""}</HairlineTableCell>
                      <HairlineTableCell className="font-mono text-xs tabular-nums">
                        {revealed && entry.submitted && entry.score !== null ? `${displayScore} / ${entry.maxMarks}` : entry.submitted ? "Submitted" : "—"}
                      </HairlineTableCell>
                      <HairlineTableCell className="font-mono text-xs tabular-nums">{revealed ? formatDuration(entry.totalSeconds) : "—"}</HairlineTableCell>
                      <HairlineTableCell className="font-mono text-xs tabular-nums">{revealed && entry.submitted ? entry.tabSwitchCount : "—"}</HairlineTableCell>
                      <HairlineTableCell className="font-mono text-[0.6875rem] tabular-nums text-right">
                        {delta !== 0 ? (
                          <span className={`sg-rise-in inline-flex items-center justify-end gap-0.5 ${delta > 0 ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}>
                            {delta > 0 ? <ChevronUp className="w-3 h-3" aria-hidden="true" /> : <ChevronDown className="w-3 h-3" aria-hidden="true" />}
                            {Math.abs(delta)}
                          </span>
                        ) : "—"}
                      </HairlineTableCell>
                    </HairlineTableRow>
                  );
                })}
              </HairlineTableBody>
            </HairlineTable>
          ) : null}

          {myResult && <BulletResultView questionText={data?.challenge?.questionText ?? challenge.questionText} result={myResult} onDone={onClose} />}
        </div>
      </div>
    </div>
  );
}
