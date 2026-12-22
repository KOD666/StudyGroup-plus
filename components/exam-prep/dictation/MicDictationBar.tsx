"use client";

import React from "react";
import { ArrowRight, Mic, MicOff } from "lucide-react";
import { computeDictationPace } from "@/lib/exam-prep/dictation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { MicPermissionState, UseGameDictationResult } from "./useGameDictation";

export interface MicPreflightButtonProps {
  permission: MicPermissionState;
  isChecking?: boolean;
  onRequest: () => void | Promise<boolean>;
  className?: string;
}

const PREFLIGHT_LABELS: Record<MicPermissionState, string> = {
  unknown: "Allow Mic",
  prompt: "Allow Mic",
  granted: "Mic Ready",
  denied: "Mic Blocked",
  unsupported: "Mic Unavailable",
};

/**
 * Compact pre-flight microphone permission trigger shown before game timers start.
 */
export function MicPreflightButton({ permission, isChecking = false, onRequest, className = "" }: MicPreflightButtonProps) {
  const isBlocked = permission === "denied" || permission === "unsupported";
  const Icon = isBlocked ? MicOff : Mic;
  return (
    <Button
      type="button" variant="secondary" size="sm" isLoading={isChecking}
      disabled={permission === "unsupported"} onClick={() => void onRequest()}
      icon={<Icon className="w-3.5 h-3.5" aria-hidden="true" />} className={className}
    >
      {PREFLIGHT_LABELS[permission]}
    </Button>
  );
}

export interface MicDictationBarProps {
  dictation: UseGameDictationResult;
  isActive: boolean;
  remainingSeconds: number;
  totalSeconds: number;
  incompleteCount?: number;
  targetLabel?: string;
  voiceHint?: string;
  onNextTarget?: () => void;
}

/**
 * Monochrome dictation toolbar with active status, pace warnings, and live interim preview.
 */
export function MicDictationBar({
  dictation, isActive, remainingSeconds, totalSeconds, incompleteCount = 1, targetLabel, voiceHint, onNextTarget,
}: MicDictationBarProps) {
  const pace = computeDictationPace({ remainingSeconds, totalSeconds, incompleteCount });
  const statusText = dictation.isListening
    ? (targetLabel ? `Listening (${targetLabel})` : "Listening")
    : dictation.isTranscribing ? "Transcribing..." : dictation.permission === "granted" ? "Mic Ready" : "Alt+M";

  const showPace = pace.status === "cutoff_warning" || pace.status === "tight" || incompleteCount > 1 || totalSeconds > 0;
  const paceLabel = pace.status === "cutoff_warning"
    ? `Wrap up mic (${remainingSeconds}s)`
    : pace.status === "tight" ? `Tight pace: ~${pace.perIncompleteSeconds}s/left` : `~${pace.perIncompleteSeconds}s/left`;
  const ToggleIcon = dictation.isListening ? MicOff : Mic;

  return (
    <div className="rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3.5 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button" variant={dictation.isListening ? "primary" : "secondary"} size="sm"
            aria-pressed={dictation.isListening}
            disabled={!isActive || !dictation.isSupported || dictation.isTranscribing}
            onClick={dictation.toggleListening}
            icon={<ToggleIcon className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {dictation.isListening ? "Stop Mic" : "Dictate"}
          </Button>
          {onNextTarget && (
            <Button
              type="button" variant="ghost" size="sm" disabled={!isActive} onClick={onNextTarget}
              icon={<ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />} iconPosition="right"
            >
              Next
            </Button>
          )}
          <Badge variant={dictation.isListening ? "live" : "outline"} dot={dictation.isListening}>
            {statusText}
          </Badge>
        </div>
        {showPace && (
          <Badge
            variant={pace.status === "cutoff_warning" ? "neutral" : "subtle"}
            className={pace.status === "cutoff_warning" ? "border-[var(--border-focus)]" : ""}
          >
            {paceLabel}
          </Badge>
        )}
      </div>

      <div className="font-sans text-xs text-[var(--text-secondary)]">
        {dictation.interimTranscript ? (
          <p aria-live="polite" className="italic text-[var(--text-primary)]">
            {dictation.interimTranscript}
          </p>
        ) : voiceHint ? (
          <p className="font-mono">{voiceHint}</p>
        ) : null}
      </div>

      {dictation.error && (
        <p role="alert" className="font-mono text-xs text-[var(--text-primary)] border border-[var(--border-focus)] bg-[var(--bg-elevated)] rounded-[var(--radius-button)] px-2.5 py-1.5">
          {dictation.error}
        </p>
      )}
    </div>
  );
}
