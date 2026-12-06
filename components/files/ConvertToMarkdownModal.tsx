"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  X,
  Upload,
  FileText,
  AlertCircle,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { convertDocumentToMarkdown } from "@/lib/doc-to-md";
import { LoungeFileItem } from "./types";

interface ConvertToMarkdownModalProps {
  groupId: string;
  isOpen: boolean;
  initialAsset?: LoungeFileItem | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ConvertToMarkdownModal({
  isOpen,
  initialAsset = null,
  onClose,
}: ConvertToMarkdownModalProps) {
  const [sourceName, setSourceName] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [markdown, setMarkdown] = useState<string>("");
  const [isConverting, setIsConverting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shouldReduceMotion = useReducedMotion();

  const resetState = useCallback(() => {
    setSourceName("");
    setTitle("");
    setMarkdown("");
    setIsConverting(false);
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

            {/* Dropzone */}
            {!markdown && !isConverting && (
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
                className={`p-8 border border-dashed rounded-[var(--radius-card)] text-center cursor-pointer transition-all duration-[var(--dur-fast)] ${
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
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] font-mono min-w-0">
                    <FileText className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />
                    <span className="truncate">{title || sourceName}</span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={resetState}
                  >
                    Convert Another
                  </Button>
                </div>
                <pre className="p-4 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] font-mono text-xs whitespace-pre-wrap max-h-72 overflow-y-auto">
                  {markdown}
                </pre>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-[var(--border-hairline)] flex items-center justify-end gap-3 shrink-0">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
