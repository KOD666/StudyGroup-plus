"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { UniversityPresetItem } from "./types";

export interface UniversityPresetModalProps {
  groupId: string;
  isOpen: boolean;
  onClose: () => void;
  onChanged: (presets: UniversityPresetItem[]) => void;
}

export function UniversityPresetModal({ groupId, isOpen, onClose, onChanged }: UniversityPresetModalProps) {
  const [presets, setPresets] = useState<UniversityPresetItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const loadPresets = useCallback(async () => {
    setIsLoading(true); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/presets`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load presets");
      const list: UniversityPresetItem[] = Array.isArray(data.presets) ? data.presets : [];
      setPresets(list);
      onChangedRef.current(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load presets");
    } finally { setIsLoading(false); }
  }, [groupId]);

  useEffect(() => {
    if (!isOpen) return;
    setEditingId(null); setName(""); setInstructions("");
    loadPresets();
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, loadPresets, onClose]);

  if (!isOpen) return null;
  const resetForm = () => { setEditingId(null); setName(""); setInstructions(""); setError(null); };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !instructions.trim()) return setError("Name and grading instructions are required.");
    setIsSaving(true); setError(null);
    try {
      const body = editingId ? { presetId: editingId, name: name.trim(), instructions: instructions.trim() } : { name: name.trim(), instructions: instructions.trim() };
      const res = await fetch(`/api/groups/${groupId}/exam-prep/presets`, {
        method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save preset");
      resetForm();
      await loadPresets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save preset");
    } finally { setIsSaving(false); }
  }

  async function handleDelete(presetId: string) {
    setDeletingId(presetId); setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/presets?presetId=${encodeURIComponent(presetId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete preset");
      if (editingId === presetId) resetForm();
      await loadPresets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete preset");
    } finally { setDeletingId(null); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="preset-modal-title">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div>
            <h2 id="preset-modal-title" className="font-serif text-lg font-normal">University Grading Presets</h2>
            <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5">Define marking rules applied to rubrics in this lounge.</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close modal"><X className="w-4 h-4" /></Button>
        </div>
        <div className="p-6 space-y-5">
          <form onSubmit={handleSave} className="space-y-3 pb-5 border-b border-[var(--border-hairline)]">
            <Input label={editingId ? "Edit Preset Name" : "New Preset Name"} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Strict Definition + Formula" maxLength={120} required />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="preset-instructions" className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Grading Instructions</label>
              <textarea id="preset-instructions" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={8000} placeholder="Specify required terminology, strictness, or partial credit rules..." className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-sm p-3 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)] shadow-none" required />
            </div>
            {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              {editingId && <Button type="button" variant="secondary" size="sm" onClick={resetForm}>Cancel Edit</Button>}
              <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>{editingId ? "Update Preset" : "Create Preset"}</Button>
            </div>
          </form>
          <div className="space-y-2">
            <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Saved Presets ({presets.length})</p>
            {isLoading ? (
              <div className="h-16 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] animate-pulse" />
            ) : presets.length === 0 ? (
              <p className="font-sans text-xs text-[var(--text-secondary)] py-4 text-center border border-[var(--border-hairline)] rounded-[var(--radius-button)] bg-[var(--bg-inset)]">No grading presets yet.</p>
            ) : (
              <ul className="space-y-2">
                {presets.map((preset) => (
                  <li key={preset.id} className="p-3 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-sans text-sm font-medium text-[var(--text-primary)] truncate">{preset.name}</p>
                      <p className="font-sans text-xs text-[var(--text-secondary)] whitespace-pre-wrap break-words">{preset.instructions}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingId(preset.id); setName(preset.name); setInstructions(preset.instructions); setError(null); }} aria-label={`Edit ${preset.name}`}><Pencil className="w-3.5 h-3.5" /></Button>
                      <Button type="button" variant="ghost" size="sm" isLoading={deletingId === preset.id} onClick={() => handleDelete(preset.id)} aria-label={`Delete ${preset.name}`}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
