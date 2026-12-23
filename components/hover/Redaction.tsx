"use client";

import React, { useState } from "react";

/** Saved answer under an ink strip: hover, focus or tap to reveal. */
export function Redaction({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <button
      type="button"
      className="sg-redact"
      data-open={open}
      aria-pressed={open}
      aria-label={open ? undefined : "Reveal saved answer"}
      onClick={() => setOpen((v) => !v)}
    >
      <span>{children}</span>
      <i aria-hidden="true">Answer hidden</i>
    </button>
  );
}
