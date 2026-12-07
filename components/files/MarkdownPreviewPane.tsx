"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Copy, Check, Download, Eye, Code2, RotateCcw, HardDrive } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { isGoogleDriveConfigured } from "@/lib/google-drive";

interface MarkdownPreviewPaneProps {
  title: string;
  onTitleChange: (next: string) => void;
  markdown: string;
  onMarkdownChange: (next: string) => void;
  sourceName: string;
  onReset: () => void;
  showReset: boolean;
  onSaveToDrive?: () => void;
  isSavingToDrive?: boolean;
}

export function MarkdownPreviewPane({
  title,
  onTitleChange,
  markdown,
  onMarkdownChange,
  sourceName,
  onReset,
  showReset,
  onSaveToDrive,
  isSavingToDrive = false,
}: MarkdownPreviewPaneProps) {
  const [activeTab, setActiveTab] = useState<"preview" | "raw">("preview");
  const [copied, setCopied] = useState(false);
  const driveConfigured = isGoogleDriveConfigured();

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored when clipboard API unavailable
    }
  }

  function handleDownload() {
    const base = (title.trim() || sourceName.replace(/\.[^/.]+$/, "") || "notes")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .trim();
    const filename = base.toLowerCase().endsWith(".md") ? base : `${base}.md`;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      {/* Title & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="flex-1 flex flex-col gap-1">
          <label
            htmlFor="converted-doc-title"
            className="font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-[var(--text-secondary)]"
          >
            Markdown Title
          </label>
          <input
            id="converted-doc-title"
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Document title"
            className="w-full bg-[var(--bg-inset)] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] border border-[var(--border-hairline)] rounded-[var(--radius-button)] text-xs py-1.5 px-3 outline-none focus:border-[var(--border-focus)] focus:ring-1 focus:ring-[var(--border-focus)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={
              copied ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )
            }
            onClick={handleCopy}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={handleDownload}
          >
            Download .md
          </Button>
          {onSaveToDrive && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!driveConfigured}
              isLoading={isSavingToDrive}
              icon={<HardDrive className="w-3.5 h-3.5" />}
              onClick={onSaveToDrive}
              title={
                driveConfigured
                  ? "Save converted Markdown to Google Drive"
                  : "Google Drive setup required to export"
              }
            >
              {driveConfigured ? "Save to Drive" : "Drive (Setup required)"}
            </Button>
          )}
          {showReset && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={onReset}
            >
              Replace File
            </Button>
          )}
        </div>
      </div>

      {/* Preview / Raw Tabs */}
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
        <div
          role="tablist"
          aria-label="Markdown view mode"
          className="inline-flex items-center gap-1 p-0.5 bg-[var(--bg-inset)] rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            onClick={() => setActiveTab("preview")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer ${
              activeTab === "preview"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Preview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "raw"}
            onClick={() => setActiveTab("raw")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer ${
              activeTab === "raw"
                ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Raw Markdown
          </button>
        </div>

        <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] truncate max-w-[220px]">
          {sourceName}
        </span>
      </div>

      {/* Content Area */}
      {activeTab === "raw" ? (
        <textarea
          aria-label="Editable raw Markdown"
          value={markdown}
          onChange={(e) => onMarkdownChange(e.target.value)}
          rows={14}
          className="w-full p-4 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] font-mono text-xs text-[var(--text-primary)] leading-relaxed outline-none focus:border-[var(--border-focus)] resize-y"
        />
      ) : (
        <div className="p-5 rounded-[var(--radius-card)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] max-h-[360px] overflow-y-auto text-xs leading-relaxed text-[var(--text-primary)]">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => (
                <h1 className="font-serif text-xl font-normal border-b border-[var(--border-hairline)] pb-1.5 mb-3 text-[var(--text-primary)]">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="font-serif text-base font-normal mt-5 mb-2 text-[var(--text-primary)]">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="font-serif text-sm font-normal mt-3 mb-1.5 text-[var(--text-primary)]">
                  {children}
                </h3>
              ),
              p: ({ children }) => (
                <p className="mb-2.5 leading-relaxed text-[var(--text-primary)]">
                  {children}
                </p>
              ),
              ul: ({ children }) => (
                <ul className="list-disc pl-5 mb-2.5 space-y-1">{children}</ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal pl-5 mb-2.5 space-y-1">{children}</ol>
              ),
              code: ({ children, className }) => {
                const isInline = !className;
                return isInline ? (
                  <code className="px-1 py-0.5 rounded bg-[var(--bg-elevated)] font-mono text-[11px] border border-[var(--border-hairline)]">
                    {children}
                  </code>
                ) : (
                  <pre className="p-3 rounded-[var(--radius-button)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-x-auto font-mono text-xs my-2">
                    <code>{children}</code>
                  </pre>
                );
              },
              table: ({ children }) => (
                <div className="overflow-x-auto my-3 border border-[var(--border-hairline)] rounded-[var(--radius-button)]">
                  <table className="w-full text-left text-xs border-collapse">
                    {children}
                  </table>
                </div>
              ),
              th: ({ children }) => (
                <th className="p-2 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] font-mono font-medium text-[var(--text-secondary)]">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="p-2 border-b border-[var(--border-hairline)] text-[var(--text-primary)]">
                  {children}
                </td>
              ),
            }}
          >
            {markdown}
          </ReactMarkdown>
        </div>
      )}
    </div>
  );
}
