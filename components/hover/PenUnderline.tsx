import React from "react";

/** Hand-drawn line that follows the hover or focus of the nearest link or button. */
export function PenUnderline({ children }: { children: React.ReactNode }) {
  return (
    <span className="sg-pen">
      {children}
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
        <path d="M2 6C24 2 46 9 68 5S92 4 98 6" />
      </svg>
    </span>
  );
}
