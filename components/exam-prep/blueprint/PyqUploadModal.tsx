"use client";

import React, { useEffect, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { AccessibleAssetOption } from "./types";

export interface PyqUploadModalProps {
  groupId: string;
  isOpen: boolean;
  blueprintId?: string | null;
  existingSubject?: string;
  existingTitle?: string;
  accessibleAssets: AccessibleAssetOption[];
  onClose: () => void;
  onSuccess: (blueprintId: string) => void;
}

type SourceMode = "file" | "photo" | "text";

function parseOptionalInt(raw: string, min: number): number | undefined | null {
  if (!raw.trim()) return undefined;
  const val = Number(raw.trim());
  return Number.isInteger(val) && val >= min ? val : null;
}

export function PyqUploadModal({
  groupId, isOpen, blueprintId = null, existingSubject = "", existingTitle = "", accessibleAssets, onClose, onSuccess,
}: PyqUploadModalProps) {
  const [mode, setMode] = useState<SourceMode>("text");
  const [subject, setSubject] = useState("");
  const [title, setTitle] = useState("");
  const [paperTitle, setPaperTitle] = useState("");
  const [year, setYear] = useState("");
  const [passMark, setPassMark] = useState("");
  const [assetId, setAssetId] = useState("");
  const [rawText, setRawText] = useState("");
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPaperTitle("");
    setYear("");
    setRawText("");
    setAssetId("");
    if (!blueprintId) { setSubject(""); setTitle(""); setPassMark(""); }
  }, [isOpen, blueprintId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const selectedAssetId = assetId || accessibleAssets[0]?.id || "";

  async function handleOcrUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsOcrRunning(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("groupId", groupId);
      formData.append("images", file);
      const res = await fetch("/api/ocr", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to read image text");
      setRawText(typeof data.combinedText === "string" ? data.combinedText : "");
      if (!paperTitle) setPaperTitle(file.name.replace(/\.[^/.]+$/, ""));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to extract text from image");
    } finally {
      setIsOcrRunning(false);
      e.target.value = "";
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!blueprintId && !subject.trim()) return setError("Subject is required.");
    if (mode === "file" && !selectedAssetId) return setError("Select an accessible lounge file.");
    if (mode !== "file" && !rawText.trim()) return setError("Paper text is required.");

    const parsedYear = parseOptionalInt(year, 1900);
    if (parsedYear === null) return setError("Year must be a valid integer.");
    const parsedPass = parseOptionalInt(passMark, 0);
    if (parsedPass === null) return setError("Pass mark must be a non-negative integer.");

    const meta = { paperTitle: paperTitle.trim() || undefined, year: parsedYear };
    const paper = mode === "file" ? { assetId: selectedAssetId, ...meta } : { rawText: rawText.trim(), ...meta };
    const payload = blueprintId
      ? { blueprintId, ...(parsedPass !== undefined ? { passMark: parsedPass } : {}), papers: [paper] }
      : { subject: subject.trim(), title: title.trim() || undefined, ...(parsedPass !== undefined ? { passMark: parsedPass } : {}), papers: [paper] };

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/exam-prep/blueprint`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save blueprint");
      onSuccess(data.blueprint.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save blueprint");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="pyq-modal-title">
      <div onClick={onClose} className="absolute inset-0 bg-[rgba(10,10,10,0.6)]" />
      <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[var(--radius-modal)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-none">
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div>
            <h2 id="pyq-modal-title" className="font-serif text-lg font-normal">{blueprintId ? "Add Past Paper" : "Create Pass Blueprint"}</h2>
            {blueprintId && existingTitle && <p className="font-mono text-xs text-[var(--text-secondary)] mt-0.5">{existingSubject} · {existingTitle}</p>}
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close modal"><X className="w-4 h-4" /></Button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {!blueprintId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject name" required />
              <Input label="Blueprint Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional title" />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Paper Title" value={paperTitle} onChange={(e) => setPaperTitle(e.target.value)} placeholder="Optional paper title" />
            <Input label="Year" type="number" min={1900} max={2100} value={year} onChange={(e) => setYear(e.target.value)} placeholder="Paper year" />
            <Input label="Pass Mark" type="number" min={0} value={passMark} onChange={(e) => setPassMark(e.target.value)} placeholder="Optional" />
          </div>

          <div className="flex gap-1 p-1 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)]" role="tablist" aria-label="Paper source">
            {([["text", "Paste Text"], ["file", "Lounge File"], ["photo", "Photo / OCR"]] as const).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => setMode(key)} className={`flex-1 py-1.5 px-2 rounded-[var(--radius-button)] font-mono text-xs transition-colors duration-[var(--dur-fast)] cursor-pointer ${mode === key ? "bg-[var(--invert-bg)] text-[var(--invert-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                {label}
              </button>
            ))}
          </div>

          {mode === "file" ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="pyq-asset-select" className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Lounge File</label>
              <select id="pyq-asset-select" value={selectedAssetId} onChange={(e) => setAssetId(e.target.value)} className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-sm px-3 py-2 outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)]">
                {accessibleAssets.length === 0 && <option value="">No accessible files available</option>}
                {accessibleAssets.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.fileType})</option>)}
              </select>
            </div>
          ) : (
            <>
              {mode === "photo" && (
                <label htmlFor="pyq-photo-input" className="flex items-center justify-center gap-2 border border-dashed border-[var(--border-hover)] rounded-[var(--radius-button)] bg-[var(--bg-inset)] px-4 py-3 text-xs font-sans text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{isOcrRunning ? "Reading text from image..." : "Select .png, .jpg, .jpeg, or .webp"}</span>
                  <input id="pyq-photo-input" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={handleOcrUpload} disabled={isOcrRunning} className="sr-only" />
                </label>
              )}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="pyq-raw-text" className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">Paper Questions Text</label>
                <textarea id="pyq-raw-text" rows={6} value={rawText} onChange={(e) => setRawText(e.target.value)} placeholder="Paste past paper questions and marks..." className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-sm p-3 font-sans outline-none focus:border-[var(--border-hover)] focus:ring-2 focus:ring-[var(--border-focus)]" />
              </div>
            </>
          )}

          {error && <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-inset)] rounded-[var(--radius-button)] px-3 py-2">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSubmitting} disabled={isOcrRunning}>{blueprintId ? "Add Paper" : "Create Blueprint"}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
