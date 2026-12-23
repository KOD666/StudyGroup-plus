"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

export interface QuestionResultItem {
  id: string;
  orderNum: number;
  prompt: string;
  options: string[];
  chosenOption: number | null;
  correctOption: number;
  isCorrect: boolean;
  explanation?: string | null;
}

interface QuizPlayerResultsProps {
  mode: "practice" | "contest";
  title?: string;
  score: number;
  totalQuestions: number;
  totalSeconds: number;
  message?: string;
  results?: QuestionResultItem[];
  onClose: () => void;
}

const DIAL_CIRCUMFERENCE = 326.7;

export function QuizPlayerResults({
  mode,
  title,
  score,
  totalQuestions,
  totalSeconds,
  message,
  results,
  onClose,
}: QuizPlayerResultsProps) {
  const safeTotal = Math.max(1, totalQuestions);
  const percentage = Math.round((score / safeTotal) * 100);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const dialOffset = DIAL_CIRCUMFERENCE * (1 - Math.min(score, safeTotal) / safeTotal);

  const [displayScore, setDisplayScore] = useState(0);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (shouldReduceMotion) {
      setDisplayScore(score);
      return;
    }

    let rafId = 0;
    const t0 = performance.now() + 150;
    const dur = 1100;

    const step = (t: number) => {
      const p = Math.min(Math.max((t - t0) / dur, 0), 1);
      const eased = 1 - Math.pow(1 - p, 4);
      setDisplayScore(Math.round(eased * score));
      if (p < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [score, shouldReduceMotion]);

  const tickStates =
    results && results.length > 0
      ? results.map((r) => r.isCorrect)
      : Array.from({ length: totalQuestions }, (_, i) => i < score);

  const stampLabel =
    mode === "contest" && (!results || results.length === 0)
      ? "Submitted"
      : percentage >= 70
        ? "Passed"
        : "Reviewed";

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      {/* Animated Dial + Tick Grid + Stamp Card */}
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: shouldReduceMotion ? 0.1 : 0.35,
          ease: [0.16, 1, 0.3, 1],
        }}
        className="p-5 sm:p-6 bg-[var(--bg-inset)]/60 rounded-[var(--radius-card)] border border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-6 items-center"
      >
        <div className="relative w-[7.5rem] h-[7.5rem] mx-auto sm:mx-0">
          <svg
            viewBox="0 0 120 120"
            className="w-full h-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="60"
              cy="60"
              r="52"
              fill="none"
              stroke="var(--border-hairline)"
              strokeWidth="3"
            />
            <circle
              cx="60"
              cy="60"
              r="52"
              fill="none"
              stroke="var(--text-primary)"
              strokeWidth="3"
              strokeLinecap="round"
              style={{ "--sg-dial-off": dialOffset } as React.CSSProperties}
              className="sg-dial-fg"
            />
          </svg>
          <div className="absolute inset-0 grid place-content-center text-center">
            <b className="font-serif font-normal text-4xl leading-none tabular-nums text-[var(--text-primary)]">
              {displayScore}
            </b>
            <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)] mt-1">
              of {totalQuestions}
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <h3 className="font-serif text-2xl font-normal text-[var(--text-primary)]">
            {title ||
              (mode === "contest"
                ? "Contest Finished"
                : percentage >= 70
                  ? "Well done"
                  : "Practice Complete")}
          </h3>
          <p className="font-mono text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            {percentage}% • Time: {minutes > 0 ? `${minutes}m ` : ""}
            {seconds}s
          </p>

          {tickStates.length > 0 && (
            <div
              className="grid grid-cols-10 gap-1 mt-3.5 max-w-xs"
              aria-label="Right and missed answers"
            >
              {tickStates.map((ok, idx) => (
                <span
                  key={idx}
                  style={{ "--sg-i": idx } as React.CSSProperties}
                  className={`sg-result-tick h-5 rounded-[3px] border ${
                    ok
                      ? "bg-[var(--text-primary)] border-transparent"
                      : "sg-hatched border-[var(--border-hairline)]"
                  }`}
                />
              ))}
            </div>
          )}

          <div className="mt-3.5 flex flex-wrap items-center gap-3">
            <span className="sg-stamp-in inline-block font-serif text-base px-3 py-0.5 border-2 border-[var(--text-primary)] rounded-[4px] text-[var(--text-primary)]">
              {stampLabel}
            </span>
            {message && (
              <p className="font-sans text-xs text-[var(--text-secondary)]">
                {message}
              </p>
            )}
          </div>
        </div>
      </motion.div>

      {/* Question by question results (Practice mode or post-contest window) */}
      {results && results.length > 0 ? (
        <div className="space-y-4">
          <h4 className="font-mono text-xs uppercase tracking-wider text-[var(--text-secondary)]">
            Detailed Review
          </h4>

          {results.map((q) => (
            <div
              key={q.id}
              className={`p-4 rounded-[var(--radius-card)] border text-xs space-y-3 ${
                q.isCorrect
                  ? "bg-[var(--bg-inset)]/40 border-[var(--border-hairline)]"
                  : "bg-[var(--bg-inset)]/60 border-dashed border-[var(--border-focus)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-[var(--text-primary)]">
                  {q.orderNum}. {q.prompt}
                </span>
                {q.isCorrect ? (
                  <Check className="w-4 h-4 text-[var(--text-primary)] shrink-0" aria-label="Correct" />
                ) : (
                  <X className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-label="Incorrect" />
                )}
              </div>

              <div className="space-y-1.5 pl-2">
                {q.options.map((opt, optIdx) => {
                  const isUserPick = q.chosenOption === optIdx;
                  const isRealCorrect = q.correctOption === optIdx;

                  let optClass = "text-[var(--text-secondary)]";
                  if (isRealCorrect) {
                    optClass = "text-[var(--text-primary)] font-semibold";
                  } else if (isUserPick) {
                    optClass = "text-[var(--text-secondary)] line-through";
                  }

                  return (
                    <div
                      key={optIdx}
                      className={`flex items-center gap-2 ${optClass}`}
                    >
                      <span className="font-mono w-4">
                        {String.fromCharCode(65 + optIdx)}.
                      </span>
                      <span>{opt}</span>
                      {isRealCorrect && (
                        <span className="text-[0.625rem] font-mono px-1.5 py-0.5 rounded bg-[var(--invert-bg)] text-[var(--invert-text)]">
                          Correct
                        </span>
                      )}
                      {isUserPick && !isRealCorrect && (
                        <span className="text-[0.625rem] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-dashed border-[var(--border-focus)] text-[var(--text-secondary)]">
                          Your Answer
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {q.explanation && (
                <div className="border-l-2 border-[var(--border-focus)] pl-3 py-0.5 text-[0.6875rem] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)] block mb-0.5">
                    Explanation
                  </span>
                  {q.explanation}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : !message && mode === "practice" ? (
        <EmptyState
          compact
          title="No question breakdown available"
          description="Your score was recorded, though individual question explanations were not returned for this attempt."
        />
      ) : null}

      <div className="flex justify-end pt-4 border-t border-[var(--border-hairline)]">
        <Button variant="primary" size="md" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
