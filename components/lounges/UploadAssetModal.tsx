"use client";

import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Upload, X, FileText, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toaster";
import { uploadLoungeAsset } from "@/lib/upload-asset";
import { GoogleDrivePickerButton } from "@/components/files/GoogleDrivePickerButton";

interface UploadAssetModalProps {
  groupId: string;
  isOpen: boolean;
  initialFile?: File | null;
  onClose: () => void;
  onAssetUploaded: () => void;
  onOpenConverter?: (file?: File) => void;
}

export function UploadAssetModal({
  groupId,
  isOpen,
  initialFile = null,
  onClose,
  onAssetUploaded,
  onOpenConverter,
}: UploadAssetModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    if (initialFile) {
      setFile(initialFile);
      setTitle(initialFile.name.replace(/\.[^/.]+$/, ""));
      setError(null);
    }
  }, [isOpen, initialFile]);

  if (!isOpen) return null;

  function applySelectedFile(selected: File | undefined) {
    if (!selected) return;
    setFile(selected);
    if (!title) {
      const cleanName = selected.name.replace(/\.[^/.]+$/, "");
      setTitle(cleanName);
    }
    setError(null);
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    applySelectedFile(e.target.files?.[0]);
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
    applySelectedFile(e.dataTransfer.files?.[0]);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("File size exceeds 5MB limit.");
      return;
    }

    setIsUploading(true);
    setUploadProgress(5);
    setError(null);

    try {
      await uploadLoungeAsset({
        groupId,
        file,
        title,
        onProgress: (pct) => setUploadProgress(pct),
      });

      setUploadProgress(100);
      setSuccess(true);
      toast.success("Uploaded", file.name);
      setTimeout(() => {
        setSuccess(false);
        setUploadProgress(0);
        setFile(null);
        setTitle("");
        onClose();
        onAssetUploaded();
      }, 950);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to upload file. Please try again.";
      setError(msg);
      toast.error("Upload failed", msg);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0.1 : 0.2 }}
          onClick={onClose}
          className="absolute inset-0 bg-[rgba(10,10,10,0.6)] backdrop-blur-xs"
        />

        {/* Modal Window */}
        <motion.div
          initial={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          animate={{ opacity: 1, scale: 1 }}
          exit={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
          }
          transition={{
            duration: shouldReduceMotion ? 0.15 : 0.45,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative bg-[var(--bg-elevated)] w-full max-w-md rounded-[var(--radius-modal)] border border-[var(--border-hairline)] overflow-hidden font-sans text-[var(--text-primary)] shadow-none z-10"
        >
          <div className="px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <div>
              <h3 className="font-serif text-xl font-normal text-[var(--text-primary)]">
                Upload Study Document
              </h3>
              <p className="text-xs text-[var(--text-secondary)] font-sans mt-0.5">
                Upload notes (.md), PDFs (.pdf), or slide decks (.pptx).
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--radius-button)] hover:bg-[var(--bg-overlay)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleUpload} className="p-6 space-y-4">
            {error && (
              <div role="alert" className="p-3 bg-[var(--bg-inset)] border border-[var(--border-focus)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Drag & Drop Box */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Choose or drop a file to upload"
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
              className={`p-6 border rounded-[var(--radius-card)] text-center cursor-pointer transition-[border-color,background-color] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] ${
                isDragging
                  ? "border-solid border-[var(--text-primary)] bg-[var(--bg-inset)]"
                  : file
                    ? "border-dashed border-[var(--border-hover)] bg-[var(--bg-elevated)]"
                    : "border-dashed border-[var(--border-hover)] hover:border-[var(--border-focus)] bg-[var(--bg-elevated)]"
              }`}
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept=".pdf,.md,.pptx"
                className="hidden"
              />
              {file ? (
                <div className="flex flex-col items-center gap-2">
                  <span
                    className={`w-10 h-10 rounded-full border border-[var(--border-hairline)] grid place-items-center transition-transform duration-300 ease-[var(--ease-spring)] ${
                      isDragging ? "-translate-y-1.5" : ""
                    }`}
                  >
                    <FileText className="w-5 h-5 text-[var(--text-primary)]" />
                  </span>
                  <span className="font-sans text-sm font-medium text-[var(--text-primary)] truncate max-w-xs">
                    {file.name}
                  </span>
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {(file.size / 1024 / 1024).toFixed(2)} MB • Click or drop to replace
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <span
                    className={`w-10 h-10 rounded-full border border-[var(--border-hairline)] grid place-items-center transition-transform duration-300 ease-[var(--ease-spring)] ${
                      isDragging ? "-translate-y-1.5" : ""
                    }`}
                  >
                    <Upload className="w-4 h-4 text-[var(--text-primary)]" />
                  </span>
                  <span className="font-sans text-sm font-medium text-[var(--text-primary)]">
                    {isDragging ? "Drop file here to upload" : "Drop notes or slides here"}
                  </span>
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    PDF, Markdown (.md), or PowerPoint (.pptx) up to 5MB
                  </span>
                </div>
              )}
            </div>

            {/* Active Upload Progress Row (scaled hairline, never width) */}
            {file && (isUploading || success) && (
              <div
                aria-live="polite"
                className="sg-rise-in grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 items-center px-4 py-3 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-hairline)]"
              >
                <span className="font-sans text-xs font-medium text-[var(--text-primary)] truncate">
                  {file.name}
                </span>
                <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] inline-flex items-center gap-1.5 tabular-nums">
                  {success ? (
                    <span className="sg-check-draw inline-flex items-center gap-1 text-[var(--text-primary)]">
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path className="sg-check-path" d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      Uploaded
                    </span>
                  ) : (
                    `${uploadProgress}%`
                  )}
                </span>
                <span className="col-span-2 h-[2px] bg-[var(--border-hairline)] rounded-full overflow-hidden">
                  <span
                    className="block h-full bg-[var(--text-primary)] origin-left transition-transform duration-200 ease-[var(--ease-out-quart)]"
                    style={{ transform: `scaleX(${uploadProgress / 100})` }}
                  />
                </span>
              </div>
            )}

            {/* Google Drive Import */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <GoogleDrivePickerButton
                label="Import from Drive"
                disabled={isUploading}
                showSetupNote
                onFileImported={(imported) => {
                  if (imported.name.toLowerCase().endsWith(".docx")) {
                    if (onOpenConverter) {
                      onOpenConverter(imported);
                    } else {
                      setError(
                        ".docx files must be converted to Markdown before saving to the lounge."
                      );
                    }
                    return;
                  }
                  applySelectedFile(imported);
                }}
                onError={setError}
              />
            </div>

            {/* Title Field */}
            <div className="flex flex-col gap-1 w-full">
              <label className="font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Document Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chapter 3 Notes & Summary"
                className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-xs py-2 px-3 outline-none focus:border-[var(--border-focus)] focus:ring-1 focus:ring-[var(--border-focus)] transition-[border-color,box-shadow] duration-[var(--dur-fast)]"
              />
            </div>

            <p className="text-[0.6875rem] leading-relaxed text-[var(--text-secondary)] font-sans">
              Uploaded notes are indexed for search; when free-tier Gemini embeddings are active, excerpts may be processed under Google&apos;s Gemini API free-tier terms.
            </p>

            <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)]">
              {onOpenConverter ? (
                <button
                  type="button"
                  onClick={() => onOpenConverter()}
                  disabled={isUploading}
                  className="text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-4 transition-colors cursor-pointer disabled:opacity-40"
                >
                  Convert .docx / .pdf / .pptx → .md
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onClose}
                  disabled={isUploading}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  status={isUploading ? "busy" : success ? "done" : "idle"}
                  doneLabel="Uploaded"
                  disabled={!file}
                >
                  Upload Document
                </Button>
              </div>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
