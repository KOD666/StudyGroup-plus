"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Search,
  Upload,
  FileCode2,
  HardDrive,
  Eye,
  Download,
  Trash2,
  X,
  FileText,
  Presentation,
  FileCode,
  MessageSquare,
  File as FileIcon,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowsSkeleton } from "@/components/ui/Skeleton";
import { UploadAssetModal } from "@/components/lounges/UploadAssetModal";
import { ConvertToMarkdownModal } from "@/components/files/ConvertToMarkdownModal";
import { GoogleDrivePickerButton } from "@/components/files/GoogleDrivePickerButton";
import { LoungeFileItem, FileTypeFilter } from "@/components/files/types";
import {
  GoogleDriveError,
  exportFileToGoogleDrive,
  isGoogleDriveConfigured,
} from "@/lib/google-drive";

export interface SharedFilesGroupOption {
  id: string;
  name: string;
  code: string;
  role: "creator" | "member";
}

interface ManagedAssetItem extends LoungeFileItem {
  groupId: string;
  groupName: string;
  canDelete: boolean;
}

interface SharedFilesDrivePanelProps {
  groups: SharedFilesGroupOption[];
  currentUserId?: string;
  onAssetsChanged?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function getFileIcon(fileType: string) {
  switch (fileType.toLowerCase()) {
    case "pdf":
      return { label: "PDF", icon: FileText };
    case "md":
      return { label: "Notes", icon: FileCode };
    case "pptx":
      return { label: "Deck", icon: Presentation };
    case "transcript":
      return { label: "Session", icon: MessageSquare };
    default:
      return { label: "File", icon: FileIcon };
  }
}

export function SharedFilesDrivePanel({
  groups,
  currentUserId,
  onAssetsChanged,
}: SharedFilesDrivePanelProps) {
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>("all");
  const [targetGroupId, setTargetGroupId] = useState<string>(
    groups[0]?.id ?? ""
  );
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<FileTypeFilter>("all");
  const [items, setItems] = useState<ManagedAssetItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    href?: string;
  } | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exportingDriveId, setExportingDriveId] = useState<string | null>(null);

  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadInitialFile, setUploadInitialFile] = useState<File | null>(null);
  const [isConverterOpen, setIsConverterOpen] = useState(false);
  const [convertTargetAsset, setConvertTargetAsset] =
    useState<LoungeFileItem | null>(null);
  const [droppedConvertFile, setDroppedConvertFile] = useState<File | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);

  const driveConfigured = isGoogleDriveConfigured();

  useEffect(() => {
    if (!targetGroupId && groups[0]?.id) {
      setTargetGroupId(groups[0].id);
    }
  }, [groups, targetGroupId]);

  const loadAssets = useCallback(async () => {
    if (groups.length === 0) {
      setItems([]);
      return;
    }

    const targetGroups =
      selectedGroupFilter === "all"
        ? groups
        : groups.filter((g) => g.id === selectedGroupFilter);

    setIsLoading(true);
    setError(null);

    try {
      let failedCount = 0;
      const responses = await Promise.all(
        targetGroups.map(async (group) => {
          const res = await fetch(`/api/assets?groupId=${group.id}`);
          if (!res.ok) {
            failedCount += 1;
            return [];
          }
          const data = await res.json();
          const rawAssets = (data.assets || []) as Array<{
            id: string;
            title: string;
            fileType: string;
            sizeBytes: number;
            mimeType: string | null;
            createdAt: string;
            uploaderId: string;
          }>;
          return rawAssets.map((a) => ({
            id: a.id,
            title: a.title,
            fileType: a.fileType,
            sizeBytes: a.sizeBytes,
            mimeType: a.mimeType,
            createdAt: a.createdAt,
            uploaderId: a.uploaderId,
            uploaderName: null,
            uploaderAvatar: null,
            groupId: group.id,
            groupName: group.name,
            canDelete:
              group.role === "creator" ||
              (Boolean(currentUserId) && a.uploaderId === currentUserId),
          }));
        })
      );

      if (failedCount > 0) {
        setError(
          failedCount === targetGroups.length
            ? "Could not load shared files. Please retry."
            : `Could not load files for ${failedCount} ${
                failedCount === 1 ? "lounge" : "lounges"
              }.`
        );
      }

      const merged = responses
        .flat()
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      setItems(merged);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to load shared files."
      );
    } finally {
      setIsLoading(false);
    }
  }, [groups, selectedGroupFilter, currentUserId]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const ft = item.fileType.toLowerCase();
      if (typeFilter === "other") {
        if (["pdf", "md", "pptx", "transcript"].includes(ft)) return false;
      } else if (typeFilter !== "all" && ft !== typeFilter) {
        return false;
      }

      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.groupName.toLowerCase().includes(q)
      );
    });
  }, [items, search, typeFilter]);

  async function handleDeleteAsset(item: ManagedAssetItem) {
    setDeletingId(item.id);
    setError(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/assets/${item.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not delete file.");
      }
      setConfirmDeleteId(null);
      setStatusMessage({ text: `Deleted "${item.title}".` });
      await loadAssets();
      onAssetsChanged?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete file.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSaveAssetToDrive(item: ManagedAssetItem) {
    if (!driveConfigured) return;
    setExportingDriveId(item.id);
    setError(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/assets/${item.id}/raw`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(`Could not fetch "${item.title}" for Drive export.`);
      }
      const blob = await res.blob();
      const ext = `.${item.fileType.toLowerCase()}`;
      const filename = item.title.toLowerCase().endsWith(ext)
        ? item.title
        : `${item.title}${ext}`;
      const file = new File([blob], filename, {
        type: blob.type || item.mimeType || "application/octet-stream",
      });
      const uploaded = await exportFileToGoogleDrive(file);
      setStatusMessage({
        text: `Saved "${filename}" to Google Drive.`,
        href: uploaded.webViewLink,
      });
    } catch (err: unknown) {
      if (err instanceof GoogleDriveError && err.code === "CANCELLED") {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save file to Google Drive."
      );
    } finally {
      setExportingDriveId(null);
    }
  }

  const activeUploadGroupId =
    targetGroupId ||
    (selectedGroupFilter !== "all" ? selectedGroupFilter : groups[0]?.id || "");

  const filterTabs: { key: FileTypeFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "pdf", label: "PDFs" },
    { key: "md", label: "Notes" },
    { key: "pptx", label: "Decks" },
    { key: "transcript", label: "Sessions" },
  ];

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files?.length || !activeUploadGroupId) return;
        e.preventDefault();
        setIsDragging(false);
        const dropped = e.dataTransfer.files[0];
        if (dropped) {
          setConvertTargetAsset(null);
          setDroppedConvertFile(dropped);
          setIsConverterOpen(true);
        }
      }}
    >
      {isDragging && (
        <div className="p-4 border border-dashed border-[var(--border-focus)] bg-[var(--bg-elevated)] rounded-[var(--radius-card)] text-center text-xs font-mono text-[var(--text-primary)]">
          Drop a .pdf, .pptx, or .docx file to convert to Markdown and share
        </div>
      )}

      {/* Header & Target Lounge Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[var(--border-hairline)]">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <FolderOpen className="w-4 h-4 text-[var(--text-secondary)]" />
            <span className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--text-secondary)]">
              Workspace Repository &amp; Google Drive
            </span>
          </div>
          <h1 className="font-serif text-3xl font-normal text-[var(--text-primary)]">
            Shared Files &amp; Drive
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Manage documents shared across your lounges, convert files to Markdown, and import or export with Google Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {groups.length > 0 && (
            <select
              aria-label="Target lounge for uploads"
              value={activeUploadGroupId}
              onChange={(e) => setTargetGroupId(e.target.value)}
              className="px-3 py-1.5 rounded-[var(--radius-button)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none cursor-pointer"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  Target: {g.name}
                </option>
              ))}
            </select>
          )}

          <GoogleDrivePickerButton
            label="Import from Drive"
            disabled={!activeUploadGroupId}
            onFileImported={(driveFile) => {
              setError(null);
              if (driveFile.name.toLowerCase().endsWith(".docx")) {
                setConvertTargetAsset(null);
                setDroppedConvertFile(driveFile);
                setIsConverterOpen(true);
              } else {
                setUploadInitialFile(driveFile);
                setIsUploadOpen(true);
              }
            }}
            onError={setError}
          />

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!activeUploadGroupId}
            icon={<FileCode2 className="w-3.5 h-3.5" />}
            onClick={() => {
              setConvertTargetAsset(null);
              setDroppedConvertFile(null);
              setIsConverterOpen(true);
            }}
          >
            Convert to .md
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!activeUploadGroupId}
            icon={<Upload className="w-3.5 h-3.5" />}
            onClick={() => {
              setUploadInitialFile(null);
              setIsUploadOpen(true);
            }}
          >
            Upload File
          </Button>
        </div>
      </div>

      {/* Google Drive Integration Status Banner */}
      <div className="p-4 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-[var(--text-primary)] shrink-0">
            <HardDrive className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Google Drive Sync
              </span>
              <Badge variant={driveConfigured ? "neutral" : "subtle"}>
                {driveConfigured ? "Connected" : "Setup Required"}
              </Badge>
            </div>
            <p className="font-mono text-[0.6875rem] text-[var(--text-secondary)] mt-0.5">
              {driveConfigured
                ? "Import .pdf, .pptx, .docx, Google Docs/Slides (≤5MB) or save any shared file and converted .md back to Drive."
                : "Set NEXT_PUBLIC_GOOGLE_CLIENT_ID and NEXT_PUBLIC_GOOGLE_API_KEY in .env.local to enable Google Drive import/export."}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-focus)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void loadAssets()}
              className="font-mono text-[0.6875rem] underline cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setError(null)}
              className="font-mono text-[0.6875rem] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hover)] rounded-[var(--radius-card)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMessage.text}
          </span>
          {statusMessage.href && (
            <a
              href={statusMessage.href}
              target="_blank"
              rel="noreferrer"
              className="font-mono underline"
            >
              Open in Drive
            </a>
          )}
        </div>
      )}

      {/* Search, Group Filter, and Type Pills */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 p-3 bg-[var(--bg-elevated)] rounded-[var(--radius-card)] border border-[var(--border-hairline)]">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search shared files or lounges..."
              className="w-full pl-9 pr-8 py-1.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder-[var(--text-disabled)] focus:border-[var(--border-focus)] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by study lounge"
            value={selectedGroupFilter}
            onChange={(e) => setSelectedGroupFilter(e.target.value)}
            className="px-3 py-1.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none cursor-pointer"
          >
            <option value="all">All Lounges ({groups.length})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-0.5 bg-[var(--bg-inset)] rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono">
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTypeFilter(tab.key)}
              className={`px-2.5 py-1 rounded-[calc(var(--radius-button)-2px)] transition-colors cursor-pointer ${
                typeFilter === tab.key
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared Files Table */}
      {groups.length === 0 ? (
        <div className="p-12 text-center bg-[var(--bg-elevated)] rounded-[var(--radius-card)] border border-dashed border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
          Create or join a study lounge first to share, convert, and sync files.
        </div>
      ) : isLoading ? (
        <TableRowsSkeleton rows={4} columns={6} label="Loading shared files across lounges" />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No shared files found"
          description="Upload a file, drag and drop a document here, or import from Google Drive."
        />
      ) : (
        <div className="w-full overflow-x-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
          <table className="w-full text-left text-xs font-sans border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]/60 text-[var(--text-secondary)] font-mono uppercase tracking-wider text-[0.6875rem]">
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Lounge</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Added</th>
                <th className="py-3 px-4 text-right">Manage &amp; Drive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredItems.map((item, idx) => {
                const meta = getFileIcon(item.fileType);
                const Icon = meta.icon;
                const canConvert =
                  item.fileType.toLowerCase() === "pdf" ||
                  item.fileType.toLowerCase() === "pptx";

                return (
                  <tr
                    key={item.id}
                    style={{ "--sg-i": idx } as React.CSSProperties}
                    className="sg-rise-in hover:bg-[var(--bg-inset)]/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">
                      <Link
                        href={`/lounges/${item.groupId}/folios/${item.id}`}
                        className="flex items-center gap-2.5 hover:underline underline-offset-4"
                      >
                        <Icon className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                        <span className="truncate max-w-[220px] sm:max-w-xs">
                          {item.title}
                        </span>
                      </Link>
                    </td>

                    <td className="py-3.5 px-4">
                      <Link
                        href={`/lounges/${item.groupId}/files`}
                        className="font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                      >
                        {item.groupName}
                      </Link>
                    </td>

                    <td className="py-3.5 px-4">
                      <Badge variant="neutral">{meta.label}</Badge>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[var(--text-secondary)]">
                      {formatBytes(item.sizeBytes)}
                    </td>

                    <td className="py-3.5 px-4 font-mono text-[var(--text-secondary)]">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {canConvert && (
                          <button
                            type="button"
                            onClick={() => {
                              setDroppedConvertFile(null);
                              setConvertTargetAsset(item);
                              setIsConverterOpen(true);
                            }}
                            title="Convert to Markdown"
                            aria-label={`Convert ${item.title} to Markdown`}
                            className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors cursor-pointer"
                          >
                            <FileCode2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!driveConfigured || exportingDriveId === item.id}
                          onClick={() => void handleSaveAssetToDrive(item)}
                          title={
                            driveConfigured
                              ? "Save to Google Drive"
                              : "Configure Google Drive env vars to save to Drive"
                          }
                          aria-label={`Save ${item.title} to Google Drive`}
                          className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          {exportingDriveId === item.id ? (
                            <span
                              className="inline-flex items-center gap-0.5 py-1"
                              aria-label="Saving to Google Drive"
                            >
                              <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-1" />
                              <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-2" />
                              <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-3" />
                            </span>
                          ) : (
                            <HardDrive className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <Link
                          href={`/lounges/${item.groupId}/folios/${item.id}`}
                          title="Open in Document Viewer"
                          className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>

                        <a
                          href={`/api/assets/${item.id}/download`}
                          download
                          title="Download File"
                          className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>

                        {item.canDelete &&
                          (confirmDeleteId === item.id ? (
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => void handleDeleteAsset(item)}
                              className="px-2 py-1 rounded-[var(--radius-button)] bg-[var(--invert-bg)] text-[var(--invert-text)] font-mono text-[0.6875rem] cursor-pointer"
                            >
                              {deletingId === item.id ? (
                                <span
                                  className="inline-flex items-center gap-0.5 py-0.5 px-1"
                                  aria-label="Deleting file"
                                >
                                  <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-1" />
                                  <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-2" />
                                  <span className="w-1 h-1 rounded-full bg-current animate-busy-dot-3" />
                                </span>
                              ) : (
                                "Confirm"
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              title="Delete shared file"
                              aria-label={`Delete ${item.title}`}
                              className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {isUploadOpen && activeUploadGroupId && (
        <UploadAssetModal
          groupId={activeUploadGroupId}
          isOpen={isUploadOpen}
          initialFile={uploadInitialFile}
          onClose={() => {
            setIsUploadOpen(false);
            setUploadInitialFile(null);
          }}
          onAssetUploaded={() => {
            setIsUploadOpen(false);
            setUploadInitialFile(null);
            void loadAssets();
            onAssetsChanged?.();
          }}
          onOpenConverter={(fileToConvert) => {
            setIsUploadOpen(false);
            setUploadInitialFile(null);
            setConvertTargetAsset(null);
            setDroppedConvertFile(fileToConvert ?? null);
            setIsConverterOpen(true);
          }}
        />
      )}

      {isConverterOpen && activeUploadGroupId && (
        <ConvertToMarkdownModal
          groupId={
            (convertTargetAsset as ManagedAssetItem | null)?.groupId ||
            activeUploadGroupId
          }
          isOpen={isConverterOpen}
          initialAsset={convertTargetAsset}
          initialFile={droppedConvertFile}
          onClose={() => {
            setIsConverterOpen(false);
            setConvertTargetAsset(null);
            setDroppedConvertFile(null);
          }}
          onSaved={() => {
            setIsConverterOpen(false);
            setConvertTargetAsset(null);
            setDroppedConvertFile(null);
            void loadAssets();
            onAssetsChanged?.();
          }}
        />
      )}
    </div>
  );
}
