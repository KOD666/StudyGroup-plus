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

vi.mock("@/components/theme/ThemeProvider", () => ({
  useTheme: () => ({
    theme: "light",
    resolvedTheme: "light",
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRowSkeleton, TableRowsSkeleton } from "@/components/ui/Skeleton";
import { TimerRing } from "@/components/ui/TimerRing";
import { QuizPlayerQuestion } from "@/components/quiz/QuizPlayerQuestion";
import { QuizPlayerResults } from "@/components/quiz/QuizPlayerResults";
import { CommandPalette } from "@/components/layout/CommandPalette";

describe("StudyGroup+ UI Enhancements", () => {
  it("Button renders confirm-morph slots without transition-all", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Button,
        { status: "done", doneLabel: "Copied" },
        "Copy code"
      )
    );

    expect(html).not.toContain("transition-all");
    expect(html).toContain('data-status="done"');
    expect(html).toContain("Copy code");
    expect(html).toContain("Copied");
    expect(html).toContain("sg-check-path");
  });

  it("EmptyState renders four ruled lines and staggered text", () => {
    const html = renderToStaticMarkup(
      React.createElement(EmptyState, {
        title: "Nothing scheduled",
        description: "Plan a session for your group.",
      })
    );

    const lineMatches = html.match(/sg-ruled-line/g) ?? [];
    expect(lineMatches).toHaveLength(4);
    expect(html).toContain("Nothing scheduled");
    expect(html).toContain("Plan a session for your group.");
  });

  it("Skeleton components render accessible busy containers", () => {
    const listHtml = renderToStaticMarkup(
      React.createElement(ListRowSkeleton, { rows: 3, label: "Loading rows" })
    );
    const tableHtml = renderToStaticMarkup(
      React.createElement(TableRowsSkeleton, {
        rows: 2,
        columns: 4,
        label: "Loading table",
      })
    );

    expect(listHtml).toContain('aria-busy="true"');
    expect(listHtml).toContain("skeleton-shimmer");
    expect(tableHtml).toContain('aria-label="Loading table"');
  });

  it("TimerRing renders monochrome SVG countdown ring", () => {
    const html = renderToStaticMarkup(
      React.createElement(TimerRing, {
        remainingSeconds: 9,
        totalSeconds: 60,
        label: "Contest timer",
      })
    );

    expect(html).toContain('role="timer"');
    expect(html).toContain("9s");
    expect(html).not.toContain("#d97706");
    expect(html).not.toContain("#e5484d");
  });

  it("QuizPlayerQuestion differentiates right and wrong options by shape and explanation", () => {
    const html = renderToStaticMarkup(
      React.createElement(QuizPlayerQuestion, {
        question: {
          id: "q1",
          orderNum: 1,
          prompt: "Which receptor is blocked by APV?",
          options: ["AMPA", "NMDA", "GABA-A"],
          correctOption: 1,
          explanation: "APV selectively blocks NMDA receptors.",
        },
        questionIndex: 0,
        totalQuestions: 2,
        answeredCount: 1,
        selectedOption: 0,
        revealFeedback: true,
        onSelectOption: vi.fn(),
      })
    );

    expect(html).toContain("sg-quiz-shake");
    expect(html).toContain("Not quite");
    expect(html).toContain("APV selectively blocks NMDA receptors.");
    expect(html).not.toContain("#d97706");
    expect(html).not.toContain("#e5484d");
  });

  it("QuizPlayerResults renders animated dial, hatched missed ticks, and stamp", () => {
    const html = renderToStaticMarkup(
      React.createElement(QuizPlayerResults, {
        mode: "practice",
        title: "Synaptic mechanisms",
        score: 2,
        totalQuestions: 3,
        totalSeconds: 45,
        results: [
          {
            id: "q1",
            orderNum: 1,
            prompt: "Q1",
            options: ["A", "B"],
            chosenOption: 0,
            correctOption: 0,
            isCorrect: true,
          },
          {
            id: "q2",
            orderNum: 2,
            prompt: "Q2",
            options: ["A", "B"],
            chosenOption: 1,
            correctOption: 0,
            isCorrect: false,
          },
          {
            id: "q3",
            orderNum: 3,
            prompt: "Q3",
            options: ["A", "B"],
            chosenOption: 0,
            correctOption: 0,
            isCorrect: true,
          },
        ],
        onClose: vi.fn(),
      })
    );

    expect(html).toContain("sg-dial-fg");
    expect(html).toContain("sg-hatched");
    expect(html).toContain("sg-stamp-in");
    expect(html).not.toContain("#d97706");
    expect(html).not.toContain("#e5484d");
  });

  it("CommandPalette renders combobox dialog with grouped actions when open", () => {
    const html = renderToStaticMarkup(
      React.createElement(CommandPalette, {
        isOpen: true,
        onClose: vi.fn(),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Jump to");
    expect(html).toContain("Actions");
    expect(html).toContain("Switch theme");
  });
});
