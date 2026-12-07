"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { X, Loader2, PenTool, HardDrive } from "lucide-react";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Button } from "@/components/ui/Button";
import {
  GoogleDriveError,
  exportFileToGoogleDrive,
  isGoogleDriveConfigured,
} from "@/lib/google-drive";
import type { ExcalidrawBoardProps } from "./ExcalidrawBoard";

const DynamicExcalidrawBoard = dynamic(
  () => import("./ExcalidrawBoard").then((mod) => mod.ExcalidrawBoard),
  {
    ssr: false,
    loading: () => (
      <div className="flex-1 min-h-[460px] flex flex-col items-center justify-center gap-3 bg-[var(--bg-inset)] text-[var(--text-secondary)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--text-primary)]" />
        <span className="font-mono text-xs">Loading whiteboard canvas...</span>
      </div>
    ),
  }
);

interface WhiteboardModalProps {
  groupId: string;
  groupName?: string;
  isOpen: boolean;
  onClose: () => void;
  renderExtraActions?: ExcalidrawBoardProps["renderExtraActions"];
}

export function WhiteboardModal({
  groupId,
  groupName = "Study Lounge",
  isOpen,
  onClose,
  renderExtraActions,
}: WhiteboardModalProps) {
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "idle">(
    "idle"
  );
  const [isExportingDrive, setIsExportingDrive] = useState(false);
  const [driveMessage, setDriveMessage] = useState<string | null>(null);
  const driveConfigured = isGoogleDriveConfigured();
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whiteboard-modal-title"
        className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6"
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
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }
          }
          animate={{ opacity: 1, scale: 1 }}
          exit={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }
          }
          transition={{
            duration: shouldReduceMotion ? 0.12 : 0.25,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="relative z-10 w-full max-w-6xl h-[85vh] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[var(--radius-modal)] overflow-hidden flex flex-col text-[var(--text-primary)] font-sans"
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <PenTool className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <div className="min-w-0">
                <h3
                  id="whiteboard-modal-title"
                  className="font-serif text-lg font-normal text-[var(--text-primary)] truncate"
                >
                  {groupName} Whiteboard
                </h3>
              </div>
              <span className="hidden sm:inline-block font-mono text-[0.6875rem] px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                {saveStatus === "saving"
                  ? "Saving draft..."
                  : saveStatus === "saved"
                    ? "Draft saved"
                    : "Local autosave"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <ThemeToggle size="sm" />
              <button
                type="button"
                aria-label="Close whiteboard"
                onClick={onClose}
                className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Canvas Container */}
          <div className="flex-1 min-h-0 flex flex-col">
            {driveMessage && (
              <div
                role="status"
                className="mx-3 mt-2 px-3 py-2 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-primary)] flex items-center justify-between gap-2"
              >
                <span>{driveMessage}</span>
                <button
                  type="button"
                  onClick={() => setDriveMessage(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
            <DynamicExcalidrawBoard
              groupId={groupId}
              boardName={`${groupName}-whiteboard`}
              onSaveStatusChange={setSaveStatus}
              renderExtraActions={(actions) => (
                <>
                  {driveConfigured && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      isLoading={isExportingDrive}
                      icon={<HardDrive className="w-3.5 h-3.5" />}
                      onClick={async () => {
                        setIsExportingDrive(true);
                        setDriveMessage(null);
                        try {
                          const exported = await actions.exportPngBlob();
                          if (!exported) return;
                          const file = new File(
                            [exported.blob],
                            exported.filename,
                            { type: "image/png" }
                          );
                          await exportFileToGoogleDrive(file);
                          setDriveMessage(
                            `Saved "${exported.filename}" to Google Drive.`
                          );
                        } catch (err: unknown) {
                          if (
                            err instanceof GoogleDriveError &&
                            err.code === "CANCELLED"
                          ) {
                            return;
                          }
                          setDriveMessage(
                            err instanceof Error
                              ? err.message
                              : "Could not save whiteboard PNG to Google Drive."
                          );
                        } finally {
                          setIsExportingDrive(false);
                        }
                      }}
                    >
                      Save PNG to Drive
                    </Button>
                  )}
                  {renderExtraActions?.(actions)}
                </>
              )}
            />
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
