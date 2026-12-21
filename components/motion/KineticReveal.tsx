"use client";

import React from "react";

interface KineticRevealProps {
  text: string;
  as?: "span" | "h1" | "h2" | "h3" | "p" | "div";
  className?: string;
  delay?: number;
}

/**
 * Word-by-word Mask Reveal Component:
 * Uses CSS keyframes so the headline never renders stuck at opacity: 0 before hydration.
 */
export function KineticReveal({
  text,
  as = "span",
  className = "",
  delay = 0,
}: KineticRevealProps) {
  const words = text.split(" ");
  const Tag = as;

  return (
    <Tag className={`inline-flex flex-wrap gap-x-[0.26em] ${className}`}>
      {words.map((word, i) => (
        <span key={i} className="inline-block overflow-hidden py-0.5">
          <span
            style={{
              animationDelay: `${Math.round((delay + i * 0.045) * 1000)}ms`,
            }}
            className="sg-rise-in inline-block"
          >
            {word}
          </span>
        </span>
      ))}
    </Tag>
  );
}
