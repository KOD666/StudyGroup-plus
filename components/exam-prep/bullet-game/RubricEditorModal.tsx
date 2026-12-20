"use client";

import React, { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { AccessibleAssetOption, ExamRubricItem, RubricPointRecord, UniversityPresetItem } from "./types";

export interface RubricEditorModalProps {
  groupId: string; isOpen: boolean; initialRubric: ExamRubricItem | null;
  presets: UniversityPresetItem[]; accessibleAssets: AccessibleAssetOption[];
  onClose: () => void; onSaved: () => void;
}

const fieldCls = "w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-sm px-3 py-2 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)] shadow-none";
const labelCls = "font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]";

export function RubricEditorModal({
  groupId, isOpen, initialRubric, presets, accessibleAssets, onClose, onSaved,
}: RubricEditorModalProps) {
  const [rubricId, setRubricId] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<"text" | "asset">("text");
  const [assetId, setAssetId] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [modelAnswerText, setModelAnswerText] = useState("");
  const [sampleAnswer, setSampleAnswer] = useState("");
  const [presetId, setPresetId] = useState("");
  const [targetPointCount, setTargetPointCount] = useState("4");
  const [points, setPoints] = useState<RubricPointRecord[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialRubric) {
      setRubricId(initialRubric.id); setQuestionText(initialRubric.questionText);
      setSampleAnswer(initialRubric.sampleAnswer ?? ""); setPresetId(initialRubric.presetId ?? "");
      setPoints(initialRubric.points ? initialRubric.points.map((p) => ({ ...p })) : []);
    } else {
      setRubricId(null); setSourceMode("text"); setAssetId(accessibleAssets[0]?.id ?? "");
      setQuestionText(""); setModelAnswerText(""); setSampleAnswer(""); setPresetId("");
      setTargetPointCount("4"); setPoints([]);
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, initialRubric, accessibleAssets, onClose]);

  if (!isOpen) return null;
  const selectedAssetId = assetId || accessibleAssets[0]?.id || "";
  const totalMarks = points.reduce((sum, p) => sum + (Number.isInteger(p.weight) && p.weight > 0 ? p.weight : 0), 0);

  async function handleGenerateDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!questionText.trim()) return setError("Question text is required.");
    if (sourceMode === "asset" && !selectedAssetId) return setError("Select an accessible lounge note.");
    if (sourceMode === "text" && !modelAnswerText.trim()) return setError("Model answer text is required.");
    const countNum = Number(targetPointCount);
    const validCount = Number.isInteger(countNum) && countNum >= 1 && countNum <= 20 ? countNum : undefined;
    setIsBusy(true); setError(null);
    try {
      const payload = {
        questionText: questionText.trim(),
        ...(sourceMode === "asset" ? { assetId: selectedAssetId } : { modelAnswerText: modelAnswerText.trim() }),
        ...(presetId ? { presetId } : {}), ...(validCount ? { targetPointCount: validCount } : {}),
        ...(sampleAnswer.trim() ? { sampleAnswer: sampleAnswer.trim() } : {}),
      };
      const res = await fetch(`/api/groups/${groupId}/exam-prep/rubrics`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate rubric draft");
      setRubricId(data.rubric.id);
      setPoints(Array.isArray(data.rubric.points) ? data.rubric.points : []);
      setSampleAnswer(data.rubric.sampleAnswer ?? ""); setPresetId(data.rubric.presetId ?? "");
      onSaved();
    } catch (err: unknown) { setError(err instanceof Error ? err.message : "Failed to generate rubric draft"); }
    finally { setIsBusy(false); }
  }

  async function handleSaveOrPublish(targetStatus: "draft" | "published") {
    if (!rubricId) return;
    if (!questionText.trim()) return setError("Question text is required.");
    const cleanPoints = points.map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text.length > 0);
    if (cleanPoints.length === 0 || cleanPoints.some((p) => !Number.isInteger(p.weight) || p.weight < 1)) return setError("Every rubric point needs text and a positive integer weight.");
    setIsBusy(true); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/rubrics/${rubricId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionText: questionText.trim(), points: cleanPoints, sampleAnswer: sampleAnswer.trim() || null, presetId: presetId || null, status: targetStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save rubric");
      onSaved(); onClose();
    } catch (err: unknown) { setError(err instanceof Error ? err.message : "Failed to save rubric"); }
    finally { setIsBusy(false); }
  }

  const updatePoint = (idx: number, patch: Partial<RubricPointRecord>) =>
    setPoints((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="rubric-modal-title">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div>
            <h2 id="rubric-modal-title" className="font-serif text-lg font-normal">{rubricId ? "Edit Rubric & Publish" : "New Bullet Game Rubric"}</h2>
            <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5">{rubricId ? "Review marking points, weights, and sample answer before publishing." : "Generate marking points from a lounge note or pasted model answer."}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close modal"><X className="w-4 h-4" /></Button>
        </div>
        <div className="p-6 space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rubric-question" className={labelCls}>Exam Question</label>
            <textarea id="rubric-question" rows={2} value={questionText} onChange={(e) => setQuestionText(e.target.value)} maxLength={4000} placeholder="Enter the exam prompt takers will answer in bullets..." className={fieldCls} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="rubric-preset" className={labelCls}>Grading Style Preset (Optional)</label>
              <select id="rubric-preset" value={presetId} onChange={(e) => setPresetId(e.target.value)} className={fieldCls}>
                <option value="">Default strict rubric grading</option>
                {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            {!rubricId && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rubric-point-count" className={labelCls}>Target Points (1-20)</label>
                <input id="rubric-point-count" type="number" min={1} max={20} value={targetPointCount} onChange={(e) => setTargetPointCount(e.target.value)} className={fieldCls} />
              </div>
            )}
          </div>
          {!rubricId ? (
            <form onSubmit={handleGenerateDraft} className="space-y-4">
              <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="tablist" aria-label="Rubric source">
                {([["text", "Paste Model Answer"], ["asset", "Accessible Lounge Note"]] as const).map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={sourceMode === key} onClick={() => setSourceMode(key)} className={`flex-1 py-1.5 px-2 rounded-[var(--radius-button)] font-mono text-xs transition-colors duration-[var(--dur-fast)] cursor-pointer ${sourceMode === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{label}</button>
                ))}
              </div>
              {sourceMode === "asset" ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="rubric-asset" className={labelCls}>Lounge Note</label>
                  <select id="rubric-asset" value={selectedAssetId} onChange={(e) => setAssetId(e.target.value)} className={fieldCls}>
                    {accessibleAssets.length === 0 && <option value="">No accessible lounge notes available</option>}
                    {accessibleAssets.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.fileType})</option>)}
                  </select>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="rubric-model-answer" className={labelCls}>Model Answer</label>
                  <textarea id="rubric-model-answer" rows={5} value={modelAnswerText} onChange={(e) => setModelAnswerText(e.target.value)} maxLength={12000} placeholder="Paste the model answer used to extract key marking points..." className={fieldCls} />
                </div>
              )}
              {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}
              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <Button type="button" variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
                <Button type="submit" variant="primary" size="sm" isLoading={isBusy}>Generate Draft Points</Button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={labelCls}>Rubric Points ({points.length}) · {totalMarks} marks total</span>
                  <Button type="button" variant="secondary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setPoints((prev) => [...prev, { pointId: `p${prev.length + 1}_${Date.now().toString(36)}`, text: "", weight: 1 }])}>Add Point</Button>
                </div>
                <ul className="space-y-2">
                  {points.map((pt, idx) => (
                    <li key={pt.pointId} className="flex items-start gap-2">
                      <input aria-label={`Point ${idx + 1} text`} value={pt.text} onChange={(e) => updatePoint(idx, { text: e.target.value })} maxLength={500} placeholder={`Point ${idx + 1}`} className={`${fieldCls} flex-1`} />
                      <input aria-label={`Point ${idx + 1} weight`} type="number" min={1} max={50} value={pt.weight} onChange={(e) => updatePoint(idx, { weight: Number(e.target.value) || 1 })} className={`${fieldCls} w-20 font-mono text-center`} />
                      <Button type="button" variant="ghost" size="sm" disabled={points.length <= 1} onClick={() => setPoints((prev) => prev.filter((_, i) => i !== idx))} aria-label={`Remove point ${idx + 1}`}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rubric-sample-answer" className={labelCls}>Revealed Sample Answer (Shown After Grading)</label>
                <textarea id="rubric-sample-answer" rows={4} value={sampleAnswer} onChange={(e) => setSampleAnswer(e.target.value)} maxLength={12000} placeholder="Optional model answer revealed to takers only after submission..." className={fieldCls} />
              </div>
              {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <Button type="button" variant="secondary" size="sm" onClick={onClose}>Close</Button>
                <Button type="button" variant="secondary" size="sm" isLoading={isBusy} onClick={() => handleSaveOrPublish("draft")}>Save Draft</Button>
                <Button type="button" variant="primary" size="sm" isLoading={isBusy} onClick={() => handleSaveOrPublish("published")}>Publish Rubric</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
