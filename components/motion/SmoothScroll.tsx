"use client";

import React, { useEffect, useRef } from "react";
import Lenis from "lenis";

/**
 * Inertia Smooth Scroll Provider powered by Lenis:
 * - Tuned lerp: 0.1, wheelMultiplier: 1, smoothWheel: true, touchMultiplier: 1.5
 * - Note: constructor omits duration/easing so Lenis applies lerp directly
 *   (per Lenis v1.3.26 Animate.advance precedence)
 * - Supports [data-lenis-prevent] for nested scroll containers (chat, live transcripts, modals)
 * - Delegated smooth anchor glide for same-page a[href^="#"] links (skips empty "#")
 * - Listens live to prefers-reduced-motion changes to destroy/recreate Lenis cleanly
 */
const ANCHOR_EASE = (t: number) =>
  Math.min(1, 1.001 - Math.pow(2, -10 * t));

export function SmoothScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId: number | null = null;

    const destroyLenis = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (lenisRef.current) {
        lenisRef.current.destroy();
        lenisRef.current = null;
      }
    };

    const createLenis = () => {
      destroyLenis();
      if (mediaQuery.matches) return;

      const lenis = new Lenis({
        lerp: 0.1,
        orientation: "vertical",
        gestureOrientation: "vertical",
        smoothWheel: true,
        wheelMultiplier: 1,
        touchMultiplier: 1.5,
      });

      lenisRef.current = lenis;

      const raf = (time: number) => {
        lenis.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);
    };

    const handleMotionChange = () => {
      createLenis();
    };

    const handleAnchorClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const origin = event.target as Element | null;
      const anchor = origin?.closest?.(
        'a[href^="#"]'
      ) as HTMLAnchorElement | null;
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || href === "#") return;

      let targetId: string;
      try {
        targetId = decodeURIComponent(href.slice(1));
      } catch {
        return;
      }
      if (!targetId) return;

      const target = document.getElementById(targetId);
      if (!target) return;

      // Let browser perform instant jump when reduced motion is active
      if (mediaQuery.matches || !lenisRef.current) {
        return;
      }

      event.preventDefault();
      lenisRef.current.scrollTo(target, {
        offset: -72,
        duration: 0.9,
        easing: ANCHOR_EASE,
      });

      if (window.location.hash !== href) {
        window.history.pushState(null, "", href);
      }
    };

    createLenis();
    mediaQuery.addEventListener("change", handleMotionChange);
    document.addEventListener("click", handleAnchorClick);

    return () => {
      mediaQuery.removeEventListener("change", handleMotionChange);
      document.removeEventListener("click", handleAnchorClick);
      destroyLenis();
    };
  }, []);

  return <>{children}</>;
}
