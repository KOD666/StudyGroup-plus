import type { DictationEngine } from "@/lib/exam-prep/dictation";
import {
  extensionForMimeType,
  getSpeechRecognitionCtor,
  hasMediaRecorderSupport,
  isPermissionDeniedError,
  pickSupportedMimeType,
  type SpeechRecognitionCtor,
  type SpeechRecognitionLike,
} from "./speechTypes";

export interface DictationSessionSnapshot {
  engine: DictationEngine;
  isSupported: boolean;
  isListening: boolean;
  isTranscribing: boolean;
  interimTranscript: string;
  error: string | null;
}

export interface DictationSessionOptions {
  groupId: string;
  lang?: string;
  onSegment: (text: string) => void;
  onStateChange: (snapshot: DictationSessionSnapshot) => void;
  onPermissionDenied?: () => void;
  getSpeechRecognitionCtor?: () => SpeechRecognitionCtor | null;
  hasMediaRecorder?: () => boolean;
  getUserMedia?: () => Promise<MediaStream>;
  getMediaRecorderCtor?: () => typeof MediaRecorder;
  fetchFn?: typeof fetch;
  transcribeTimeoutMs?: number;
}

export function shouldToggleDictationShortcut(e: {
  altKey: boolean;
  code: string;
  key: string;
}): boolean {
  return e.altKey && (e.code === "KeyM" || e.key.toLowerCase() === "m");
}

/**
 * Manages a single browser dictation session (Web Speech + Whisper fallback) with
 * deterministic cleanup, concurrency tokens, and cancel-vs-flush separation.
 */
