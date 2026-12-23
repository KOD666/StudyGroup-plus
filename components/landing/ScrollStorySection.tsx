"use client";

import React, { useRef, useState } from "react";
import {
  motion,
  useScroll,
  useTransform,
  useMotionValueEvent,
  useReducedMotion,
} from "framer-motion";
import { BookOpen, Users, CheckSquare } from "lucide-react";

interface StoryStep {
  id: string;
  stepLabel: string;
  title: string;
  description: string;
  details: [string, string];
  icon: React.ComponentType<{ className?: string }>;
}

const STORY_STEPS: StoryStep[] = [
  {
    id: "gather-notes",
    stepLabel: "Step 1",
    title: "Gather notes",
    description:
      "Bring PDFs, lecture slides, and markdown readings into one group library that stays organized across the term.",
    details: [
      "Shared group library for every course file",
      "Persistent highlights and margin notes",
    ],
    icon: BookOpen,
  },
  {
    id: "study-together",
    stepLabel: "Step 2",
    title: "Study together",
    description:
      "Move from quiet solo reading to live voice and video without leaving your documents or pasting meeting links.",
    details: [
      "In-line audio and video room beside your readings",
      "Realtime discussion transcript saved to the lounge",
    ],
    icon: Users,
  },
  {
    id: "practice-verify",
    stepLabel: "Step 3",
    title: "Practice & verify",
    description:
      "Turn your own group materials into exam blueprints, timed bullet drills, and peer challenges right beside your notes.",
    details: [
      "Past-paper topic ranking from uploaded exams",
      "Self-graded recall and scheduled peer sprints",
    ],
    icon: CheckSquare,
  },
];

