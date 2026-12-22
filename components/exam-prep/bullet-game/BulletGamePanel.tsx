"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Play, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { BULLET_GAME_MODES, GAME_INPUT_MODES, INTENSITY_MULTIPLIERS, computeTimeLimitSeconds } from "@/lib/exam-prep/grader/constants";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { MicPreflightButton } from "../dictation/MicDictationBar";
import { useMicPermission } from "../dictation/useGameDictation";
import { BulletGamePlayer } from "./BulletGamePlayer";
import { RubricEditorModal } from "./RubricEditorModal";
import { UniversityPresetModal } from "./UniversityPresetModal";
import type { AccessibleAssetOption, BulletAttemptStartResponse, BulletGameMode, ExamRubricItem, GameInputMode, IntensityLevel, UniversityPresetItem } from "./types";

export interface BulletGamePanelProps {
  groupId: string;
  isCreator?: boolean;
  currentUserId?: string;
  initialRubrics?: ExamRubricItem[];
}

const formatSeconds = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function BulletGamePanel({ groupId, isCreator = false, currentUserId, initialRubrics }: BulletGamePanelProps) {
  const [rubrics, setRubrics] = useState<ExamRubricItem[]>(initialRubrics ?? []);
  const [presets, setPresets] = useState<UniversityPresetItem[]>([]);
  const [assets, setAssets] = useState<AccessibleAssetOption[]>([]);
  const [mode, setMode] = useState<BulletGameMode>("3_bullets");
  const [intensity, setIntensity] = useState<IntensityLevel>("standard");
  const [inputMode, setInputMode] = useState<GameInputMode>("typed");
  const [activeAttempt, setActiveAttempt] = useState<BulletAttemptStartResponse | null>(null);
  const [startingRubricId, setStartingRubricId] = useState<string | null>(null);
  const [deletingRubricId, setDeletingRubricId] = useState<string | null>(null);
  const [editingRubric, setEditingRubric] = useState<ExamRubricItem | null>(null);
  const [isRubricModalOpen, setIsRubricModalOpen] = useState(false);
  const [isPresetModalOpen, setIsPresetModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(initialRubrics === undefined);
  const [error, setError] = useState<string | null>(null);
  const micPermission = useMicPermission();

  const loadData = useCallback(async () => {
    setIsLoading(true); setError(null);
    try {
      const [rubricRes, presetRes, assetRes] = await Promise.all([
        fetch(`/api/groups/${groupId}/exam-prep/rubrics${isCreator ? "?includeDrafts=true" : ""}`),
        fetch(`/api/groups/${groupId}/exam-prep/presets`),
        fetch(`/api/assets?groupId=${groupId}`),
      ]);
      const rubricData = await rubricRes.json();
      if (!rubricRes.ok) throw new Error(rubricData.error || "Failed to load rubrics");
      setRubrics(Array.isArray(rubricData.rubrics) ? rubricData.rubrics : []);
      if (presetRes.ok) { const d = await presetRes.json(); setPresets(Array.isArray(d.presets) ? d.presets : []); }
      if (assetRes.ok) {
        const d = await assetRes.json();
        setAssets((Array.isArray(d.assets) ? (d.assets as AccessibleAssetOption[]) : []).filter((a) => a.canAccess !== false));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load bullet game data");
    } finally { setIsLoading(false); }
  }, [groupId, isCreator]);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleStart(rubricId: string) {
    setStartingRubricId(rubricId); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/bullet-game/start`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rubricId, mode, intensity, inputMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to start attempt");
      setActiveAttempt(data as BulletAttemptStartResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start attempt");
    } finally { setStartingRubricId(null); }
  }

  async function handleDeleteRubric(rubricId: string) {
    setDeletingRubricId(rubricId); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/rubrics/${rubricId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete rubric");
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete rubric");
    } finally { setDeletingRubricId(null); }
  }

  if (activeAttempt) return <BulletGamePlayer groupId={groupId} attempt={activeAttempt} onCancel={() => setActiveAttempt(null)} />;
  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading bullet game">
        <div className="h-14 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" />
        <div className="h-36 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] animate-pulse" />
      </div>
    );
  }

  const presetNames = new Map(presets.map((p) => [p.id, p.name]));
  const effectiveSeconds = computeTimeLimitSeconds(mode, intensity, { inputMode });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
        <div>
          <h2 className="font-serif text-2xl font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">Bullet Game</h2>
          <p className="font-sans text-xs text-[var(--text-secondary)] mt-1">Timed recall drills graded point-by-point against lounge rubrics.</p>
        </div>
        {isCreator && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="w-3.5 h-3.5" />} onClick={() => setIsPresetModalOpen(true)}>Grading Presets</Button>
            <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => { setEditingRubric(null); setIsRubricModalOpen(true); }}>New Rubric</Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="group" aria-label="Bullet mode">
            {(Object.keys(BULLET_GAME_MODES) as BulletGameMode[]).map((key) => (
              <button key={key} type="button" onClick={() => setMode(key)} className={`px-2.5 py-1 rounded-[var(--radius-button)] font-mono text-xs transition-colors duration-[var(--dur-fast)] cursor-pointer ${mode === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{BULLET_GAME_MODES[key].label}</button>
            ))}
          </div>
          <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="group" aria-label="Intensity level">
            {(Object.keys(INTENSITY_MULTIPLIERS) as IntensityLevel[]).map((key) => (
              <button key={key} type="button" onClick={() => setIntensity(key)} className={`px-2.5 py-1 rounded-[var(--radius-button)] font-mono text-xs capitalize transition-colors duration-[var(--dur-fast)] cursor-pointer ${intensity === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{key} ({INTENSITY_MULTIPLIERS[key]}x)</button>
            ))}
          </div>
          <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="group" aria-label="Input mode">
            {GAME_INPUT_MODES.map((key) => (
              <button key={key} type="button" aria-pressed={inputMode === key} onClick={() => setInputMode(key)} className={`px-2.5 py-1 rounded-[var(--radius-button)] font-mono text-xs transition-colors duration-[var(--dur-fast)] cursor-pointer ${inputMode === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{key === "typed" ? "Typed" : "Voice (+15% time)"}</button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MicPreflightButton permission={micPermission.permission} isChecking={micPermission.isChecking} onRequest={micPermission.requestPermission} />
          <span className="font-mono text-xs text-[var(--text-secondary)]">Time limit: {formatSeconds(effectiveSeconds)}</span>
        </div>
      </div>

      {micPermission.error && (
        <p role="alert" className="font-mono text-xs text-[var(--text-primary)] px-1">{micPermission.error}</p>
      )}

      {error && (
        <div role="alert" className="rounded-[var(--radius-button)] border border-[var(--border-focus)] bg-[var(--bg-inset)] px-4 py-3 flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-[var(--text-primary)]">{error}</span>
          <Button variant="secondary" size="sm" onClick={loadData}>Retry</Button>
        </div>
      )}

      {rubrics.length === 0 ? (
        <Card interactive={false}>
          <CardContent className="py-10 text-center space-y-3">
            <h3 className="font-serif text-lg font-normal text-[var(--text-primary)]">No rubrics available</h3>
            <p className="font-sans text-sm text-[var(--text-secondary)] max-w-md mx-auto">{isCreator ? "Create a rubric from a lounge note or model answer to start a timed bullet drill." : "The lounge owner has not published any rubrics yet."}</p>
            {isCreator && <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => { setEditingRubric(null); setIsRubricModalOpen(true); }}>Create Rubric</Button>}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {rubrics.map((rubric) => {
            const canManage = isCreator || (currentUserId && rubric.creatorId === currentUserId);
            return (
              <Card key={rubric.id} interactive={false}>
                <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <p className="font-sans text-sm text-[var(--text-primary)] leading-relaxed">{rubric.questionText}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral">{rubric.maxMarks} marks</Badge>
                      <Badge variant="subtle">{rubric.pointCount} points</Badge>
                      <Badge variant="outline">{rubric.status}</Badge>
                      {rubric.presetId && presetNames.get(rubric.presetId) && <Badge variant="subtle">{presetNames.get(rubric.presetId)}</Badge>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canManage && <Button variant="secondary" size="sm" icon={<Pencil className="w-3.5 h-3.5" />} onClick={() => { setEditingRubric(rubric); setIsRubricModalOpen(true); }}>Edit</Button>}
                    {canManage && <Button variant="ghost" size="sm" isLoading={deletingRubricId === rubric.id} onClick={() => handleDeleteRubric(rubric.id)} aria-label="Delete rubric"><Trash2 className="w-3.5 h-3.5" /></Button>}
                    <Button variant="primary" size="sm" icon={<Play className="w-3.5 h-3.5" />} isLoading={startingRubricId === rubric.id} onClick={() => handleStart(rubric.id)}>Start</Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <RubricEditorModal groupId={groupId} isOpen={isRubricModalOpen} initialRubric={editingRubric} presets={presets} accessibleAssets={assets} onClose={() => setIsRubricModalOpen(false)} onSaved={loadData} />
      <UniversityPresetModal groupId={groupId} isOpen={isPresetModalOpen} onClose={() => setIsPresetModalOpen(false)} onChanged={setPresets} />
    </div>
  );
}
