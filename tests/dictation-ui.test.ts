import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/lounges/grp-1",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  motion: {
    div: ({
      children,
      initial: _initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>) =>
      React.createElement("div", props, children),
  },
  useReducedMotion: () => true,
}));

import {
  MicDictationBar,
  MicPreflightButton,
} from "@/components/exam-prep/dictation/MicDictationBar";
import type { UseGameDictationResult } from "@/components/exam-prep/dictation/useGameDictation";
import { BulletGamePanel } from "@/components/exam-prep/bullet-game/BulletGamePanel";
import { BulletGamePlayer } from "@/components/exam-prep/bullet-game/BulletGamePlayer";
import { ChallengePlayModal } from "@/components/exam-prep/challenges/ChallengePlayModal";
import { AcronymGamePanel } from "@/components/exam-prep/acronym-game/AcronymGamePanel";

function makeDictationMock(
  overrides: Partial<UseGameDictationResult> = {}
): UseGameDictationResult {
  return {
    permission: "prompt",
    engine: "web-speech",
    isSupported: true,
    isListening: false,
    isTranscribing: false,
    interimTranscript: "",
    error: null,
    requestPermission: vi.fn().mockResolvedValue(true),
    startListening: vi.fn().mockResolvedValue(undefined),
    stopAndFlush: vi.fn().mockResolvedValue(undefined),
    cancelListening: vi.fn(),
    toggleListening: vi.fn(),
    ...overrides,
  };
}

