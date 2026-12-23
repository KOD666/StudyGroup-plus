import { describe, expect, it, vi } from "vitest";
import {
  createDictationSession,
  shouldToggleDictationShortcut,
} from "@/components/exam-prep/dictation/dictationSession";
import { applyBulletDictationSegment } from "@/components/exam-prep/dictation/useBulletDictation";
import { resolveAcronymExpiry } from "@/components/exam-prep/acronym-game/AcronymGamePanel";
import type { AcronymDeckPair } from "@/components/exam-prep/acronym-game/types";

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("dictationSession lifecycle & race conditions", () => {
  it("stopAndFlush detaches SpeechRecognition handlers so trailing onresult does not double-commit", async () => {
    const emitted: string[] = [];
    const instances: Array<{
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((e: { resultIndex?: number; results: { length: number; [i: number]: { isFinal: boolean; length: number; [j: number]: { transcript: string } } } }) => void) | null;
      onerror: ((e: { error: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    }> = [];

    class FakeSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = "";
      onresult = null;
      onerror = null;
      onend = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instances.push(this);
      }
    }

    const session = createDictationSession({
      groupId: "grp-1",
      getSpeechRecognitionCtor: () => FakeSpeechRecognition,
      hasMediaRecorder: () => false,
      onSegment: (text) => emitted.push(text),
      onStateChange: vi.fn(),
    });

    await session.startListening();
    const rec = instances[0]!;
    const resultHandler = rec.onresult!;
    resultHandler({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal: false, length: 1, 0: { transcript: "partial answer" } },
      },
    });

    await session.stopAndFlush();
    expect(rec.onresult).toBeNull();
    expect(rec.onerror).toBeNull();
    expect(rec.onend).toBeNull();

    // Trailing callback fired by browser after stop() must not double-commit
    resultHandler({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal: true, length: 1, 0: { transcript: "partial answer" } },
      },
    });

    expect(emitted).toEqual(["partial answer"]);
  });

  it("stops tracks of any superseded MediaStream when cancelListening runs while getUserMedia is pending", async () => {
    const deferredStream = makeDeferred<MediaStream>();
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;

    const session = createDictationSession({
      groupId: "grp-1",
      getSpeechRecognitionCtor: () => null,
      hasMediaRecorder: () => true,
      getUserMedia: () => deferredStream.promise,
      onSegment: vi.fn(),
      onStateChange: vi.fn(),
    });

    const startPromise = session.startListening();
    session.cancelListening();
    deferredStream.resolve(fakeStream);
    await startPromise;

    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it("cancelListening discards pending Whisper audio without calling fetch or onSegment", async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;
    const fetchSpy = vi.fn();
    const onSegment = vi.fn();

    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      state: "inactive" | "recording" = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["abc"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    }

    const session = createDictationSession({
      groupId: "grp-1",
      getSpeechRecognitionCtor: () => null,
      hasMediaRecorder: () => true,
      getUserMedia: async () => fakeStream,
      getMediaRecorderCtor: () => FakeMediaRecorder as unknown as typeof MediaRecorder,
      fetchFn: fetchSpy as unknown as typeof fetch,
      onSegment,
      onStateChange: vi.fn(),
    });

    await session.startListening();
    session.cancelListening();
    await Promise.resolve();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onSegment).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it("stopAndFlush awaits Whisper transcription and sends MIME-matched filename", async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream;
    const emitted: string[] = [];
    const uploadedFilenames: string[] = [];
    const fetchDeferred = makeDeferred<Response>();

    class FakeMediaRecorder {
      static isTypeSupported = (m: string) => m === "audio/mp4";
      state: "inactive" | "recording" = "inactive";
      mimeType = "audio/mp4";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["audio-bytes"], { type: "audio/mp4" }) });
        this.onstop?.();
      }
    }

    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
      const form = init?.body as FormData;
      const file = form.get("audio") as File;
      uploadedFilenames.push(file.name);
      return fetchDeferred.promise;
    });

    const session = createDictationSession({
      groupId: "grp-1",
      getSpeechRecognitionCtor: () => null,
      hasMediaRecorder: () => true,
      getUserMedia: async () => fakeStream,
      getMediaRecorderCtor: () => FakeMediaRecorder as unknown as typeof MediaRecorder,
      fetchFn: fetchSpy as unknown as typeof fetch,
      onSegment: (t) => emitted.push(t),
      onStateChange: vi.fn(),
    });

    await session.startListening();
    const flushPromise = session.stopAndFlush();
    fetchDeferred.resolve(
      new Response(JSON.stringify({ text: "spoken at submit" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await flushPromise;

    expect(uploadedFilenames).toEqual(["dictation.mp4"]);
    expect(emitted).toEqual(["spoken at submit"]);
    expect(stopTrack).toHaveBeenCalled();
  });

  it("cancelListening aborts an in-flight Whisper fetch and blocks late emission", async () => {
    const fakeStream = {
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream;
    const emitted: string[] = [];
    let capturedSignal: AbortSignal | undefined;
    const fetchDeferred = makeDeferred<Response>();

    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      state: "inactive" | "recording" = "inactive";
      mimeType = "audio/ogg";
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["audio"], { type: "audio/ogg" }) });
        this.onstop?.();
      }
    }

    const fetchSpy = vi.fn((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return fetchDeferred.promise;
    });

    const session = createDictationSession({
      groupId: "grp-1",
      getSpeechRecognitionCtor: () => null,
      hasMediaRecorder: () => true,
      getUserMedia: async () => fakeStream,
      getMediaRecorderCtor: () => FakeMediaRecorder as unknown as typeof MediaRecorder,
      fetchFn: fetchSpy as unknown as typeof fetch,
      onSegment: (t) => emitted.push(t),
      onStateChange: vi.fn(),
    });

    await session.startListening();
    const flushPromise = session.stopAndFlush();
    expect(capturedSignal?.aborted).toBe(false);

    session.cancelListening();
    expect(capturedSignal?.aborted).toBe(true);

    fetchDeferred.resolve(
      new Response(JSON.stringify({ text: "late transcript" }), { status: 200 })
    );
    await flushPromise;

    expect(emitted).toEqual([]);
  });

  it("shouldToggleDictationShortcut matches Alt+M via code KeyM or key m", () => {
    expect(shouldToggleDictationShortcut({ altKey: true, code: "KeyM", key: "µ" })).toBe(true);
    expect(shouldToggleDictationShortcut({ altKey: true, code: "", key: "M" })).toBe(true);
    expect(shouldToggleDictationShortcut({ altKey: false, code: "KeyM", key: "m" })).toBe(false);
  });
});

