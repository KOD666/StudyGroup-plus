"use client";

import React from "react";
import { QuestionItem } from "./types";

interface QuizPlayerQuestionProps {
  question: QuestionItem;
  questionIndex: number;
  totalQuestions: number;
  answeredCount: number;
  selectedOption?: number;
  revealFeedback?: boolean;
  onSelectOption: (questionId: string, optionIndex: number) => void;
}

export function QuizPlayerQuestion({
  question,
  questionIndex,
  totalQuestions,
  answeredCount,
  selectedOption,
  revealFeedback = false,
  onSelectOption,
}: QuizPlayerQuestionProps) {
  const hasAnswerKey =
    revealFeedback && typeof question.correctOption === "number";
  const hasPicked = selectedOption !== undefined;
  const isRevealed = hasAnswerKey && hasPicked;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between font-mono text-xs text-[var(--text-secondary)]">
        <span className="tabular-nums">
          Question {questionIndex + 1} of {totalQuestions}
        </span>
        <span className="tabular-nums">{answeredCount} answered</span>
      </div>

      <h3 className="font-serif text-lg sm:text-xl font-normal text-[var(--text-primary)] leading-snug">
        {question.prompt}
      </h3>

      <div className="space-y-2.5 pt-2">
        {question.options.map((opt, optIdx) => {
          const isSelected = selectedOption === optIdx;
          const isCorrectOption = isRevealed && question.correctOption === optIdx;
          const isWrongPick =
            isRevealed && isSelected && question.correctOption !== optIdx;

          const stateClass = isRevealed
            ? isCorrectOption
              ? "outline-2 -outline-offset-1 outline-[var(--text-primary)] border-transparent bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
              : isWrongPick
                ? "border-dashed border-[var(--border-focus)] bg-[var(--bg-inset)] text-[var(--text-primary)] sg-quiz-shake"
                : "border-[var(--border-hairline)] bg-[var(--bg-inset)]/40 text-[var(--text-secondary)] opacity-45"
            : isSelected
              ? "outline-2 -outline-offset-1 outline-[var(--text-primary)] border-transparent bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium"
              : "bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-hover)] hover:translate-x-0.5 active:scale-[0.985]";

          const showCheck = isCorrectOption || (!isRevealed && isSelected);
          const showCross = isWrongPick;

          return (
            <button
              key={optIdx}
              type="button"
              disabled={isRevealed}
              aria-pressed={isSelected}
              onClick={() => onSelectOption(question.id, optIdx)}
              className={`w-full grid grid-cols-[1.75rem_minmax(0,1fr)_1.25rem] gap-3 items-center p-3.5 rounded-[var(--radius-button)] border text-left text-xs sm:text-sm font-sans transition-[border-color,opacity,transform,background-color] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] cursor-pointer disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] ${stateClass}`}
            >
              <span
                className={`w-7 h-7 rounded-[4px] flex items-center justify-center font-mono text-xs border transition-colors ${
                  isCorrectOption || (!isRevealed && isSelected)
                    ? "border-transparent bg-[var(--invert-bg)] text-[var(--invert-text)] font-semibold"
                    : "border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--text-secondary)]"
                }`}
              >
                {String.fromCharCode(65 + optIdx)}
              </span>

              <span className="min-w-0 leading-snug">{opt}</span>

              <span
                className={`w-5 h-5 flex items-center justify-center transition-opacity ${
                  showCheck || showCross ? "opacity-100 sg-check-draw" : "opacity-0"
                }`}
                aria-hidden="true"
              >
                {showCross ? (
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path className="sg-check-path" d="M6 6l12 12M18 6L6 18" />
                  </svg>
                ) : (
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path className="sg-check-path" d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {isRevealed && (
        <div
          aria-live="polite"
          className="sg-rise-in border-l-2 border-[var(--border-focus)] pl-3 py-0.5 text-xs text-[var(--text-secondary)] space-y-1"
        >
          <p className="font-mono text-[0.6875rem] text-[var(--text-primary)]">
            {selectedOption === question.correctOption
              ? "Correct."
              : "Not quite — the right answer is outlined."}
          </p>
          {question.explanation && <p>{question.explanation}</p>}
        </div>
      )}
    </div>
  );
}
