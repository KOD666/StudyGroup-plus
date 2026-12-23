"use client";

import React from "react";
import { NoteAgeChip, useReviewDates } from "@/components/study-signals/useNoteAges";
import { setInkOrigin } from "@/components/hover/ink";
import Link from "next/link";
import {
  FileText,
  FileCode,
  Presentation,
  MessageSquare,
  File,
  Eye,
  Download,
  FileCode2,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowsSkeleton } from "@/components/ui/Skeleton";
import { LoungeFileItem } from "./types";

interface FilesTableProps {
  groupId: string;
  files: LoungeFileItem[];
  isLoading: boolean;
  onConvertToMarkdown?: (file: LoungeFileItem) => void;
  onRetryIndex?: (file: LoungeFileItem) => void;
  retryingAssetId?: string | null;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "Recent";
  }
}

function getFileTypeBadge(fileType: string) {
  switch (fileType.toLowerCase()) {
    case "pdf":
      return { label: "PDF", icon: FileText, variant: "neutral" as const };
    case "md":
      return { label: "Notes", icon: FileCode, variant: "neutral" as const };
    case "pptx":
      return { label: "Deck", icon: Presentation, variant: "neutral" as const };
    case "transcript":
      return {
        label: "Session",
        icon: MessageSquare,
        variant: "ochre" as const,
      };
    default:
      return { label: "File", icon: File, variant: "neutral" as const };
  }
}

export function FilesTable({
  groupId,
  files,
  isLoading,
  onConvertToMarkdown,
  onRetryIndex,
  retryingAssetId,
}: FilesTableProps) {
  const reviewDates = useReviewDates(groupId);
  if (isLoading) {
    return <TableRowsSkeleton rows={4} columns={6} label="Loading lounge files" />;
  }

  if (files.length === 0) {
    return (
      <EmptyState
        title="No files found"
        description="Clear your search query or upload a document to share with this study group."
      />
    );
  }

  return (
    <div className="w-full overflow-x-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
      <table className="w-full text-left text-xs font-sans border-collapse">
        <thead>
          <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 text-[var(--text-secondary)] font-mono uppercase tracking-wider text-[0.6875rem]">
            <th className="py-3 px-4">Name</th>
            <th className="py-3 px-4">Type</th>
            <th className="py-3 px-4">Size</th>
            <th className="py-3 px-4">Uploader</th>
            <th className="py-3 px-4">Date</th>
            <th className="py-3 px-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-hairline)]">
          {files.map((file, idx) => {
            const badge = getFileTypeBadge(file.fileType);
            const BadgeIcon = badge.icon;
            const viewerUrl = `/lounges/${groupId}/folios/${file.id}`;
            const downloadUrl = `/api/assets/${file.id}/download`;

            return (
              <tr
                key={file.id}
                style={{ "--sg-i": idx } as React.CSSProperties}
                className="sg-rise-in sg-ink group"
                onPointerEnter={setInkOrigin}
                onPointerDown={setInkOrigin}
              >
                {/* File Title & Icon */}
                <td className="py-4 px-4 font-medium text-[var(--text-primary)]">
                  <Link
                    href={viewerUrl}
                    className="flex items-center gap-2 hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:underline"
                  >
                    <BadgeIcon className="w-4 h-4 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors flex-shrink-0" />
                    <span className="truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                      {file.title}
                    </span>
                  </Link>
                  {reviewDates && (file.fileType === "md" || file.fileType === "transcript") && (
                    <div className="mt-2 pl-6">
                      <NoteAgeChip createdAt={file.createdAt} reviewedAt={reviewDates.get(file.id)} />
                    </div>
                  )}
                  {(file.indexStatus === "pending" ||
                    file.indexStatus === "indexing") && (
                    <div className="mt-2 pl-6">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] font-mono text-[0.625rem] uppercase tracking-[0.02em] text-[var(--text-secondary)]">
                        Indexing…
                      </span>
                    </div>
                  )}
                  {file.indexStatus === "failed" && (
                    <div className="mt-2 pl-6 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hover)] font-mono text-[0.625rem] uppercase tracking-[0.02em] text-[var(--text-primary)]">
                        Index failed
                      </span>
                      {file.indexError && (
                        <span
                          className="text-[0.6875rem] font-normal text-[var(--text-secondary)] truncate max-w-xs"
                          title={file.indexError}
                        >
                          {file.indexError}
                        </span>
                      )}
                      {onRetryIndex && (
                        <button
                          type="button"
                          disabled={retryingAssetId === file.id}
                          onClick={() => onRetryIndex(file)}
                          className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] font-mono text-[0.625rem] uppercase tracking-[0.02em] text-[var(--text-primary)] disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {retryingAssetId === file.id ? "Retrying…" : "Retry"}
                        </button>
                      )}
                    </div>
                  )}
                </td>

                {/* Type Badge */}
                <td className="py-4 px-4">
                  <Badge variant={badge.variant}>
                    {badge.label}
                  </Badge>
                </td>

                {/* Size */}
                <td className="py-4 px-4 font-mono text-[var(--text-secondary)]">
                  {formatBytes(file.sizeBytes)}
                </td>

                {/* Uploader */}
                <td className="py-4 px-4">
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex items-center justify-center font-mono text-[0.625rem] text-[var(--text-secondary)]">
                      {(file.uploaderName || "U").substring(0, 2).toUpperCase()}
                    </div>
                    <span className="truncate max-w-[120px] text-[var(--text-secondary)]">
                      {file.uploaderName || "Member"}
                    </span>
                  </div>
                </td>

                {/* Upload Date */}
                <td className="py-4 px-4 font-mono text-[var(--text-secondary)]">
                  {formatDate(file.createdAt)}
                </td>

                {/* Actions */}
                <td className="py-4 px-4 text-right">
                  <div className="inline-flex items-center justify-end gap-2">
                    {onConvertToMarkdown &&
                      (file.fileType.toLowerCase() === "pdf" ||
                        file.fileType.toLowerCase() === "pptx") && (
                        <button
                          type="button"
                          onClick={() => onConvertToMarkdown(file)}
                          title="Convert to Markdown"
                          aria-label={`Convert ${file.title} to Markdown`}
                          className="p-2 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors focus-visible:ring-1 focus-visible:ring-[var(--border-focus)] cursor-pointer"
                        >
                          <FileCode2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                    <Link
                      href={viewerUrl}
                      title="Open in Document Viewer"
                      className="p-2 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors focus-visible:ring-1 focus-visible:ring-[var(--border-focus)]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </Link>

                    <a
                      href={downloadUrl}
                      download
                      title="Download File"
                      className="p-2 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors focus-visible:ring-1 focus-visible:ring-[var(--border-focus)]"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