describe("AcronymGamePanel post-hold expiry & bullet dictation helpers", () => {
  const pairA: AcronymDeckPair = {
    id: "p1",
    groupId: "grp-1",
    assetId: "a1",
    creatorId: "u1",
    acronym: "CPU",
    expansion: "Central Processing Unit",
    sentence: "CPU executes instructions.",
    assetTitle: "OS Notes",
    sourcePage: 1,
    createdAt: "2026-01-01T00:00:00Z",
  };
  const pairB: AcronymDeckPair = { ...pairA, id: "p2", acronym: "RAM", expansion: "Random Access Memory" };

  it("resolveAcronymExpiry does not mark index+1 as missed after a post-hold buzzer advance", () => {
    const round = {
      pairs: [pairA, pairB],
      index: 1,
      input: "",
      showHint: false,
      secondsLeft: 1,
      answers: [{ pair: pairA, userInput: "Central Processing Unit", correct: true }],
    };

    const afterHoldAdvance = resolveAcronymExpiry(round, {
      wasHeldAtZero: true,
      heldIndex: 0,
    });
    expect(afterHoldAdvance.secondsLeft).toBe(0);
    expect(afterHoldAdvance.answers).toHaveLength(1);

    const normalExpiry = resolveAcronymExpiry(round, {
      wasHeldAtZero: false,
      heldIndex: null,
    });
    expect(normalExpiry.answers).toHaveLength(2);
    expect(normalExpiry.answers[1]?.correct).toBe(false);
  });

  it("applyBulletDictationSegment appends cleanText and advances modulo bulletCount", () => {
    const res = applyBulletDictationSegment(
      ["First bullet", "", ""],
      0,
      "with trailing detail, next bullet.",
      3
    );
    expect(res.bullets[0]).toBe("First bullet with trailing detail");
    expect(res.nextIndex).toBe(1);
    expect(res.advanced).toBe(true);
  });
});
