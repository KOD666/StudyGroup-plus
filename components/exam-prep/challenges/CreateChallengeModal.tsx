"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { BULLET_GAME_MODES, INTENSITY_MULTIPLIERS } from "@/lib/exam-prep/grader/constants";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { BulletGameMode, ExamRubricItem, IntensityLevel } from "./types";

export interface CreateChallengeModalProps {
  groupId: string;
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const fieldCls = "w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] rounded-[var(--radius-button)] text-sm px-3 py-2 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)] shadow-none";
const labelCls = "font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]";

function defaultLocalDatetime(): string {
  const d = new Date(Date.now() + 5 * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CreateChallengeModal({ groupId, isOpen, onClose, onCreated }: CreateChallengeModalProps) {
  const [rubrics, setRubrics] = useState<ExamRubricItem[]>([]);
  const [loadingRubrics, setLoadingRubrics] = useState(false);
  const [title, setTitle] = useState("");
  const [rubricId, setRubricId] = useState("");
  const [mode, setMode] = useState<BulletGameMode>("3_bullets");
  const [intensity, setIntensity] = useState<IntensityLevel>("standard");
  const [startTime, setStartTime] = useState(defaultLocalDatetime);
  const [windowMinutes, setWindowMinutes] = useState("30");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setTitle("");
    setMode("3_bullets");
    setIntensity("standard");
    setStartTime(defaultLocalDatetime());
    setWindowMinutes("30");

    let cancelled = false;
    (async () => {
      setLoadingRubrics(true);
      try {
        const res = await fetch(`/api/groups/${groupId}/exam-prep/rubrics?includeDrafts=true`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load rubrics");
        if (cancelled) return;
        const published = (Array.isArray(data.rubrics) ? (data.rubrics as ExamRubricItem[]) : []).filter(
          (r) => r.status === "published"
        );
        setRubrics(published);
        setRubricId(published[0]?.id ?? "");
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load rubrics");
      } finally {
        if (!cancelled) setLoadingRubrics(false);
      }
    })();

    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => { cancelled = true; window.removeEventListener("keydown", onKeyDown); };
  }, [groupId, isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const parsedStart = new Date(startTime);
    const winMins = Number(windowMinutes);
    if (!cleanTitle) return setError("Challenge title is required.");
    if (!rubricId) return setError("Select a published rubric.");
    if (Number.isNaN(parsedStart.getTime())) return setError("Enter a valid start date and time.");
    if (!Number.isInteger(winMins) || winMins < 5 || winMins > 180) {
      return setError("Window duration must be a whole number from 5 to 180 minutes.");
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/challenges`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rubricId,
          title: cleanTitle,
          mode,
          intensity,
          startTime: parsedStart.toISOString(),
          windowMinutes: winMins,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to schedule challenge");
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to schedule challenge");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="create-challenge-title">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div>
            <h2 id="create-challenge-title" className="font-serif text-lg font-normal">Schedule Peer Challenge</h2>
            <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5">Members answer the same published rubric within a shared time window.</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close modal"><X className="w-4 h-4" /></Button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <Input label="Challenge Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} placeholder="e.g. Week 4 Contract Law Sprint" required />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="challenge-rubric" className={labelCls}>Published Rubric</label>
            <select id="challenge-rubric" value={rubricId} onChange={(e) => setRubricId(e.target.value)} disabled={loadingRubrics || rubrics.length === 0} className={fieldCls}>
              {loadingRubrics && <option value="">Loading rubrics...</option>}
              {!loadingRubrics && rubrics.length === 0 && <option value="">No published rubrics available</option>}
              {rubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.questionText.length > 72 ? `${r.questionText.slice(0, 72)}...` : r.questionText} ({r.maxMarks}m)
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="challenge-mode" className={labelCls}>Mode</label>
              <select id="challenge-mode" value={mode} onChange={(e) => setMode(e.target.value as BulletGameMode)} className={fieldCls}>
                {(Object.keys(BULLET_GAME_MODES) as BulletGameMode[]).map((k) => (
                  <option key={k} value={k}>{BULLET_GAME_MODES[k].label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="challenge-intensity" className={labelCls}>Intensity</label>
              <select id="challenge-intensity" value={intensity} onChange={(e) => setIntensity(e.target.value as IntensityLevel)} className={fieldCls}>
                {(Object.keys(INTENSITY_MULTIPLIERS) as IntensityLevel[]).map((k) => (
                  <option key={k} value={k}>{k} ({INTENSITY_MULTIPLIERS[k]}x)</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Start Time (Local)" type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            <Input label="Window (5-180 min)" type="number" min={5} max={180} value={windowMinutes} onChange={(e) => setWindowMinutes(e.target.value)} required />
          </div>
          {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" disabled={loadingRubrics || rubrics.length === 0} isLoading={isSubmitting}>Schedule Challenge</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