describe("Exam Prep Dictation UI", () => {
  it("MicPreflightButton renders permission labels without raw hex colors", () => {
    const promptHtml = renderToStaticMarkup(
      React.createElement(MicPreflightButton, {
        permission: "prompt",
        onRequest: vi.fn(),
      })
    );
    const grantedHtml = renderToStaticMarkup(
      React.createElement(MicPreflightButton, {
        permission: "granted",
        onRequest: vi.fn(),
      })
    );
    const deniedHtml = renderToStaticMarkup(
      React.createElement(MicPreflightButton, {
        permission: "denied",
        onRequest: vi.fn(),
      })
    );
    const unsupportedHtml = renderToStaticMarkup(
      React.createElement(MicPreflightButton, {
        permission: "unsupported",
        onRequest: vi.fn(),
      })
    );

    expect(promptHtml).toContain("Allow Mic");
    expect(grantedHtml).toContain("Mic Ready");
    expect(deniedHtml).toContain("Mic Blocked");
    expect(unsupportedHtml).toContain("Mic Unavailable");
    expect(unsupportedHtml).toContain("disabled");

    for (const html of [promptHtml, grantedHtml, deniedHtml, unsupportedHtml]) {
      expect(html).not.toContain("#e5484d");
      expect(html).not.toContain("#d97706");
    }
  });

  it("MicDictationBar renders aria-pressed, aria-live, pace text, cutoff warning, and monochrome tokens", () => {
    const normalHtml = renderToStaticMarkup(
      React.createElement(MicDictationBar, {
        dictation: makeDictationMock({
          isListening: true,
          interimTranscript: "mutual exclusion prevents race",
        }),
        isActive: true,
        remainingSeconds: 60,
        totalSeconds: 138,
        incompleteCount: 3,
        targetLabel: "Bullet 1",
        voiceHint: 'Say "next bullet" to advance',
        onNextTarget: vi.fn(),
      })
    );

    expect(normalHtml).toContain('aria-pressed="true"');
    expect(normalHtml).toContain('aria-live="polite"');
    expect(normalHtml).toContain("Stop Mic");
    expect(normalHtml).toContain("Listening (Bullet 1)");
    expect(normalHtml).toContain("~20s/left");
    expect(normalHtml).toContain("mutual exclusion prevents race");
    expect(normalHtml).toContain("Next");
    expect(normalHtml).not.toContain("#e5484d");
    expect(normalHtml).not.toContain("#d97706");

    const cutoffHtml = renderToStaticMarkup(
      React.createElement(MicDictationBar, {
        dictation: makeDictationMock({ isListening: false }),
        isActive: true,
        remainingSeconds: 4,
        totalSeconds: 138,
        incompleteCount: 2,
        targetLabel: "Bullet 2",
      })
    );

    expect(cutoffHtml).toContain('aria-pressed="false"');
    expect(cutoffHtml).toContain("Dictate");
    expect(cutoffHtml).toContain("Wrap up mic (4s)");
    expect(cutoffHtml).not.toContain("#e5484d");
    expect(cutoffHtml).not.toContain("#d97706");

    const tightErrorHtml = renderToStaticMarkup(
      React.createElement(MicDictationBar, {
        dictation: makeDictationMock({
          isTranscribing: true,
          error: "Microphone access was denied.",
        }),
        isActive: true,
        remainingSeconds: 20,
        totalSeconds: 138,
        incompleteCount: 2,
      })
    );

    expect(tightErrorHtml).toContain("Transcribing...");
    expect(tightErrorHtml).toContain("Tight pace: ~10s/left");
    expect(tightErrorHtml).toContain('role="alert"');
    expect(tightErrorHtml).toContain("Microphone access was denied.");
    expect(tightErrorHtml).not.toContain("#e5484d");
    expect(tightErrorHtml).not.toContain("#d97706");

    const hintOnlyHtml = renderToStaticMarkup(
      React.createElement(MicDictationBar, {
        dictation: makeDictationMock({ interimTranscript: "" }),
        isActive: true,
        remainingSeconds: 60,
        totalSeconds: 138,
        incompleteCount: 2,
        voiceHint: 'Say "next bullet" to advance',
      })
    );
    expect(hintOnlyHtml).toContain('Say &quot;next bullet&quot; to advance');
    expect(hintOnlyHtml).not.toContain('aria-live="polite"');
  });

  it("BulletGamePlayer renders role='timer', dictation controls, target Bullet 1, and pace indicator", () => {
    const deadlineAt = new Date(Date.now() + 90_000).toISOString();
    const html = renderToStaticMarkup(
      React.createElement(BulletGamePlayer, {
        groupId: "grp-1",
        attempt: {
          attemptId: "att-1",
          rubricId: "rub-1",
          questionText: "Explain two conditions required for deadlock.",
          mode: "3_bullets",
          intensity: "standard",
          inputMode: "dictated",
          bulletCount: 3,
          minBulletLength: 15,
          timeLimitSeconds: 138,
          startedAt: new Date().toISOString(),
          deadlineAt,
          tabSwitchNotice: "Tab switching is detectable during an attempt, not preventable.",
        },
        onCancel: vi.fn(),
      })
    );

    expect(html).toContain('role="timer"');
    expect(html).toContain("Dictate");
    expect(html).toContain("Bullet 1");
    expect(html).toContain("/left");
    expect(html).not.toContain("#e5484d");
    expect(html).not.toContain("#d97706");
  });

  it("ChallengePlayModal renders dictation controls alongside TimerRing when open", () => {
    const deadlineAt = new Date(Date.now() + 90_000).toISOString();
    const html = renderToStaticMarkup(
      React.createElement(ChallengePlayModal, {
        groupId: "grp-1",
        challengeTitle: "Midterm Sprint",
        attempt: {
          attemptId: "c-att-1",
          challengeId: "chal-1",
          questionText: "List three properties of ACID transactions.",
          mode: "3_bullets",
          intensity: "standard",
          bulletCount: 3,
          minBulletLength: 15,
          timeLimitSeconds: 120,
          startedAt: new Date().toISOString(),
          deadlineAt,
          tabSwitchNotice: "Tab switching is detectable during an attempt, not preventable.",
        },
        isOpen: true,
        onClose: vi.fn(),
        onSubmitted: vi.fn(),
      })
    );

    expect(html).toContain('role="timer"');
    expect(html).toContain("Challenge time left");
    expect(html).toContain("Dictate");
    expect(html).toContain("Bullet 1");
    expect(html).not.toContain("#e5484d");
    expect(html).not.toContain("#d97706");
  });

  it("BulletGamePanel renders Typed / Voice (+15% time) toggle and Allow Mic button", () => {
    const html = renderToStaticMarkup(
      React.createElement(BulletGamePanel, {
        groupId: "grp-1",
        isCreator: true,
        currentUserId: "user-1",
        initialRubrics: [],
      })
    );

    expect(html).toContain("Typed");
    expect(html).toContain("Voice (+15% time)");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Allow Mic");
    expect(html).not.toContain("#e5484d");
    expect(html).not.toContain("#d97706");
  });

  it("AcronymGamePanel renders Allow Mic preflight button in deck setup view", () => {
    const html = renderToStaticMarkup(
      React.createElement(AcronymGamePanel, {
        groupId: "grp-1",
        isCreator: true,
        currentUserId: "user-1",
        initialPairs: [],
      })
    );

    expect(html).toContain("Allow Mic");
    expect(html).not.toContain("#e5484d");
    expect(html).not.toContain("#d97706");
  });
});
