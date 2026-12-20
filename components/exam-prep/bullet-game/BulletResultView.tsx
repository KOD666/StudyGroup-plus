"use client";

import React from "react";
import { Check, Minus } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import type { BulletAttemptSubmitResponse } from "./types";

export interface BulletResultViewProps {
  questionText: string;
  result: BulletAttemptSubmitResponse;
  onDone: () => void;
}

export function BulletResultView({
  questionText,
  result,
  onDone,
}: BulletResultViewProps) {
  const hitCount = result.gradedPoints.filter((p) => p.hit).length;

  return (
    <div className="space-y-5">
      <Card interactive={false}>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
              Graded Result
            </p>
            <h3 className="font-serif text-xl font-normal text-[var(--text-primary)]">
              {result.score} / {result.maxMarks} marks
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              left the tab {result.tabSwitchCount} times
            </Badge>
            <Badge variant="subtle">
              {result.provider} · {result.model}
            </Badge>
            <Badge variant="neutral">
              {hitCount} / {result.gradedPoints.length} points hit
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
              Question
            </p>
            <p className="font-sans text-sm text-[var(--text-primary)] leading-relaxed">
              {questionText}
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
              Rubric Breakdown
            </p>
            <ul className="space-y-2">
              {result.gradedPoints.map((point) => (
                <li
                  key={point.pointId}
                  className="p-3.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="mt-0.5 shrink-0 text-[var(--text-primary)]">
                        {point.hit ? (
                          <Check className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Minus
                            className="w-4 h-4 text-[var(--text-secondary)]"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="font-sans text-sm text-[var(--text-primary)]">
                        {point.text}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant={point.hit ? "neutral" : "outline"}>
                        {point.hit ? "Hit" : "Miss"}
                      </Badge>
                      <Badge variant="subtle">
                        {point.hit ? point.weight : 0}/{point.weight}m
                      </Badge>
                    </div>
                  </div>
                  <p className="font-mono text-xs text-[var(--text-secondary)] pl-6">
                    {point.hit && point.quote
                      ? `Quote: "${point.quote}"`
                      : "No matching verbatim quote found in your bullets."}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {result.sampleAnswer && (
            <div className="space-y-1.5">
              <p className="font-mono text-xs uppercase tracking-[0.02em] text-[var(--text-secondary)]">
                Model Sample Answer
              </p>
              <div className="p-3.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] font-sans text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {result.sampleAnswer}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span className="font-mono text-xs text-[var(--text-secondary)]">
              {result.tabSwitchNotice}
            </span>
            <Button variant="primary" size="sm" onClick={onDone}>
              Back to Rubrics
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
