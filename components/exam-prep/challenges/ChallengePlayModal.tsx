"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { BULLET_GAME_MODES, MAX_BULLET_LENGTH, MIN_BULLET_LENGTH, TAB_SWITCH_NOTICE } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TimerRing } from "@/components/ui/TimerRing";
import { MicDictationBar } from "../dictation/MicDictationBar";
import { useBulletDictation } from "../dictation/useBulletDictation";
import { BulletResultView } from "../bullet-game/BulletResultView";
import type { ChallengeStartResponse, ChallengeSubmitResponse } from "./types";

export interface ChallengePlayModalProps {
  groupId: string;
  challengeTitle: string;
  attempt: ChallengeStartResponse | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

export function ChallengePlayModal({ groupId, challengeTitle, attempt, isOpen, onClose, onSubmitted }: ChallengePlayModalProps) {
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    isOpen && attempt ? Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000)) : 0
  );
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChallengeSubmitResponse | null>(null);
  const lastSwitchAtRef = useRef(0);
  const submittingRef = useRef(false);

  const {
    bullets,
    bulletsRef,
    activeBulletIndex,
    selectBullet,
    advanceBullet,
    updateBullet,
    resetBullets,
    dictation,
  } = useBulletDictation({
    groupId,
    bulletCount: attempt?.bulletCount ?? 0,
    bulletInputPrefix: "challenge-bullet",
    isActive: isOpen && Boolean(attempt) && !result && !isSubmitting,
    remainingSeconds,
    initialActive: isOpen && Boolean(attempt),
  });

  const { cancelListening } = dictation;
  const handleClose = useCallback(() => {
    cancelListening();
    onClose();
  }, [cancelListening, onClose]);

  useEffect(() => {
    if (!isOpen || !attempt) return;
    resetBullets(attempt.bulletCount);
    setTabSwitchCount(0); setError(null); setResult(null);
    setRemainingSeconds(Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000)));
  }, [isOpen, attempt, resetBullets]);

  useEffect(() => {
    if (!isOpen || !attempt || result) return;
    const tick = () => setRemainingSeconds(Math.max(0, Math.ceil((new Date(attempt.deadlineAt).getTime() - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [isOpen, attempt, result]);

  useEffect(() => {
    if (!isOpen || !attempt || result) return;
    const recordSwitch = () => {
      const now = Date.now();
      if (now - lastSwitchAtRef.current < 250) return;
      lastSwitchAtRef.current = now;
      setTabSwitchCount((c) => c + 1);
    };
    const onVisibility = () => { if (document.hidden) recordSwitch(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", recordSwitch);
    return () => { document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("blur", recordSwitch); };
  }, [isOpen, attempt, result]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && !isSubmitting) handleClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose, isOpen, isSubmitting]);

  if (!isOpen || !attempt) return null;

  const minLen = attempt.minBulletLength || MIN_BULLET_LENGTH;
  const incompleteCount = bullets.filter((b) => b.trim().length < minLen).length;
  const allBulletsValid = bullets.length === attempt.bulletCount && bullets.every((b) => {
    const len = b.trim().length;
    return len >= minLen && len <= MAX_BULLET_LENGTH;
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!attempt || !allBulletsValid || submittingRef.current || dictation.isTranscribing) return;
    submittingRef.current = true;
    setError(null);
    await dictation.stopAndFlush();
    const finalBullets = bulletsRef.current.map((b) => b.trim());
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/challenges/${attempt.challengeId}/submit`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bullets: finalBullets, tabSwitchCount }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit challenge");
      setResult(data as ChallengeSubmitResponse);
      onSubmitted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit challenge");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="challenge-play-title">
      <div onClick={() => { if (!isSubmitting) handleClose(); }} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="challenge-play-title" className="font-serif text-lg font-normal truncate">{challengeTitle}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <Badge variant="neutral">{BULLET_GAME_MODES[attempt.mode].label}</Badge>
              <Badge variant="subtle">{attempt.intensity}</Badge>
              {!result && <Badge variant="outline">Tab switches: {tabSwitchCount}</Badge>}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {!result && (
              <TimerRing
                remainingSeconds={remainingSeconds}
                totalSeconds={attempt.timeLimitSeconds}
                label="Challenge time left"
              />
            )}
            <Button type="button" variant="ghost" size="sm" onClick={handleClose} disabled={isSubmitting} aria-label="Close modal"><X className="w-4 h-4" /></Button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {result ? (
            result.resultsRevealed && Array.isArray(result.gradedPoints) ? (
              <BulletResultView
                questionText={attempt.questionText}
                result={{
                  attemptId: result.attemptId, score: result.score ?? 0, maxMarks: result.maxMarks ?? 0,
                  tabSwitchCount: result.tabSwitchCount, tabSwitchNotice: result.tabSwitchNotice || TAB_SWITCH_NOTICE,
                  gradedPoints: result.gradedPoints, sampleAnswer: result.sampleAnswer ?? null,
                  provider: result.provider ?? "Grader", model: result.model ?? "Rubric",
                }}
                onDone={handleClose}
              />
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] space-y-2">
                  <p className="font-serif text-lg text-[var(--text-primary)]">Attempt Submitted</p>
                  <p className="font-sans text-sm text-[var(--text-secondary)]">{result.message || "Scores and rubric answers reveal after the window closes."}</p>
                  <Badge variant="outline">left the tab {result.tabSwitchCount} times</Badge>
                </div>
                <div className="flex justify-end"><Button type="button" variant="primary" size="sm" onClick={handleClose}>Done</Button></div>
              </div>
            )
          ) : (
            <>
              <div className="rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs text-[var(--text-secondary)]">{attempt.tabSwitchNotice || TAB_SWITCH_NOTICE}</p>
                {remainingSeconds === 0 && <span className="font-mono text-xs text-[var(--text-primary)]">Countdown reached 00:00 (server enforces deadline).</span>}
              </div>
              <div className="space-y-1.5">
                <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Question</p>
                <p className="font-sans text-base text-[var(--text-primary)] leading-relaxed">{attempt.questionText}</p>
              </div>
              <form onSubmit={handleSubmit} className="space-y-4">
                <MicDictationBar
                  dictation={dictation}
                  isActive={isOpen && Boolean(attempt) && !result && !isSubmitting}
                  remainingSeconds={remainingSeconds}
                  totalSeconds={attempt.timeLimitSeconds}
                  incompleteCount={incompleteCount}
                  targetLabel={`Bullet ${activeBulletIndex + 1}`}
                  voiceHint='Say "next bullet" to advance · Alt+M toggles mic'
                  onNextTarget={advanceBullet}
                />
                {bullets.map((value, idx) => {
                  const len = value.trim().length;
                  return (
                    <div key={idx} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor={`challenge-bullet-${idx}`} className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Bullet {idx + 1}</label>
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-secondary)]">
                          {len >= minLen && <Check className="w-3 h-3 text-[var(--text-primary)]" aria-hidden="true" />}
                          {len} / {minLen} min ({MAX_BULLET_LENGTH} max)
                        </span>
                      </div>
                      <textarea
                        id={`challenge-bullet-${idx}`} rows={2} value={value} maxLength={MAX_BULLET_LENGTH}
                        onFocus={() => selectBullet(idx)}
                        onChange={(e) => updateBullet(idx, e.target.value)}
                        placeholder={`Write concise exam bullet ${idx + 1} (at least ${minLen} characters)...`}
                        className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] rounded-[var(--radius-button)] text-sm p-3 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)] shadow-none"
                      />
                    </div>
                  );
                })}
                {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}
                <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {allBulletsValid ? "All bullets meet minimum length." : `Complete all ${attempt.bulletCount} bullets (${minLen}+ characters each) to submit.`}
                  </span>
                  <Button type="submit" variant="primary" size="sm" disabled={!allBulletsValid || dictation.isTranscribing} isLoading={isSubmitting}>Submit Challenge</Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