export function ScrollStorySection() {
  const sectionRef = useRef<HTMLElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [activeStep, setActiveStep] = useState(0);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });

  // Subtle chapter tone shift across surface tokens (pointer-events-none opacity layers)
  const insetLayerOpacity = useTransform(
    scrollYProgress,
    [0, 0.42, 0.55],
    [1, 0.35, 0]
  );
  const elevatedLayerOpacity = useTransform(
    scrollYProgress,
    [0.18, 0.5, 0.82],
    [0, 1, 0]
  );
  const primaryLayerOpacity = useTransform(
    scrollYProgress,
    [0.52, 0.9],
    [0, 1]
  );

  // Scrubbed editorial statement drift (transform only; always visible without JS)
  const headlineY = useTransform(scrollYProgress, [0, 0.5, 1], [0, -4, -8]);
  const statementRuleScale = useTransform(scrollYProgress, [0, 1], [0.22, 1]);

  // Non-text progress rail fills (--accent-warm)
  const railScale0 = useTransform(scrollYProgress, [0, 0.34], [0.35, 1]);
  const railScale1 = useTransform(scrollYProgress, [0.3, 0.67], [0, 1]);
  const railScale2 = useTransform(scrollYProgress, [0.64, 1], [0, 1]);
  const railScales = [railScale0, railScale1, railScale2];

  // Subtle vertical card settle (transform only; text always stays opacity 1 for AA contrast)
  const cardY0 = useTransform(scrollYProgress, [0, 0.33, 1], [0, -4, -4]);
  const cardY1 = useTransform(scrollYProgress, [0.2, 0.55, 1], [8, 0, -4]);
  const cardY2 = useTransform(scrollYProgress, [0.45, 0.85, 1], [12, 0, -2]);
  const cardYs = [cardY0, cardY1, cardY2];

  useMotionValueEvent(scrollYProgress, "change", (latest) => {
    const next = latest < 0.34 ? 0 : latest < 0.67 ? 1 : 2;
    setActiveStep((prev) => (prev === next ? prev : next));
  });

  const handleJumpToStep = (index: number) => {
    setActiveStep(index);
    const el = sectionRef.current;
    if (!el || typeof window === "undefined") return;

    const step = STORY_STEPS[index];
    if (!step) return;

    const isDesktopPinned = window.matchMedia("(min-width: 1024px)").matches;
    if (!isDesktopPinned || shouldReduceMotion) {
      const card = document.getElementById(`story-step-${step.id}`);
      card?.scrollIntoView({
        behavior: shouldReduceMotion ? "auto" : "smooth",
        block: "center",
      });
      return;
    }

    const rect = el.getBoundingClientRect();
    const scrollTop = window.scrollY + rect.top;
    const maxScroll = Math.max(0, el.offsetHeight - window.innerHeight);
    const fractions = [0.05, 0.5, 0.94];
    const targetFraction = fractions[index] ?? 0;
    window.scrollTo({
      top: scrollTop + maxScroll * targetFraction,
      behavior: "smooth",
    });
  };

  return (
    <section
      ref={sectionRef}
      id="session-story"
      aria-labelledby="session-story-heading"
      className={`relative overflow-x-clip border-t border-[var(--border-hairline)] bg-[var(--bg-inset)] ${
        shouldReduceMotion ? "" : "lg:min-h-[210vh]"
      }`}
    >
      {/* Chapter tone shift layers — non-interactive, opacity only */}
      {!shouldReduceMotion ? (
        <>
          <motion.div
            aria-hidden="true"
            style={{ opacity: insetLayerOpacity }}
            className="pointer-events-none absolute inset-0 bg-[var(--bg-inset)]"
          />
          <motion.div
            aria-hidden="true"
            style={{ opacity: elevatedLayerOpacity }}
            className="pointer-events-none absolute inset-0 bg-[var(--bg-elevated)]"
          />
          <motion.div
            aria-hidden="true"
            style={{ opacity: primaryLayerOpacity }}
            className="pointer-events-none absolute inset-0 bg-[var(--bg-primary)]"
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[var(--bg-elevated)]"
        />
      )}

      {/* Pinned desktop stage, calm natural stack on 390px phone */}
      <div
        className={`relative z-10 ${
          shouldReduceMotion
            ? "py-20 md:py-28"
            : "py-20 lg:py-16 lg:sticky lg:top-0 lg:min-h-[100svh] lg:flex lg:flex-col lg:justify-center"
        }`}
      >
        <div className="w-full max-w-[1600px] mx-auto px-6 sm:px-8 lg:px-10 xl:px-12">
          {/* Editorial scrubbed statement */}
          <motion.div
            style={shouldReduceMotion ? undefined : { y: headlineY }}
            className="max-w-3xl mb-10 lg:mb-12"
          >
            <p className="font-sans text-sm text-[var(--text-secondary)] mb-3">
              How a study session unfolds
            </p>
            <h2
              id="session-story-heading"
              className="font-serif text-[clamp(2rem,3.8vw,3.35rem)] leading-[1.08] font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)] [overflow-wrap:break-word]"
            >
              One room where reading, discussion, and recall stay connected.
            </h2>

            {/* Non-text warm accent rule scrubbed with scroll progress */}
            <div
              aria-hidden="true"
              className="mt-6 h-[2px] w-full max-w-md bg-[var(--border-hairline)] overflow-hidden"
            >
              <motion.div
                className="h-full w-full origin-left bg-[var(--accent-warm)]"
                style={
                  shouldReduceMotion
                    ? { transform: "scaleX(1)" }
                    : { scaleX: statementRuleScale }
                }
              />
            </div>
          </motion.div>

          {/* Accessible chapter progress rail */}
          <nav
            aria-label="Study session chapters"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8 lg:mb-10"
          >
            {STORY_STEPS.map((step, index) => {
              const isCurrent = activeStep === index;
              return (
                <button
                  key={step.id}
                  type="button"
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => handleJumpToStep(index)}
                  className={`group text-left py-2.5 px-3 rounded-[var(--radius-button)] border transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)] ${
                    isCurrent
                      ? "border-[var(--border-hover)] bg-[var(--bg-elevated)]/80"
                      : "border-[var(--border-hairline)] bg-transparent hover:border-[var(--border-hover)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-sans text-xs text-[var(--text-secondary)]">
                      {step.stepLabel}
                    </span>
                    <span className="font-sans text-xs font-medium text-[var(--text-primary)]">
                      {step.title}
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="h-[2px] w-full bg-[var(--border-hairline)] overflow-hidden"
                  >
                    <motion.div
                      className="h-full w-full origin-left bg-[var(--accent-warm)]"
                      style={
                        shouldReduceMotion
                          ? { transform: `scaleX(${index === 0 ? 1 : 0.35})` }
                          : { scaleX: railScales[index] }
                      }
                    />
                  </div>
                </button>
              );
            })}
          </nav>

          {/* 3-step story cards — always readable at scroll=0 and without JS */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-stretch">
            {STORY_STEPS.map((step, index) => {
              const Icon = step.icon;
              const isCurrent = activeStep === index;
              return (
                <motion.article
                  key={step.id}
                  id={`story-step-${step.id}`}
                  style={shouldReduceMotion ? undefined : { y: cardYs[index] }}
                  className={`relative flex flex-col justify-between rounded-[var(--radius-card)] border p-6 sm:p-7 bg-[var(--bg-primary)]/95 transition-colors duration-[var(--dur-base)] min-w-0 ${
                    isCurrent
                      ? "border-[var(--border-focus)]"
                      : "border-[var(--border-hairline)]"
                  }`}
                >
                  <div>
                    {/* Top non-text accent indicator bar */}
                    <div
                      aria-hidden="true"
                      className="h-[2px] w-full mb-6 bg-[var(--border-hairline)] overflow-hidden"
                    >
                      <motion.div
                        className="h-full w-full origin-left bg-[var(--accent-warm)]"
                        style={
                          shouldReduceMotion
                            ? { transform: "scaleX(1)" }
                            : { scaleX: railScales[index] }
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 mb-5">
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {step.stepLabel}
                      </span>
                      <Icon
                        className="w-5 h-5 text-[var(--text-primary)] shrink-0"
                        aria-hidden="true"
                      />
                    </div>

                    <h3 className="font-serif text-2xl sm:text-[1.75rem] leading-[1.15] font-normal text-[var(--text-primary)] mb-3">
                      {step.title}
                    </h3>

                    <p className="font-sans text-[0.9375rem] leading-[1.55] text-[var(--text-secondary)]">
                      {step.description}
                    </p>
                  </div>

                  <ul className="mt-7 pt-5 border-t border-[var(--border-hairline)] space-y-2.5">
                    {step.details.map((detail) => (
                      <li
                        key={detail}
                        className="flex items-start gap-2.5 font-sans text-xs leading-relaxed text-[var(--text-primary)]"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[var(--accent-warm)]"
                        />
                        <span>{detail}</span>
                      </li>
                    ))}
                  </ul>
                </motion.article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
