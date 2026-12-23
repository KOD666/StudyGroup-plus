"use client";

import React, { useEffect, useRef } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";

export interface RouteTransitionProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Route transition per DESIGN.md §4 + A4 paper route curtain:
 * - Full-bleed cross-fade settle through --bg-primary (--dur-page: 550ms)
 * - Crisp paper curtain overlay (transform: scaleY, origin-top) wiping away on mount
 * - Always pointer-events-none so clicks, links, and back/forward are never blocked
 * - SSR-visible: curtain defaults to scaleY(0) and content renders at opacity 1
 * - Reduced motion fallback: calm 150ms opacity fade, curtain skipped
 */
let hasCompletedInitialMount = false;

export function RouteTransition({
  children,
  className = "",
}: RouteTransitionProps) {
  const shouldReduceMotion = useReducedMotion();
  const curtainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const curtain = curtainRef.current;
    // Skip full-screen curtain on first document load so LCP is never masked.
    if (!hasCompletedInitialMount) {
      hasCompletedInitialMount = true;
      return;
    }
    if (!curtain || shouldReduceMotion) return;

    const controls = animate(
      curtain,
      { scaleY: [1, 0] },
      {
        duration: 0.35,
        ease: [0.65, 0, 0.35, 1],
      }
    );

    return () => controls.stop();
  }, [shouldReduceMotion]);

  return (
    <>
      <div
        ref={curtainRef}
        aria-hidden="true"
        data-route-curtain=""
        style={{
          transform: "scaleY(0)",
          transformOrigin: "top",
          opacity: shouldReduceMotion ? 0 : 1,
        }}
        className="fixed inset-0 z-[90] pointer-events-none origin-top bg-[var(--bg-primary)] border-b border-[var(--border-hairline)]"
      />
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0.92 } : false}
        animate={{
          opacity: 1,
          scale: 1.0,
        }}
        exit={{
          opacity: 0,
          scale: shouldReduceMotion ? 1 : 0.98,
        }}
        transition={{
          duration: shouldReduceMotion ? 0.15 : 0.55,
          ease: [0.65, 0, 0.35, 1],
        }}
        className={`w-full min-h-screen overflow-x-clip ${className}`}
      >
        {children}
      </motion.div>
    </>
  );
}
