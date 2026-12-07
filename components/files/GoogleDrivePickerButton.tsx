"use client";

import React, { useState } from "react";
import { HardDrive, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  GoogleDriveError,
  importFileFromGoogleDrive,
  isGoogleDriveConfigured,
} from "@/lib/google-drive";

interface GoogleDrivePickerButtonProps {
  onFileImported: (file: File) => void;
  onError?: (message: string) => void;
  label?: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
  disabled?: boolean;
  showSetupNote?: boolean;
}

export function GoogleDrivePickerButton({
  onFileImported,
  onError,
  label = "Import from Drive",
  variant = "secondary",
  size = "sm",
  disabled = false,
  showSetupNote = false,
}: GoogleDrivePickerButtonProps) {
  const [isImporting, setIsImporting] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const configured = isGoogleDriveConfigured();

  async function handleImport() {
    if (!configured || disabled || isImporting) return;
    setIsImporting(true);
    setLocalNotice(null);

    try {
      const file = await importFileFromGoogleDrive();
      onFileImported(file);
    } catch (err: unknown) {
      if (err instanceof GoogleDriveError && err.code === "CANCELLED") {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Could not import file from Google Drive.";
      if (onError) {
        onError(message);
      } else {
        setLocalNotice(message);
      }
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        disabled={!configured || disabled}
        isLoading={isImporting}
        icon={<HardDrive className="w-3.5 h-3.5" />}
        onClick={handleImport}
        title={
          configured
            ? "Pick a .pdf, .pptx, .docx, Google Doc, or Google Slides file from Google Drive (max 5MB)"
            : "Google Drive setup required: configure NEXT_PUBLIC_GOOGLE_CLIENT_ID and NEXT_PUBLIC_GOOGLE_API_KEY"
        }
      >
        {configured ? label : `${label} (Setup required)`}
      </Button>

      {!configured && showSetupNote && (
        <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)]">
          Set NEXT_PUBLIC_GOOGLE_CLIENT_ID &amp; NEXT_PUBLIC_GOOGLE_API_KEY to enable Google Drive.
        </span>
      )}

      {localNotice && (
        <span
          role="alert"
          className="inline-flex items-center gap-1 text-[0.6875rem] text-[var(--text-primary)] font-sans"
        >
          <AlertCircle className="w-3 h-3 shrink-0" />
          {localNotice}
        </span>
      )}
    </div>
  );
}
