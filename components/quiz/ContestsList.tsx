"use client";

import React from "react";
import {
  Calendar,
  Clock,
  Play,
  CheckCircle2,
  Users,
  Award,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRowSkeleton } from "@/components/ui/Skeleton";
import { ContestItem } from "./types";

interface ContestsListProps {
  contests: ContestItem[];
  isLoading: boolean;
  onStartContest: (contest: ContestItem) => void;
  onViewLeaderboard: (contest: ContestItem) => void;
  onScheduleNew: () => void;
}

function getContestState(contest: ContestItem) {
  const now = Date.now();
  const start = new Date(contest.startTime).getTime();
  const end = start + contest.durationMinutes * 60 * 1000;

  if (now < start) {
    const diffMin = Math.ceil((start - now) / 60000);
    return {
      status: "upcoming" as const,
      label: `Starts in ${diffMin}m`,
      variant: "neutral" as const,
    };
  }
  if (now >= start && now < end) {
    const remainingMin = Math.ceil((end - now) / 60000);
    return {
      status: "active" as const,
      label: `Live now (${remainingMin}m left)`,
      variant: "ochre" as const,
    };
  }
  return {
    status: "ended" as const,
    label: "Ended",
    variant: "subtle" as const,
  };
}

export function ContestsList({
  contests,
  isLoading,
  onStartContest,
  onViewLeaderboard,
  onScheduleNew,
}: ContestsListProps) {
  if (isLoading) {
    return <ListRowSkeleton rows={3} label="Loading contests" />;
  }

  if (contests.length === 0) {
    return (
      <EmptyState
        title="No contests scheduled"
        description="Challenge your study group with a timed contest window and real-time leaderboard."
        action={
          <Button variant="secondary" size="sm" onClick={onScheduleNew}>
            Schedule First Contest
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {contests.map((contest, idx) => {
        const state = getContestState(contest);
        const hasSubmitted = !!contest.userAttempt?.submittedAt;
        const hasStarted = !!contest.userAttempt?.startedAt;

        return (
          <div
            key={contest.id}
            style={{ "--sg-i": idx } as React.CSSProperties}
            className="sg-rise-in flex flex-col sm:flex-row items-start sm:items-center justify-between p-5 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] transition-colors gap-4"
          >
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={state.variant}>{state.label}</Badge>

                {hasSubmitted && (
                  <Badge variant="ochre">
                    <CheckCircle2 className="w-3 h-3 text-[var(--text-primary)]" />
                    <span>Submitted (Score: {contest.userAttempt?.score})</span>
                  </Badge>
                )}
              </div>

              <h3 className="font-serif text-lg font-normal text-[var(--text-primary)]">
                {contest.title}
              </h3>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] font-mono">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {new Date(contest.startTime).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {contest.durationMinutes} mins
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  {contest.participantCount} joined
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <Button
                variant="secondary"
                size="sm"
                icon={<Award className="w-3.5 h-3.5" />}
                onClick={() => onViewLeaderboard(contest)}
              >
                Leaderboard
              </Button>

              {state.status === "active" && !hasSubmitted && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Play className="w-3.5 h-3.5" />}
                  onClick={() => onStartContest(contest)}
                >
                  {hasStarted ? "Resume Contest" : "Start Contest"}
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
