"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { MIN_PASS_DISCLAIMER } from "@/lib/exam-prep/blueprint/constants";
import { computeMinimumPassTopics } from "@/lib/exam-prep/blueprint/min-pass";
import type { RankedTopicSummary } from "./types";

export interface MinPassCalculatorProps {
  rankedTopics: RankedTopicSummary[];
  initialPassMark?: number | null;
}

const DEFAULT_PASS_MARK = 40;

export function MinPassCalculator({
  rankedTopics,
  initialPassMark,
}: MinPassCalculatorProps) {
  const resolvedDefault =
    typeof initialPassMark === "number" && initialPassMark >= 0
      ? initialPassMark
      : DEFAULT_PASS_MARK;

  const [passMarkInput, setPassMarkInput] = useState<string>(
    String(resolvedDefault)
  );

  useEffect(() => {
    setPassMarkInput(String(resolvedDefault));
  }, [resolvedDefault]);

  const numericPassMark = useMemo(() => {
    if (!passMarkInput.trim()) return 0;
    const parsed = Number(passMarkInput);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [passMarkInput]);

  const plan = useMemo(
    () => computeMinimumPassTopics(rankedTopics, numericPassMark),
    [rankedTopics, numericPassMark]
  );

  return (
    <Card interactive={false}>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-normal text-[var(--text-primary)] tracking-[var(--tracking-display)]">
            Minimum Pass Mark Coverage
          </h3>
          <p className="font-mono text-xs text-[var(--text-secondary)] tracking-[0.02em] mt-0.5">
            {MIN_PASS_DISCLAIMER}
          </p>
        </div>
        <Badge variant="subtle">{MIN_PASS_DISCLAIMER}</Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
          <div className="sm:col-span-4">
            <Input
              label="Target Pass Mark"
              type="number"
              min={0}
              step={1}
              value={passMarkInput}
              onChange={(e) => setPassMarkInput(e.target.value)}
              placeholder="Pass mark"
            />
          </div>

          <div className="sm:col-span-8 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
                Observed Average Sum
              </div>
              <div className="font-mono text-sm text-[var(--text-primary)] mt-0.5 tracking-[0.02em]">
                {plan.accumulatedObservedMarks} observed avg marks ·{" "}
                {plan.topics.length}{" "}
                {plan.topics.length === 1 ? "topic" : "topics"}
              </div>
            </div>
            <Badge variant={plan.reachedPassMark ? "neutral" : "outline"}>
              {plan.passMark <= 0
                ? "Enter pass mark above 0"
                : plan.reachedPassMark
                  ? "Target reached in observed averages"
                  : "Below target in available papers"}
            </Badge>
          </div>
        </div>

        {plan.topics.length === 0 ? (
          <p
            role="status"
            className="font-sans text-sm text-[var(--text-secondary)] py-3 border-t border-[var(--border-hairline)]"
          >
            {rankedTopics.length === 0
              ? "Add at least one past paper to calculate topic coverage."
              : "Enter a pass mark greater than 0 to list ranked topics."}
          </p>
        ) : (
          <ol className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
            {plan.topics.map((topic, index) => (
              <li
                key={topic.topic}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
              >
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-xs text-[var(--text-secondary)] tracking-[0.02em]">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="font-sans text-sm font-medium text-[var(--text-primary)]">
                    {topic.topic}
                  </span>
                  <span className="font-sans text-xs text-[var(--text-secondary)]">
                    asked in {topic.papersAskedIn} of the last{" "}
                    {topic.totalPapers}{" "}
                    {topic.totalPapers === 1 ? "paper" : "papers"}
                  </span>
                </div>

                <div className="font-mono text-xs text-[var(--text-primary)] tracking-[0.02em] sm:text-right">
                  {topic.averageMarks} avg marks / paper ({topic.totalMarks}{" "}
                  marks across papers)
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
