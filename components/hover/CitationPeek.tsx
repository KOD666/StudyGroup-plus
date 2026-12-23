"use client";

import React, { useId, useState } from "react";
import Link from "next/link";

interface CitationPeekProps {
  href: string;
  title: string;
  section?: string;
  pageLabel?: string | null;
  children: React.ReactNode;
}

/** Citation link with a source card. On touch the first tap peeks, the second opens. */
export function CitationPeek({ href, title, section, pageLabel, children }: CitationPeekProps) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <span className="sg-peek-wrap">
      <Link
        href={href}
        aria-describedby={id}
        data-open={open}
        className="sg-peek-link inline-flex rounded-[var(--radius-button)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-focus)]"
        onClick={(e) => {
          if (!open && window.matchMedia("(hover: none)").matches) {
            e.preventDefault();
            e.currentTarget.focus();
            setOpen(true);
          }
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      >
        {children}
      </Link>
      <span role="tooltip" id={id} className="sg-peek">
        <span className="font-serif text-sm">{title}</span>
        {section && <span className="sg-peek-mark">{section}</span>}
        {pageLabel && <span className="font-mono text-[0.6875rem] text-[var(--text-secondary)]">{pageLabel}</span>}
      </span>
    </span>
  );
}
