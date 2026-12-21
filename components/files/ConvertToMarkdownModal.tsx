"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  X,
  Upload,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  convertDocumentToMarkdown,
  sanitizeMarkdownOutput,
} from "@/lib/doc-to-md";
import { uploadLoungeAsset } from "@/lib/upload-asset";
import {
  GoogleDriveError,
  exportFileToGoogleDrive,
} from "@/lib/google-drive";
import { MarkdownPreviewPane } from "./MarkdownPreviewPane";
import { GoogleDrivePickerButton } from "./GoogleDrivePickerButton";
import { LoungeFileItem } from "./types";

interface ConvertToMarkdownModalProps {
  groupId: string;
  isOpen: boolean;
  initialAsset?: LoungeFileItem | null;
  initialFile?: File | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ConvertToMarkdownModal({
  groupId,
  isOpen,
  initialAsset = null,
  initialFile = null,
  onClose,
  onSaved,
}: ConvertToMarkdownModalProps) {
  const [sourceName, setSourceName] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [markdown, setMarkdown] = useState<string>("");
  const [isConverting, setIsConverting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [driveSavedLink, setDriveSavedLink] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const resetState = useCallback(() => {
    setSourceName("");
    setTitle("");
    setMarkdown("");
    setIsConverting(false);
    setIsSaving(false);
    setIsSavingToDrive(false);
    setSavedSuccess(false);
    setDriveSavedLink(null);
    setIsDragging(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      resetState();
    }
  }, [isOpen, resetState]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const runConversion = useCallback(async (file: File) => {
    setIsConverting(true);
    setError(null);
    setSavedSuccess(false);
    setSourceName(file.name);
    setMarkdown("");

    try {
      const result = await convertDocumentToMarkdown(file);
      setMarkdown(result.markdown);
      setTitle(result.suggestedTitle);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not convert this file to Markdown."
      );
    } finally {
      setIsConverting(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    if (initialFile) {
      void runConversion(initialFile);
      return;
    }

    if (!initialAsset) return;

    let cancelled = false;
    async function convertExistingAsset(asset: LoungeFileItem) {
      const ext = asset.fileType.toLowerCase();
      const suffix = `.${ext}`;
      const filename = asset.title.toLowerCase().endsWith(suffix)
        ? asset.title
        : `${asset.title}${suffix}`;

      setIsConverting(true);
      setError(null);
      setSavedSuccess(false);
      setSourceName(filename);
      setMarkdown("");

      try {
        const res = await fetch(`/api/assets/${asset.id}/raw`, {
          credentials: "include",
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(
            errBody.error ||
              `Failed to load "${asset.title}" from lounge storage.`
          );
        }
        const blob = await res.blob();
        if (cancelled) return;
        const file = new File([blob], filename, {
          type: blob.type || asset.mimeType || "application/octet-stream",
        });
        const result = await convertDocumentToMarkdown(file);
        if (cancelled) return;
        setMarkdown(result.markdown);
        setTitle(result.suggestedTitle);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not convert this lounge file to Markdown."
          );
        }
      } finally {
        if (!cancelled) setIsConverting(false);
      }
    }

    void convertExistingAsset(initialAsset);
    return () => {
      cancelled = true;
    };
  }, [isOpen, initialAsset, initialFile, runConversion]);

  async function handleSaveToLounge() {
    const sanitized = sanitizeMarkdownOutput(markdown);
    if (!sanitized) {
      setError("Cannot save empty Markdown to the lounge.");
      return;
    }

    const baseTitle =
      title.trim() || sourceName.replace(/\.[^/.]+$/, "") || "Converted Notes";
    const safeFilename = `${baseTitle.replace(/[\\/:*?"<>|]+/g, "-").trim() || "notes"}.md`;
    const mdFile = new File([sanitized], safeFilename, {
      type: "text/markdown; charset=utf-8",
    });

    setIsSaving(true);
    setError(null);

    try {
      await uploadLoungeAsset({
        groupId,
        file: mdFile,
        title: baseTitle,
      });
      setSavedSuccess(true);
      setTimeout(() => {
        onSaved();
      }, 650);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save Markdown to lounge."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveToDrive() {
    const sanitized = sanitizeMarkdownOutput(markdown);
    if (!sanitized) {
      setError("Cannot export empty Markdown to Google Drive.");
      return;
    }

    const baseTitle =
      title.trim() || sourceName.replace(/\.[^/.]+$/, "") || "Converted Notes";
    const safeFilename = `${baseTitle.replace(/[\\/:*?"<>|]+/g, "-").trim() || "notes"}.md`;
    const mdFile = new File([sanitized], safeFilename, {
      type: "text/markdown; charset=utf-8",
    });

    setIsSavingToDrive(true);
    setError(null);
    setDriveSavedLink(null);

    try {
      const uploaded = await exportFileToGoogleDrive(mdFile);
      setDriveSavedLink(uploaded.webViewLink || "saved");
    } catch (err: unknown) {
      if (err instanceof GoogleDriveError && err.code === "CANCELLED") {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save Markdown to Google Drive."
      );
    } finally {
      setIsSavingToDrive(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (selected) {
      void runConversion(selected);
    }
    e.target.value = "";
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void runConversion(dropped);
    }
  }

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="convert-md-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0.1 : 0.2 }}
          onClick={onClose}
          className="absolute inset-0 bg-[rgba(10,10,10,0.6)] backdrop-blur-xs"
        />

        <motion.div
          initial={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          animate={{ opacity: 1, scale: 1 }}
          exit={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          transition={{
            duration: shouldReduceMotion ? 0.15 : 0.35,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative bg-[var(--bg-elevated)] w-full max-w-3xl max-h-[90vh] flex flex-col rounded-[var(--radius-modal)] border border-[var(--border-hairline)] overflow-hidden font-sans text-[var(--text-primary)] z-10"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <div>
              <h3
                id="convert-md-modal-title"
                className="font-serif text-xl font-normal text-[var(--text-primary)]"
              >
                Convert Document to Markdown
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {initialAsset
                  ? `Converting lounge file: ${initialAsset.title}`
                  : "Convert local .pdf, .pptx, or .docx files (up to 5MB) into clean study notes."}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close converter modal"
              onClick={onClose}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--radius-button)] hover:bg-[var(--bg-overlay)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            {error && (
              <div
                role="alert"
                className="p-3 bg-[var(--bg-inset)] border border-[var(--border-focus)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {savedSuccess && (
              <div
                role="status"
                className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hover)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />
                <span>Markdown saved to lounge files.</span>
              </div>
            )}

            {driveSavedLink && (
              <div
                role="status"
                className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hover)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />
                  Saved to Google Drive.
                </span>
                {driveSavedLink !== "saved" && (
                  <a
                    href={driveSavedLink}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono underline"
                  >
                    Open in Drive
                  </a>
                )}
              </div>
            )}

            {/* Dropzone */}
            {!markdown && !isConverting && (
              <div className="space-y-3">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Drop a PDF, PPTX, or DOCX file or click to select"
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`p-8 border border-dashed rounded-[var(--radius-card)] text-center cursor-pointer transition-[border-color,background-color] duration-[var(--dur-fast)] ${
                    isDragging
                      ? "border-[var(--border-focus)] bg-[var(--bg-overlay)]"
                      : "border-[var(--border-hairline)] hover:border-[var(--border-hover)] bg-[var(--bg-inset)]"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.pptx,.docx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-col items-center gap-2.5">
                    <Upload className="w-7 h-7 text-[var(--text-secondary)]" />
                    <span className="text-sm text-[var(--text-primary)]">
                      {isDragging
                        ? "Drop document to convert"
                        : "Drag and drop a file here, or click to browse"}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                      Supports .pdf, .pptx, and .docx up to 5MB
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <GoogleDrivePickerButton
                    label="Import from Google Drive"
                    showSetupNote
                    onFileImported={(driveFile) => void runConversion(driveFile)}
                    onError={setError}
                  />
                </div>
              </div>
            )}

            {isConverting && (
              <div className="py-12 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[var(--radius-card)] bg-[var(--bg-inset)]">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)]" />
                <p className="font-mono text-xs">
                  Extracting text from {sourceName || "document"}...
                </p>
              </div>
            )}

            {markdown && !isConverting && (
              <MarkdownPreviewPane
                title={title}
                onTitleChange={setTitle}
                markdown={markdown}
                onMarkdownChange={setMarkdown}
                sourceName={sourceName}
                onReset={resetState}
                showReset={!initialAsset}
                onSaveToDrive={handleSaveToDrive}
                isSavingToDrive={isSavingToDrive}
              />
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-[var(--border-hairline)] flex items-center justify-end gap-3 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
            >
              Close
            </Button>
            {markdown && !isConverting && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={<Save className="w-3.5 h-3.5" />}
                isLoading={isSaving}
                onClick={handleSaveToLounge}
              >
                Save to Lounge
              </Button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
