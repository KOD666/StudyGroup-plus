"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Play, Plus, Trophy } from "lucide-react";
import { BULLET_GAME_MODES } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRowSkeleton } from "@/components/ui/Skeleton";
import { ChallengeLeaderboardModal } from "./ChallengeLeaderboardModal";
import { ChallengePlayModal } from "./ChallengePlayModal";
import { CreateChallengeModal } from "./CreateChallengeModal";
import type { ChallengeStartResponse, ChallengeStatus, PeerChallengeItem } from "./types";

export interface ChallengesPanelProps {
  groupId: string;
  isCreator?: boolean;
  currentUserId?: string;
}

const STATUS_BADGE: Record<ChallengeStatus, { label: string; variant: "outline" | "neutral" | "subtle"; dot?: boolean }> = {
  upcoming: { label: "Upcoming", variant: "outline" },
  open: { label: "Open", variant: "neutral", dot: true },
  closed: { label: "Closed", variant: "subtle" },
};

export function ChallengesPanel({ groupId, isCreator = false, currentUserId }: ChallengesPanelProps) {
  const [challenges, setChallenges] = useState<PeerChallengeItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [playState, setPlayState] = useState<{ title: string; attempt: ChallengeStartResponse } | null>(null);
  const [leaderboardChallenge, setLeaderboardChallenge] = useState<PeerChallengeItem | null>(null);

  const loadChallenges = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/challenges`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load peer challenges");
      setChallenges(Array.isArray(data.challenges) ? (data.challenges as PeerChallengeItem[]) : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load peer challenges");
    } finally {
      setIsLoading(false);
    }
  }, [groupId]);

  useEffect(() => { loadChallenges(); }, [loadChallenges]);

  async function handleStart(challenge: PeerChallengeItem) {
    setStartingId(challenge.id);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/challenges/${challenge.id}/start`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start challenge");
      setPlayState({ title: challenge.title, attempt: data as ChallengeStartResponse });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start challenge");
    } finally {
      setStartingId(null);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-14 rounded-[var(--radius-card)] skeleton-shimmer border border-[var(--border-hairline)]" />
        <ListRowSkeleton rows={3} label="Loading peer challenges" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <h2 className="font-serif text-2xl font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">Peer Challenges</h2>
          <p className="font-sans text-xs text-[var(--text-secondary)] mt-1">Scheduled rubric sprints where scores stay hidden until the window closes.</p>
        </div>
        {isCreator && (
          <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setIsCreateOpen(true)}>New Challenge</Button>
        )}
      </div>

      {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}

      {challenges.length === 0 ? (
        <EmptyState
          title="No challenges scheduled yet"
          description={
            isCreator
              ? "Schedule a peer challenge from any published rubric."
              : "Your lounge creator has not scheduled a peer challenge yet."
          }
          action={
            isCreator ? (
              <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(true)}>
                Schedule a challenge
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {challenges.map((c, idx) => {
            const badge = STATUS_BADGE[c.status];
            return (
              <Card
                key={c.id}
                interactive={false}
                style={{ "--sg-i": idx } as React.CSSProperties}
                className="sg-rise-in"
              >
                <CardContent className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={badge.variant} dot={badge.dot}>{badge.label}</Badge>
                      <Badge variant="subtle">{BULLET_GAME_MODES[c.mode]?.label ?? c.mode}</Badge>
                      <Badge variant="outline">{c.intensity}</Badge>
                      <Badge variant="subtle">{c.maxMarks} marks</Badge>
                      {c.submitted && <Badge variant="neutral">{c.resultsRevealed && c.score !== null ? `Score: ${c.score}/${c.maxMarks}` : "Submitted"}</Badge>}
                    </div>
                    <h3 className="font-serif text-lg font-normal text-[var(--text-primary)]">{c.title}</h3>
                    <p className="font-sans text-sm text-[var(--text-secondary)] leading-relaxed">{c.questionText}</p>
                    <p className="font-mono text-xs text-[var(--text-secondary)]">Starts {new Date(c.startTime).toLocaleString()} · {c.windowMinutes}m window</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {c.status === "open" && !c.submitted && (
                      <Button variant="secondary" size="sm" icon={<Play className="w-3.5 h-3.5" />} isLoading={startingId === c.id} onClick={() => handleStart(c)}>
                        {c.started ? "Resume" : "Start"}
                      </Button>
                    )}
                    {c.status !== "upcoming" && (
                      <Button variant="secondary" size="sm" icon={<Trophy className="w-3.5 h-3.5" />} onClick={() => setLeaderboardChallenge(c)}>View Leaderboard</Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <CreateChallengeModal groupId={groupId} isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} onCreated={loadChallenges} />
      <ChallengePlayModal groupId={groupId} challengeTitle={playState?.title ?? ""} attempt={playState?.attempt ?? null} isOpen={Boolean(playState)} onClose={() => setPlayState(null)} onSubmitted={loadChallenges} />
      <ChallengeLeaderboardModal groupId={groupId} challenge={leaderboardChallenge} currentUserId={currentUserId} isOpen={Boolean(leaderboardChallenge)} onClose={() => setLeaderboardChallenge(null)} />
    </div>
  );
}
