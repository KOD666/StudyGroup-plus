"use client";

import React from "react";

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

const RULE_WIDTHS = ["w-full", "w-[82%]", "w-[64%]", "w-[40%]"];

/**
 * Editorial ruled-line empty state (Enhancement 06).
 * Ruled lines scale in from the left 90ms apart; text follows at 360ms.
 */
export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={`${
        compact
          ? "py-4 px-1"
          : "p-6 sm:p-8 rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]"
      } ${className}`}
    >
      <div
        className={`grid ${compact ? "gap-2.5 mb-4" : "gap-3.5 my-3 mb-6"}`}
        aria-hidden="true"
      >
        {RULE_WIDTHS.map((widthClass, idx) => (
          <span
            key={idx}
            style={{ "--sg-i": idx } as React.CSSProperties}
            className={`sg-ruled-line block h-px bg-[var(--border-hover)] ${widthClass}`}
          />
        ))}
      </div>

      <div className="sg-empty-txt">
        <h4
          style={{ "--sg-i": 0 } as React.CSSProperties}
          className={`font-serif font-normal text-[var(--text-primary)] ${
            compact ? "text-base" : "text-xl sm:text-2xl"
          }`}
        >
          {title}
        </h4>
        {description && (
          <p
            style={{ "--sg-i": 1 } as React.CSSProperties}
            className={`font-sans text-[var(--text-secondary)] max-w-[40ch] leading-relaxed ${
              compact ? "text-xs mt-1" : "text-xs sm:text-sm mt-1.5"
            }`}
          >
            {description}
          </p>
        )}
        {action && (
          <div
            style={{ "--sg-i": 2 } as React.CSSProperties}
            className={compact ? "mt-3" : "mt-5 flex flex-wrap items-center gap-2.5"}
          >
            {action}
          </div>
        )}
      </div>
    </div>
  );
}
