"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shouldAutoStopMic, type DictationEngine } from "@/lib/exam-prep/dictation";
import {
  createDictationSession,
  shouldToggleDictationShortcut,
  type DictationSessionSnapshot,
} from "./dictationSession";
import { useMicPermission, type MicPermissionState } from "./useMicPermission";

export { useMicPermission, type MicPermissionState };

export interface UseGameDictationOptions {
  groupId: string;
  isActive: boolean;
  remainingSeconds: number;
  onSegment: (text: string) => void;
  lang?: string;
}

export interface UseGameDictationResult {
  permission: MicPermissionState;
  engine: DictationEngine;
  isSupported: boolean;
  isListening: boolean;
  isTranscribing: boolean;
  interimTranscript: string;
  error: string | null;
  requestPermission: () => Promise<boolean>;
  startListening: () => Promise<void>;
  stopAndFlush: () => Promise<void>;
  cancelListening: () => void;
  toggleListening: () => void;
}

const INITIAL_SNAPSHOT: DictationSessionSnapshot = {
  engine: "web-speech",
  isSupported: true,
  isListening: false,
  isTranscribing: false,
  interimTranscript: "",
  error: null,
};

/**
 * React hook wrapping browser speech dictation, Whisper fallback, auto-stop, and Alt+M.
 */
export function useGameDictation({
  groupId,
  isActive,
  remainingSeconds,
  onSegment,
  lang = "en-US",
}: UseGameDictationOptions): UseGameDictationResult {
  const mic = useMicPermission();
  const [snapshot, setSnapshot] = useState<DictationSessionSnapshot>(INITIAL_SNAPSHOT);
  const onSegmentRef = useRef(onSegment);
  onSegmentRef.current = onSegment;

  const markDeniedRef = useRef(mic.markDenied);
  markDeniedRef.current = mic.markDenied;

  const sessionRef = useRef<ReturnType<typeof createDictationSession> | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createDictationSession({
      groupId,
      lang,
      onSegment: (text) => onSegmentRef.current(text),
      onStateChange: setSnapshot,
      onPermissionDenied: () => markDeniedRef.current(),
    });
  }

  useEffect(() => {
    const session = createDictationSession({
      groupId,
      lang,
      onSegment: (text) => onSegmentRef.current(text),
      onStateChange: setSnapshot,
      onPermissionDenied: () => markDeniedRef.current(),
    });
    sessionRef.current = session;
    session.detectSupport();
    return () => {
      session.destroy();
    };
  }, [groupId, lang]);

  useEffect(() => {
    sessionRef.current?.setActive(isActive);
  }, [isActive]);

  const startListening = useCallback(async () => {
    await sessionRef.current?.startListening();
  }, []);

  const stopAndFlush = useCallback(async () => {
    await sessionRef.current?.stopAndFlush();
  }, []);

  const cancelListening = useCallback(() => {
    sessionRef.current?.cancelListening();
  }, []);

  const toggleListening = useCallback(() => {
    if (sessionRef.current?.getSnapshot().isListening) {
      void sessionRef.current.stopAndFlush();
    } else {
      void sessionRef.current?.startListening();
    }
  }, []);

  useEffect(() => {
    if (
      snapshot.isListening &&
      isActive &&
      shouldAutoStopMic(remainingSeconds, snapshot.engine)
    ) {
      void stopAndFlush();
    }
  }, [isActive, remainingSeconds, snapshot.engine, snapshot.isListening, stopAndFlush]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldToggleDictationShortcut(e)) {
        e.preventDefault();
        toggleListening();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, toggleListening]);

  return {
    permission: mic.permission,
    engine: snapshot.engine,
    isSupported: snapshot.isSupported,
    isListening: snapshot.isListening,
    isTranscribing: snapshot.isTranscribing,
    interimTranscript: snapshot.interimTranscript,
    error: snapshot.error ?? mic.error,
    requestPermission: mic.requestPermission,
    startListening,
    stopAndFlush,
    cancelListening,
    toggleListening,
  };
}
