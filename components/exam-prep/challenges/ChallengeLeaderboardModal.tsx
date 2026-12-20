"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { TAB_SWITCH_NOTICE } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  HairlineTable, HairlineTableBody, HairlineTableCell,
  HairlineTableHead, HairlineTableHeadCell, HairlineTableRow,
} from "@/components/ui/HairlineTable";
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
            <div className="h-32 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] animate-pulse" />
          ) : data && data.leaderboard.length === 0 ? (
            <div className="p-6 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-center font-sans text-sm text-[var(--text-secondary)]">No submissions recorded yet.</div>
          ) : data ? (
            <HairlineTable>
              <HairlineTableHead>
                <HairlineTableRow>
                  <HairlineTableHeadCell>Rank</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Member</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Score</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Time</HairlineTableHeadCell>
                  <HairlineTableHeadCell>Tab Switches</HairlineTableHeadCell>
                </HairlineTableRow>
              </HairlineTableHead>
              <HairlineTableBody>
                {data.leaderboard.map((entry) => (
                  <HairlineTableRow key={entry.userId}>
                    <HairlineTableCell className="font-mono text-xs">{revealed && entry.rank !== null ? `#${entry.rank}` : "—"}</HairlineTableCell>
                    <HairlineTableCell className="font-sans text-sm">{entry.userName}{currentUserId && entry.userId === currentUserId ? " (You)" : ""}</HairlineTableCell>
                    <HairlineTableCell className="font-mono text-xs">{revealed && entry.submitted && entry.score !== null ? `${entry.score} / ${entry.maxMarks}` : entry.submitted ? "Submitted" : "—"}</HairlineTableCell>
                    <HairlineTableCell className="font-mono text-xs">{revealed ? formatDuration(entry.totalSeconds) : "—"}</HairlineTableCell>
                    <HairlineTableCell className="font-mono text-xs">{revealed && entry.submitted ? entry.tabSwitchCount : "—"}</HairlineTableCell>
                  </HairlineTableRow>
                ))}
              </HairlineTableBody>
            </HairlineTable>
          ) : null}

          {myResult && <BulletResultView questionText={data?.challenge?.questionText ?? challenge.questionText} result={myResult} onDone={onClose} />}
        </div>
      </div>
    </div>
  );
}
