"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Clock } from "lucide-react";
import { BULLET_GAME_MODES, MAX_BULLET_LENGTH, MIN_BULLET_LENGTH, TAB_SWITCH_NOTICE } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { MicDictationBar } from "../dictation/MicDictationBar";
import { useBulletDictation } from "../dictation/useBulletDictation";
import { BulletResultView } from "./BulletResultView";
import type { BulletAttemptStartResponse, BulletAttemptSubmitResponse } from "./types";

export interface BulletGamePlayerProps {
  groupId: string;
  attempt: BulletAttemptStartResponse;
  onCancel: () => void;
}

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function BulletGamePlayer({ groupId, attempt, onCancel }: BulletGamePlayerProps) {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000))
  );
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulletAttemptSubmitResponse | null>(null);
  const lastSwitchAtRef = useRef(0);
  const submittingRef = useRef(false);

  const {
    bullets,
    bulletsRef,
    activeBulletIndex,
    selectBullet,
    advanceBullet,
    updateBullet,
    dictation,
  } = useBulletDictation({
    groupId,
    bulletCount: attempt.bulletCount,
    bulletInputPrefix: "bullet-input",
    isActive: !result && !isSubmitting,
    remainingSeconds,
  });

  useEffect(() => {
    if (result) return;
    const tick = () => setRemainingSeconds(Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [attempt.deadlineAt, result]);

  useEffect(() => {
    if (result) return;
    const recordSwitch = () => {
      const now = Date.now();
      if (now - lastSwitchAtRef.current < 250) return;
      lastSwitchAtRef.current = now;
      setTabSwitchCount((c) => c + 1);
    };
    const onVisibility = () => { if (document.hidden) recordSwitch(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", recordSwitch);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", recordSwitch);
    };
  }, [result]);

  if (result) {
    return <BulletResultView questionText={attempt.questionText} result={result} onDone={onCancel} />;
  }

  const minLen = attempt.minBulletLength || MIN_BULLET_LENGTH;
  const incompleteCount = bullets.filter((b) => b.trim().length < minLen).length;
  const allBulletsValid = bullets.every((b) => {
    const len = b.trim().length;
    return len >= minLen && len <= MAX_BULLET_LENGTH;
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!allBulletsValid || submittingRef.current || dictation.isTranscribing) return;
    submittingRef.current = true;
    setError(null);
    await dictation.stopAndFlush();
    const finalBullets = bulletsRef.current.map((b) => b.trim());
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/bullet-game/${attempt.attemptId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bullets: finalBullets, tabSwitchCount }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to grade bullet attempt");
      setResult(data as BulletAttemptSubmitResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit attempt");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Card interactive={false}>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" variant="ghost" size="sm" icon={<ArrowLeft className="w-3.5 h-3.5" />} onClick={() => { dictation.cancelListening(); onCancel(); }}>Exit</Button>
          <Badge variant="neutral">{BULLET_GAME_MODES[attempt.mode].label}</Badge>
          <Badge variant="subtle">{attempt.intensity}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">Tab switches: {tabSwitchCount}</Badge>
          <Badge variant="neutral" className="font-mono" role="timer" aria-label={`Time remaining: ${formatRemaining(remainingSeconds)}`}>
            <Clock className="w-3 h-3" aria-hidden="true" />
            <span>{formatRemaining(remainingSeconds)}</span>
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-xs text-[var(--text-secondary)]">{attempt.tabSwitchNotice || TAB_SWITCH_NOTICE}</p>
          {remainingSeconds === 0 && (
            <span className="font-mono text-xs text-[var(--text-primary)]">Countdown reached 00:00 (server enforces deadline).</span>
          )}
        </div>

        <div className="space-y-1.5">
          <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Question</p>
          <p className="font-sans text-base text-[var(--text-primary)] leading-relaxed">{attempt.questionText}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <MicDictationBar
            dictation={dictation}
            isActive={!result && !isSubmitting}
            remainingSeconds={remainingSeconds}
            totalSeconds={attempt.timeLimitSeconds}
            incompleteCount={incompleteCount}
            targetLabel={`Bullet ${activeBulletIndex + 1}`}
            voiceHint='Say "next bullet" to advance · Alt+M toggles mic'
            onNextTarget={advanceBullet}
          />
          {bullets.map((value, idx) => {
            const len = value.trim().length;
            const meetsMin = len >= minLen;
            return (
              <div key={idx} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor={`bullet-input-${idx}`} className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Bullet {idx + 1}</label>
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-secondary)]">
                    {meetsMin && <Check className="w-3 h-3 text-[var(--text-primary)]" aria-hidden="true" />}
                    {len} / {minLen} min ({MAX_BULLET_LENGTH} max)
                  </span>
                </div>
                <textarea
                  id={`bullet-input-${idx}`}
                  rows={2}
                  value={value}
                  maxLength={MAX_BULLET_LENGTH}
                  onFocus={() => selectBullet(idx)}
                  onChange={(e) => updateBullet(idx, e.target.value)}
                  placeholder={`Write concise exam bullet ${idx + 1} (at least ${minLen} characters)...`}
                  className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] rounded-[var(--radius-button)] text-sm p-3 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)] shadow-none"
                />
              </div>
            );
          })}

          {error && (
            <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>
          )}

          <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span className="font-mono text-xs text-[var(--text-secondary)]">
              {allBulletsValid ? "All bullets meet minimum length." : `Complete all ${attempt.bulletCount} bullets (${minLen}+ characters each) to submit.`}
            </span>
            <Button type="submit" variant="primary" size="sm" disabled={!allBulletsValid || dictation.isTranscribing} isLoading={isSubmitting}>Submit for Strict Grading</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
