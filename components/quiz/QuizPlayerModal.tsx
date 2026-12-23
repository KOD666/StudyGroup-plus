"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TimerRing } from "@/components/ui/TimerRing";
import { toast } from "@/components/ui/Toaster";
import { QuestionItem } from "./types";
import { QuizPlayerResults, QuestionResultItem } from "./QuizPlayerResults";
import { QuizPlayerQuestion } from "./QuizPlayerQuestion";

interface QuizPlayerModalProps {
  groupId: string;
  attemptId: string;
  title: string;
  mode: "practice" | "contest";
  deadline?: string | null;
  questions: QuestionItem[];
  initialAnswers?: Record<string, number>;
  isOpen: boolean;
  onClose: () => void;
  onFinish?: () => void;
}

export function QuizPlayerModal({
  groupId,
  attemptId,
  title,
  mode,
  deadline,
  questions,
  initialAnswers = {},
  isOpen,
  onClose,
  onFinish,
}: QuizPlayerModalProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(initialAnswers);
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number | null>(null);
  const totalContestSecondsRef = useRef<number>(600);
  const autoSubmittedRef = useRef(false);
  const shouldReduceMotion = useReducedMotion();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRetryingSave, setIsRetryingSave] = useState(false);
  const [saveError, setSaveError] = useState<{
    questionId: string;
    chosenOption: number;
    message: string;
  } | null>(null);
  const [submissionData, setSubmissionData] = useState<{
    score: number;
    totalQuestions: number;
    totalSeconds: number;
    message?: string;
    results?: QuestionResultItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const persistAnswer = useCallback(
    async (questionId: string, optIdx: number) => {
      const res = await fetch(
        `/api/groups/${groupId}/quizzes/attempts/${attemptId}/answer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questionId, chosenOption: optIdx }),
        }
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Could not save your answer."
        );
      }
    },
    [groupId, attemptId]
  );

  const handleSelectOption = useCallback(
    async (questionId: string, optIdx: number) => {
      if (isSubmitting || submissionData) return;

      // Optimistic local state update
      setAnswers((prev) => ({ ...prev, [questionId]: optIdx }));
      setSaveError(null);

      // Background autosave to server
      try {
        await persistAnswer(questionId, optIdx);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Could not save your answer.";
        setSaveError({ questionId, chosenOption: optIdx, message });
        toast.error("Answer not saved", message);
      }
    },
    [isSubmitting, submissionData, persistAnswer]
  );

  const handleRetrySave = useCallback(async () => {
    if (!saveError || isRetryingSave) return;
    setIsRetryingSave(true);
    try {
      await persistAnswer(saveError.questionId, saveError.chosenOption);
      setSaveError(null);
      toast.success("Answer saved");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not save your answer.";
      setSaveError((prev) => (prev ? { ...prev, message } : null));
      toast.error("Retry failed", message);
    } finally {
      setIsRetryingSave(false);
    }
  }, [saveError, isRetryingSave, persistAnswer]);

  const handleSubmit = useCallback(async () => {
    if (isSubmitting || submissionData) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/groups/${groupId}/quizzes/attempts/${attemptId}/submit`,
        {
          method: "POST",
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit attempt");
      }

      setSaveError(null);
      setSubmissionData({
        score: data.score,
        totalQuestions: data.totalQuestions || questions.length,
        totalSeconds: data.totalSeconds || 0,
        message: data.message,
        results: data.results,
      });

      if (onFinish) onFinish();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Error submitting quiz";
      setError(message);
      toast.error("Submission failed", message);
    } finally {
      setIsSubmitting(false);
    }
  }, [groupId, attemptId, questions.length, isSubmitting, submissionData, onFinish]);

  // Countdown timer for contest mode
  useEffect(() => {
    if (!isOpen || !deadline || mode !== "contest" || submissionData) return;

    const deadlineMs = new Date(deadline).getTime();
    const initialDiff = Math.max(1, Math.floor((deadlineMs - Date.now()) / 1000));
    totalContestSecondsRef.current = initialDiff;
    const updateCountdown = () => {
      const diff = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setTimeLeftSeconds(diff);
      if (diff <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit();
      }
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, [isOpen, deadline, mode, submissionData, handleSubmit]);

  // Escape key closes modal when not submitting
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const currentQuestion = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;
  const progressFraction =
    questions.length > 0 ? (currentIndex + 1) / questions.length : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          key="quiz-player-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quiz-player-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0.1 : 0.2 }}
            className="absolute inset-0 bg-[rgba(10,10,10,0.6)] backdrop-blur-xs"
          />

          <motion.div
            initial={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }
            }
            transition={{
              duration: shouldReduceMotion ? 0.15 : 0.4,
              ease: [0.16, 1, 0.3, 1],
            }}
            data-lenis-prevent
            className="relative z-10 w-full max-w-2xl max-h-[90vh] flex flex-col bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded-[var(--radius-modal)] text-[var(--text-primary)] overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="min-w-0">
                  <span className="font-mono text-[0.6875rem] uppercase tracking-wider text-[var(--text-secondary)]">
                    {mode === "contest" ? "Contest Window" : "Solo Practice"}
                  </span>
                  <h2
                    id="quiz-player-title"
                    className="font-serif text-lg sm:text-xl font-normal truncate max-w-md"
                  >
                    {title}
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {mode === "contest" && timeLeftSeconds !== null && (
                  <TimerRing
                    remainingSeconds={timeLeftSeconds}
                    totalSeconds={totalContestSecondsRef.current}
                    label="Contest time left"
                  />
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close quiz"
                  className="p-1.5 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-inset)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Progress bar (scaled hairline, never width) */}
            {!submissionData && questions.length > 0 && (
              <div className="w-full bg-[var(--border-hairline)] h-[2px] overflow-hidden">
                <div
                  className="h-full bg-[var(--text-primary)] origin-left transition-transform duration-300 ease-[var(--ease-out-quart)]"
                  style={{ transform: `scaleX(${progressFraction})` }}
                />
              </div>
            )}

            {/* If completed, display score & results */}
            {submissionData ? (
              <QuizPlayerResults
                mode={mode}
                title={title}
                score={submissionData.score}
                totalQuestions={submissionData.totalQuestions}
                totalSeconds={submissionData.totalSeconds}
                message={submissionData.message}
                results={submissionData.results}
                onClose={onClose}
              />
            ) : questions.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No questions in this quiz"
                  description="This attempt does not contain any questions yet. Close this dialog and try another set."
                  action={
                    <Button variant="secondary" size="sm" onClick={onClose}>
                      Close
                    </Button>
                  }
                />
              </div>
            ) : (
              /* Active Question View */
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-dashed border-[var(--border-focus)] text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
                      <span>{error}</span>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      isLoading={isSubmitting}
                      icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => void handleSubmit()}
                    >
                      Retry Submit
                    </Button>
                  </div>
                )}

                {saveError && (
                  <div
                    role="alert"
                    className="p-3 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-dashed border-[var(--border-focus)] text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
                      <span>{saveError.message}</span>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      isLoading={isRetryingSave}
                      icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                      onClick={() => void handleRetrySave()}
                    >
                      Retry Save
                    </Button>
                  </div>
                )}

                {currentQuestion ? (
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentQuestion.id}
                      initial={
                        shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      exit={
                        shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }
                      }
                      transition={{
                        duration: shouldReduceMotion ? 0.1 : 0.2,
                        ease: [0.25, 1, 0.5, 1],
                      }}
                    >
                      <QuizPlayerQuestion
                        question={currentQuestion}
                        questionIndex={currentIndex}
                        totalQuestions={questions.length}
                        answeredCount={answeredCount}
                        selectedOption={answers[currentQuestion.id]}
                        revealFeedback={mode === "practice"}
                        onSelectOption={handleSelectOption}
                      />
                    </motion.div>
                  </AnimatePresence>
                ) : null}

                {/* Navigation & Submit footer */}
                <div className="flex items-center justify-between pt-4 border-t border-[var(--border-hairline)]">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                    icon={<ChevronLeft className="w-3.5 h-3.5" />}
                  >
                    Previous
                  </Button>

                  <div className="flex items-center gap-2">
                    {currentIndex < questions.length - 1 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setCurrentIndex((prev) =>
                            Math.min(questions.length - 1, prev + 1)
                          )
                        }
                        icon={<ChevronRight className="w-3.5 h-3.5" />}
                      >
                        Next
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={isSubmitting}
                        onClick={() => void handleSubmit()}
                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      >
                        Submit Answers
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
