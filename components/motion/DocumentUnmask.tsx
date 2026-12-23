"use client";

import React, { useEffect, useRef } from "react";
import {
  animate,
  useInView,
  useReducedMotion,
} from "framer-motion";

export interface DocumentUnmaskProps {
  children: React.ReactNode;
  className?: string;
  mode?: "view" | "mount";
  direction?: "up" | "left" | "right";
  delay?: number;
  as?: "div" | "section" | "article";
}

const CLIP_START: Record<NonNullable<DocumentUnmaskProps["direction"]>, string> = {
  up: "inset(0% 0% 100% 0%)",
  left: "inset(0% 100% 0% 0%)",
  right: "inset(0% 0% 0% 100%)",
};

const CLIP_END = "inset(0% 0% 0% 0%)";

/**
 * Reusable clip-path unmask wrapper.
 * - SSR-visible: renders children unclipped at opacity 1 without JS.
 * - On client reveal (mount or whileInView): sweeps clip-path open cleanly.
 * - Under prefers-reduced-motion: falls back to a calm 150ms opacity settle.
 * - Always keeps pointer-events-auto so links and controls remain clickable.
 */
export function DocumentUnmask({
  children,
  className = "",
  mode = "view",
  direction = "up",
  delay = 0,
  as = "div",
}: DocumentUnmaskProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const hasPlayedRef = useRef(false);
  const shouldReduceMotion = useReducedMotion();
  const isInView = useInView(ref, { once: true, amount: "some" });

  useEffect(() => {
    const el = ref.current;
    if (!el || hasPlayedRef.current) return;
    if (mode === "view" && !isInView) return;

    hasPlayedRef.current = true;

    if (shouldReduceMotion) {
      const controls = animate(
        el,
        { opacity: [0.85, 1] },
        { duration: 0.15, ease: "easeOut" }
      );
      return () => controls.stop();
    }

    const controls = animate(
      el,
      {
        clipPath: [CLIP_START[direction], CLIP_END],
        opacity: [0.92, 1],
      },
      {
        duration: 0.45,
        delay,
        ease: [0.16, 1, 0.3, 1],
      }
    );

    return () => controls.stop();
  }, [delay, direction, isInView, mode, shouldReduceMotion]);

  const Tag = as;

  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement & HTMLElement>}
      data-document-unmask={direction}
      className={`pointer-events-auto ${className}`}
    >
      {children}
    </Tag>
  );
}