export function createDictationSession(options: DictationSessionOptions) {
  const getSpeechCtor = options.getSpeechRecognitionCtor ?? getSpeechRecognitionCtor;
  const checkMediaRecorder = options.hasMediaRecorder ?? hasMediaRecorderSupport;
  const getMediaRecorderCtor =
    options.getMediaRecorderCtor ?? (() => MediaRecorder);
  const requestStream =
    options.getUserMedia ??
    (() => navigator.mediaDevices.getUserMedia({ audio: true }));
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.transcribeTimeoutMs ?? 12_000;

  let engine: DictationEngine = "web-speech";
  let isSupported = true;
  let isListening = false;
  let isTranscribing = false;
  let interimTranscript = "";
  let error: string | null = null;
  let isActive = true;
  let unmounted = false;

  let sessionToken = 0;
  let isStarting = false;
  let discardPending = false;
  let recognition: SpeechRecognitionLike | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let mediaStream: MediaStream | null = null;
  let chunks: Blob[] = [];
  let transcribeAbort: AbortController | null = null;
  let whisperStopPromise: Promise<void> | null = null;
  let resolveWhisperStop: (() => void) | null = null;

  const emitState = () => {
    if (unmounted) return;
    options.onStateChange({
      engine,
      isSupported,
      isListening,
      isTranscribing,
      interimTranscript,
      error,
    });
  };

  const stopStreamTracks = (stream: MediaStream | null = mediaStream) => {
    if (!stream) return;
    stream.getTracks().forEach((track) => track.stop());
    if (stream === mediaStream) mediaStream = null;
  };

  const settleWhisperStop = () => {
    if (resolveWhisperStop) {
      const done = resolveWhisperStop;
      resolveWhisperStop = null;
      whisperStopPromise = null;
      done();
    }
  };

  const cleanupActiveSession = (cfg: {
    abortSpeech: boolean;
    discardWhisper: boolean;
  }) => {
    sessionToken += 1;
    isStarting = false;

    if (recognition) {
      const rec = recognition;
      recognition = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (cfg.abortSpeech && rec.abort) rec.abort();
        else rec.stop();
      } catch {
        // Ignore already-stopped SpeechRecognition instances.
      }
    }

    if (cfg.discardWhisper) {
      discardPending = true;
      if (transcribeAbort) {
        transcribeAbort.abort();
        transcribeAbort = null;
      }
      chunks = [];
    }

    if (mediaRecorder) {
      const recorder = mediaRecorder;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          stopStreamTracks();
          mediaRecorder = null;
          settleWhisperStop();
        }
      } else {
        stopStreamTracks();
        mediaRecorder = null;
      }
    } else {
      stopStreamTracks();
    }
  };

  const detectSupport = () => {
    if (getSpeechCtor()) {
      engine = "web-speech";
      isSupported = true;
    } else if (checkMediaRecorder()) {
      engine = "whisper";
      isSupported = true;
    } else {
      isSupported = false;
    }
    emitState();
  };

  const startWhisperRecording = async (token: number) => {
    if (!checkMediaRecorder()) {
      isStarting = false;
      isSupported = false;
      error = "Voice dictation is not supported in this browser.";
      emitState();
      return;
    }

    try {
      const stream = await requestStream();
      if (token !== sessionToken || !isActive || unmounted) {
        stopStreamTracks(stream);
        return;
      }
      mediaStream = stream;

      const RecorderCtor = getMediaRecorderCtor();
      const mimeType = pickSupportedMimeType(RecorderCtor);
      const recorder = mimeType
        ? new RecorderCtor(stream, { mimeType })
        : new RecorderCtor(stream);

      chunks = [];
      discardPending = false;
      whisperStopPromise = new Promise<void>((res) => {
        resolveWhisperStop = res;
      });

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0 && !discardPending) chunks.push(ev.data);
      };
      recorder.onerror = () => {
        isListening = false;
        stopStreamTracks();
        mediaRecorder = null;
        error = "Audio recording failed. You can continue typing.";
        emitState();
        settleWhisperStop();
      };
      recorder.onstop = async () => {
        stopStreamTracks();
        mediaRecorder = null;
        const collected = chunks;
        chunks = [];

        if (discardPending || unmounted || !isActive) {
          isTranscribing = false;
          emitState();
          settleWhisperStop();
          return;
        }

        const resolvedMime = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(collected, { type: resolvedMime });
        if (blob.size === 0) {
          settleWhisperStop();
          return;
        }

        isTranscribing = true;
        emitState();

        const controller = new AbortController();
        transcribeAbort = controller;
        let timedOut = false;
        const timerId = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

        try {
          const ext = extensionForMimeType(blob.type || resolvedMime);
          const form = new FormData();
          form.append("audio", blob, `dictation.${ext}`);
          const res = await fetchFn(
            `/api/groups/${options.groupId}/exam-prep/transcribe`,
            { method: "POST", body: form, signal: controller.signal }
          );
          const data = (await res.json().catch(() => ({}))) as {
            text?: unknown;
            error?: unknown;
          };
          if (discardPending || unmounted || !isActive) return;
          if (!res.ok) {
            throw new Error(
              typeof data.error === "string"
                ? data.error
                : "Speech transcription failed"
            );
          }
          if (typeof data.text === "string" && data.text.trim()) {
            options.onSegment(data.text.trim());
          }
        } catch (err: unknown) {
          if (discardPending || unmounted || !isActive) return;
          if (timedOut) {
            error = "Speech transcription timed out. Please try again or type.";
          } else if (!(err instanceof Error && err.name === "AbortError")) {
            error = err instanceof Error ? err.message : "Speech transcription failed";
          }
        } finally {
          clearTimeout(timerId);
          if (transcribeAbort === controller) transcribeAbort = null;
          isTranscribing = false;
          emitState();
          settleWhisperStop();
        }
      };

      mediaRecorder = recorder;
      recorder.start(500);
      isListening = true;
      emitState();
    } catch (err: unknown) {
      stopStreamTracks();
      isListening = false;
      if (token === sessionToken && !unmounted) {
        if (isPermissionDeniedError(err)) {
          options.onPermissionDenied?.();
          error = "Microphone access was denied. Enable mic permission in browser settings.";
        } else {
          error =
            err instanceof Error && err.message
              ? err.message
              : "Unable to start audio recording.";
        }
        emitState();
      }
    } finally {
      if (token === sessionToken) isStarting = false;
    }
  };

  const startWebSpeech = (SpeechCtor: SpeechRecognitionCtor, token: number) => {
    const rec = new SpeechCtor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = options.lang ?? "en-US";

    rec.onresult = (event) => {
      if (recognition !== rec || !isActive || unmounted) return;
      let finalized = "";
      let interim = "";
      const startIdx = event.resultIndex ?? 0;
      for (let i = startIdx; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalized += `${transcript} `;
        else interim += `${transcript} `;
      }
      if (finalized.trim()) options.onSegment(finalized.trim());
      interimTranscript = interim.trim();
      emitState();
    };

    rec.onerror = (event) => {
      if (recognition !== rec || unmounted) return;
      if (event.error === "aborted" || event.error === "no-speech") return;

      if (event.error === "not-allowed") {
        cleanupActiveSession({ abortSpeech: true, discardWhisper: true });
        isListening = false;
        options.onPermissionDenied?.();
        error = "Microphone access was denied. Enable mic permission in browser settings.";
        emitState();
        return;
      }

      if (
        event.error === "service-not-allowed" ||
        event.error === "network" ||
        event.error === "language-not-supported"
      ) {
        cleanupActiveSession({ abortSpeech: true, discardWhisper: false });
        interimTranscript = "";
        isListening = false;
        if (checkMediaRecorder()) {
          engine = "whisper";
          const nextToken = ++sessionToken;
          isStarting = true;
          emitState();
          void startWhisperRecording(nextToken);
        } else {
          error = "Speech recognition service is unavailable in this browser.";
          emitState();
        }
        return;
      }

      cleanupActiveSession({ abortSpeech: true, discardWhisper: true });
      isListening = false;
      error = `Dictation error: ${event.error}`;
      emitState();
    };

    rec.onend = () => {
      if (recognition !== rec) return;
      recognition = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      isListening = false;
      const pending = interimTranscript.trim();
      interimTranscript = "";
      if (pending && isActive && !unmounted) options.onSegment(pending);
      emitState();
    };

    recognition = rec;
    try {
      rec.start();
      if (token === sessionToken) {
        isListening = true;
        isStarting = false;
        emitState();
      }
    } catch (err: unknown) {
      cleanupActiveSession({ abortSpeech: true, discardWhisper: true });
      isListening = false;
      error =
        err instanceof Error && err.message
          ? err.message
          : "Unable to start speech recognition.";
      emitState();
    }
  };

  const startListening = async () => {
    if (!isActive || unmounted || isStarting || isListening || isTranscribing) return;
    error = null;
    discardPending = false;

    if (!isSupported) {
      error = "Voice dictation is not supported in this browser.";
      emitState();
      return;
    }

    const token = ++sessionToken;
    isStarting = true;

    if (engine === "whisper") {
      await startWhisperRecording(token);
      return;
    }

    const SpeechCtor = getSpeechCtor();
    if (SpeechCtor) {
      startWebSpeech(SpeechCtor, token);
    } else if (checkMediaRecorder()) {
      engine = "whisper";
      await startWhisperRecording(token);
    } else {
      isStarting = false;
      isSupported = false;
      error = "Voice dictation is not supported in this browser.";
      emitState();
    }
  };

  const stopAndFlush = async (): Promise<void> => {
    isListening = false;
    const pendingInterim = interimTranscript.trim();
    interimTranscript = "";
    const pendingWhisper = whisperStopPromise;

    cleanupActiveSession({ abortSpeech: false, discardWhisper: false });

    if (engine === "web-speech" && pendingInterim && isActive && !unmounted && !discardPending) {
      options.onSegment(pendingInterim);
    }

    emitState();
    if (pendingWhisper) await pendingWhisper;
  };

  const cancelListening = () => {
    isListening = false;
    isTranscribing = false;
    interimTranscript = "";
    cleanupActiveSession({ abortSpeech: true, discardWhisper: true });
    emitState();
    settleWhisperStop();
  };

  return {
    detectSupport,
    startListening,
    stopAndFlush,
    cancelListening,
    setActive(active: boolean) {
      isActive = active;
      if (!active) cancelListening();
    },
    destroy() {
      unmounted = true;
      isActive = false;
      cleanupActiveSession({ abortSpeech: true, discardWhisper: true });
      settleWhisperStop();
    },
    getSnapshot(): DictationSessionSnapshot {
      return { engine, isSupported, isListening, isTranscribing, interimTranscript, error };
    },
  };
}
