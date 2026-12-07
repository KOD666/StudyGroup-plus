"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Excalidraw,
  exportToBlob,
  exportToSvg,
} from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import {
  Download,
  FileImage,
  FileCode2,
  Upload,
  Trash2,
  AlertCircle,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { Button } from "@/components/ui/Button";
import {
  clearWhiteboardDraft,
  loadWhiteboardDraft,
  mapResolvedThemeToExcalidraw,
  parseWhiteboardScene,
  saveWhiteboardDraft,
  serializeWhiteboardScene,
} from "@/lib/whiteboard";

export interface ExcalidrawBoardProps {
  groupId: string;
  boardName?: string;
  onSaveStatusChange?: (status: "saved" | "saving" | "idle") => void;
  renderExtraActions?: (actions: {
    exportPngBlob: () => Promise<{ blob: Blob; filename: string } | null>;
    exportSceneJson: () => { json: string; filename: string } | null;
  }) => React.ReactNode;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function ExcalidrawBoard({
  groupId,
  boardName = "lounge-whiteboard",
  onSaveStatusChange,
  renderExtraActions,
}: ExcalidrawBoardProps) {
  const { resolvedTheme } = useTheme();
  const excalidrawTheme = mapResolvedThemeToExcalidraw(resolvedTheme);

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [error, setError] = useState<string | null>(null);
  const [initialData] = useState(() => {
    const draft = loadWhiteboardDraft(groupId);
    if (!draft) return undefined;
    return {
      elements: draft.elements as never[],
      appState: {
        ...(draft.appState ?? {}),
        theme: excalidrawTheme,
      } as never,
      files: (draft.files ?? {}) as never,
    };
  });

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const safeSlug =
    boardName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "whiteboard";

  const handleChange = useCallback(
    (elements: readonly unknown[], appState: unknown, files: unknown) => {
      onSaveStatusChange?.("saving");
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        const ok = saveWhiteboardDraft(groupId, {
          elements,
          appState: appState as Record<string, unknown>,
          files: files as Record<string, unknown>,
        });
        onSaveStatusChange?.(ok ? "saved" : "idle");
      }, 300);
    },
    [groupId, onSaveStatusChange]
  );

  const getSceneJson = useCallback(() => {
    const api = apiRef.current;
    if (!api) return null;
    const json = serializeWhiteboardScene({
      elements: api.getSceneElements(),
      appState: api.getAppState() as unknown as Record<string, unknown>,
      files: api.getFiles() as unknown as Record<string, unknown>,
    });
    return { json, filename: `${safeSlug}.excalidraw` };
  }, [safeSlug]);

  const getPngBlob = useCallback(async () => {
    const api = apiRef.current;
    if (!api) return null;
    const elements = api.getSceneElements();
    if (elements.length === 0) {
      setError("Draw something on the whiteboard before exporting.");
      return null;
    }
    const blob = await exportToBlob({
      elements,
      appState: {
        ...api.getAppState(),
        exportWithDarkMode: excalidrawTheme === "dark",
      },
      files: api.getFiles(),
      mimeType: "image/png",
    });
    return { blob, filename: `${safeSlug}.png` };
  }, [excalidrawTheme, safeSlug]);

  async function handleExportPng() {
    setError(null);
    try {
      const result = await getPngBlob();
      if (result) {
        triggerDownload(result.blob, result.filename);
      }
    } catch {
      setError("Failed to export whiteboard as PNG.");
    }
  }

  async function handleExportSvg() {
    setError(null);
    const api = apiRef.current;
    if (!api) return;
    const elements = api.getSceneElements();
    if (elements.length === 0) {
      setError("Draw something on the whiteboard before exporting.");
      return;
    }
    try {
      const svg = await exportToSvg({
        elements,
        appState: {
          ...api.getAppState(),
          exportWithDarkMode: excalidrawTheme === "dark",
        },
        files: api.getFiles(),
      });
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svg);
      triggerDownload(
        new Blob([svgString], { type: "image/svg+xml;charset=utf-8" }),
        `${safeSlug}.svg`
      );
    } catch {
      setError("Failed to export whiteboard as SVG.");
    }
  }

  function handleExportScene() {
    setError(null);
    const scene = getSceneJson();
    if (!scene) return;
    triggerDownload(
      new Blob([scene.json], { type: "application/json;charset=utf-8" }),
      scene.filename
    );
  }

  async function handleImportScene(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);

    try {
      const text = await file.text();
      const parsed = parseWhiteboardScene(text);
      const api = apiRef.current;
      if (!api) return;
      api.updateScene({
        elements: parsed.elements as never[],
        appState: {
          ...(parsed.appState ?? {}),
          theme: excalidrawTheme,
        } as never,
      });
      saveWhiteboardDraft(groupId, parsed);
      onSaveStatusChange?.("saved");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not import .excalidraw file."
      );
    }
  }

  function handleClearBoard() {
    setError(null);
    apiRef.current?.resetScene();
    clearWhiteboardDraft(groupId);
    onSaveStatusChange?.("idle");
  }

  return (
    <div className="flex flex-col h-full w-full min-h-[460px]">
      {/* Whiteboard Action Toolbar */}
      <div className="px-3 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={importInputRef}
            type="file"
            accept=".excalidraw,application/json"
            onChange={handleImportScene}
            className="hidden"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Upload className="w-3.5 h-3.5" />}
            onClick={() => importInputRef.current?.click()}
          >
            Import .excalidraw
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={handleExportScene}
          >
            .excalidraw
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<FileImage className="w-3.5 h-3.5" />}
            onClick={handleExportPng}
          >
            PNG
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<FileCode2 className="w-3.5 h-3.5" />}
            onClick={handleExportSvg}
          >
            SVG
          </Button>
          {renderExtraActions?.({
            exportPngBlob: getPngBlob,
            exportSceneJson: getSceneJson,
          })}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          icon={<Trash2 className="w-3.5 h-3.5" />}
          onClick={handleClearBoard}
        >
          Clear
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mt-2 p-2.5 bg-[var(--bg-inset)] border border-[var(--border-focus)] rounded-[var(--radius-button)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-2 shrink-0"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-mono text-[0.6875rem] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Excalidraw Canvas */}
      <div className="flex-1 min-h-0 w-full relative">
        <Excalidraw
          excalidrawAPI={(api) => {
            apiRef.current = api;
          }}
          theme={excalidrawTheme}
          initialData={initialData}
          onChange={handleChange}
          name={boardName}
        />
      </div>
    </div>
  );
}
