"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import { AlignLeft, List, X } from "lucide-react";

export interface ReadingSectionHeading {
  id: string;
  text: string;
  level: 1 | 2 | 3;
}

export interface ReadingFocusBandProps {
  /** Target reading container whose headings populate the chapter rail */
  contentRef: React.RefObject<HTMLElement | null>;
  /** Optional scroll container ref; defaults to viewport (null) when omitted */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  /** Optional key (e.g. text content or asset id) to re-scan headings after async render */
  contentKey?: string | number | null;
  /** Optional className applied to the controls wrapper */
  className?: string;
}

const BAND_HEIGHT_PX = 116;
const BAND_HALF_PX = BAND_HEIGHT_PX / 2;
const DEFAULT_BAND_RATIO = 0.38;
const MIN_BAND_RATIO = 0.16;
const MAX_BAND_RATIO = 0.82;

function slugifyHeading(text: string): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return base || "section";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * ReadingFocusBand (A2)
 * - Subtle, non-blocking (pointer-events-none) reading focus band wash
 * - Quiet chapter/section rail built from headings inside contentRef
 * - IntersectionObserver scroll-spy with smooth scroll-to-section
 * - Text remains 100% selectable, copyable, and Ctrl+F searchable
 * - Reduced-motion safe, keyboard accessible, zero shadows, GPU transform/opacity only
 */
export function ReadingFocusBand({
  contentRef,
  scrollContainerRef,
  contentKey,
  className = "",
}: ReadingFocusBandProps) {
  const [isBandEnabled, setIsBandEnabled] = useState(false);
  const [bandRatio, setBandRatio] = useState(DEFAULT_BAND_RATIO);
  const [containerHeight, setContainerHeight] = useState(720);
  const [headings, setHeadings] = useState<ReadingSectionHeading[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isDesktopRailCollapsed, setIsDesktopRailCollapsed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const overlayRef = useRef<HTMLDivElement>(null);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);

  // Live prefers-reduced-motion subscription (MDN MediaQueryList change event)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const syncPreference = () => {
      setPrefersReducedMotion(mediaQuery.matches);
    };

    syncPreference();
    mediaQuery.addEventListener("change", syncPreference);
    return () => mediaQuery.removeEventListener("change", syncPreference);
  }, []);

  // Measure overlay host height for compositor-only translateY band positioning
  useEffect(() => {
    const el = overlayRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const updateSize = () => {
      const nextHeight = el.getBoundingClientRect().height;
      if (nextHeight > 0) setContainerHeight(nextHeight);
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Pointer-guided reading band (passive listener; never blocks selection or clicks)
  useEffect(() => {
    if (!isBandEnabled || prefersReducedMotion) return;
    const host = scrollContainerRef?.current ?? window;
    let rafId: number | null = null;
    let pendingRatio: number | null = null;

    const commitRatio = () => {
      rafId = null;
      if (pendingRatio !== null) {
        setBandRatio(pendingRatio);
        pendingRatio = null;
      }
    };

    const handlePointerMove = (event: Event) => {
      const pointerEvent = event as PointerEvent;
      if (pointerEvent.pointerType === "touch") return;
      const overlayEl = overlayRef.current;
      if (!overlayEl) return;
      const rect = overlayEl.getBoundingClientRect();
      if (rect.height <= 0) return;

      pendingRatio = clamp(
        (pointerEvent.clientY - rect.top) / rect.height,
        MIN_BAND_RATIO,
        MAX_BAND_RATIO
      );

      if (rafId === null) {
        rafId = window.requestAnimationFrame(commitRatio);
      }
    };

    host.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => {
      host.removeEventListener("pointermove", handlePointerMove);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [isBandEnabled, prefersReducedMotion, scrollContainerRef]);

  // Discover h1–h3 headings inside contentRef and keep unique stable IDs
  const scanHeadings = useCallback(() => {
    const container = contentRef.current;
    if (!container) {
      setHeadings([]);
      return;
    }

    const nodes = Array.from(
      container.querySelectorAll<HTMLHeadingElement>("h1, h2, h3")
    );
    const usedIds = new Set<string>();
    const discovered: ReadingSectionHeading[] = [];

    nodes.forEach((node) => {
      const text = node.textContent?.trim() ?? "";
      if (!text) return;

      const tag = node.tagName.toLowerCase();
      const level: 1 | 2 | 3 = tag === "h1" ? 1 : tag === "h2" ? 2 : 3;

      let id = node.id?.trim();
      if (!id || usedIds.has(id)) {
        const base = slugifyHeading(text);
        let candidate = base;
        let suffix = 2;
        while (usedIds.has(candidate)) {
          candidate = `${base}-${suffix}`;
          suffix += 1;
        }
        id = candidate;
        node.id = id;
      }

      usedIds.add(id);
      if (!node.classList.contains("scroll-mt-20")) {
        node.classList.add("scroll-mt-20");
      }

      discovered.push({ id, text, level });
    });

    setHeadings(discovered);
    setActiveId((prev) => {
      if (prev && discovered.some((h) => h.id === prev)) return prev;
      return discovered[0]?.id ?? null;
    });
  }, [contentRef]);

  useEffect(() => {
    scanHeadings();
    const container = contentRef.current;
    if (!container || typeof MutationObserver === "undefined") return;

    const mutationObserver = new MutationObserver(() => {
      scanHeadings();
    });

    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
    });

    return () => mutationObserver.disconnect();
  }, [contentRef, contentKey, scanHeadings]);

  // IntersectionObserver scroll-spy
  useEffect(() => {
    if (headings.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const root = scrollContainerRef?.current ?? null;
    const elements = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const visibleIds = new Set<string>();

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = entry.target.id;
          if (entry.isIntersecting) {
            visibleIds.add(id);
          } else {
            visibleIds.delete(id);
          }
        });

        // Choose first heading in document order among currently intersecting headings
        const nextActive = headings.find((h) => visibleIds.has(h.id))?.id;
        if (nextActive) {
          setActiveId(nextActive);
        }
      },
      {
        root,
        rootMargin: "-14% 0px -62% 0px",
        threshold: 0,
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [headings, scrollContainerRef]);

  // Close mobile drawer on Escape or outside click
  useEffect(() => {
    if (!isMobileDrawerOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMobileDrawerOpen(false);
        mobileTriggerRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        mobileDrawerRef.current &&
        !mobileDrawerRef.current.contains(target) &&
        mobileTriggerRef.current &&
        !mobileTriggerRef.current.contains(target)
      ) {
        setIsMobileDrawerOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isMobileDrawerOpen]);

  const handleJumpToSection = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;

    setActiveId(id);
    setIsMobileDrawerOpen(false);

    target.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "start",
    });
  };

  const handleToggleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!isBandEnabled) return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setBandRatio((r) => clamp(r - 0.05, MIN_BAND_RATIO, MAX_BAND_RATIO));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setBandRatio((r) => clamp(r + 0.05, MIN_BAND_RATIO, MAX_BAND_RATIO));
    }
  };

  const bandCenterPx = Math.round(containerHeight * bandRatio);
  const upperScrimY = bandCenterPx - BAND_HALF_PX - containerHeight;
  const bandFrameY = bandCenterPx - BAND_HALF_PX;
  const lowerScrimY = bandCenterPx + BAND_HALF_PX;

  const hasHeadings = headings.length > 0;

  return (
    <>
      {/* Non-blocking Focus Band Wash Overlay (pointer-events-none; text stays selectable & Ctrl+F searchable) */}
      <div
        ref={overlayRef}
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none z-20 overflow-hidden ${
          prefersReducedMotion
            ? ""
            : "transition-opacity duration-[var(--dur-fast)] ease-[var(--ease-out-quart)]"
        } ${isBandEnabled ? "opacity-100" : "opacity-0"}`}
      >
        {/* Upper quiet scrim (GPU translateY only) */}
        <div
          style={{
            height: `${containerHeight}px`,
            transform: `translate3d(0, ${upperScrimY}px, 0)`,
          }}
          className="absolute inset-x-0 top-0 bg-[color-mix(in_srgb,var(--bg-primary)_34%,transparent)]"
        />

        {/* Clear reading band wash framed by hairlines */}
        <div
          style={{
            height: `${BAND_HEIGHT_PX}px`,
            transform: `translate3d(0, ${bandFrameY}px, 0)`,
          }}
          className="absolute inset-x-0 top-0 border-y border-[var(--border-hover)] bg-[color-mix(in_srgb,var(--accent-warm-wash)_45%,transparent)]"
        />

        {/* Lower quiet scrim (GPU translateY only) */}
        <div
          style={{
            height: `${containerHeight}px`,
            transform: `translate3d(0, ${lowerScrimY}px, 0)`,
          }}
          className="absolute inset-x-0 top-0 bg-[color-mix(in_srgb,var(--bg-primary)_34%,transparent)]"
        />
      </div>

      {/* Controls & Quiet Chapter Rail (anchored to reading pane edge, zero shadows) */}
      <div
        className={`absolute top-4 right-4 z-30 flex flex-col items-end gap-2 pointer-events-none ${className}`}
      >
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            aria-pressed={isBandEnabled}
            aria-label={
              isBandEnabled
                ? "Disable reading focus band. Use Up and Down arrows to nudge band."
                : "Enable reading focus band"
            }
            onClick={() => setIsBandEnabled((prev) => !prev)}
            onKeyDown={handleToggleKeyDown}
            title={
              isBandEnabled
                ? "Hide reading focus band (Up/Down arrow nudges when focused)"
                : "Show reading focus band"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-button)] border font-mono text-[0.6875rem] shadow-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] ${
              prefersReducedMotion
                ? ""
                : "transition-[background-color,color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)]"
            } ${
              isBandEnabled
                ? "bg-[var(--invert-bg)] text-[var(--invert-text)] border-[var(--invert-bg)]"
                : "bg-[var(--bg-elevated)]/95 text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Focus band</span>
          </button>

          {/* Mobile / Tablet (< lg) Sections Drawer Trigger */}
          {hasHeadings && (
            <button
              ref={mobileTriggerRef}
              type="button"
              aria-expanded={isMobileDrawerOpen}
              aria-controls="reading-sections-drawer"
              onClick={() => setIsMobileDrawerOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/95 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] font-mono text-[0.6875rem] shadow-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
            >
              <List className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Sections</span>
            </button>
          )}

          {/* Desktop (>= lg) Rail Collapse Toggle */}
          {hasHeadings && (
            <button
              type="button"
              aria-expanded={!isDesktopRailCollapsed}
              aria-controls="reading-sections-rail"
              aria-label={
                isDesktopRailCollapsed
                  ? "Show section rail"
                  : "Hide section rail"
              }
              onClick={() => setIsDesktopRailCollapsed((prev) => !prev)}
              className="hidden lg:inline-flex items-center justify-center p-1.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/95 text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)] shadow-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
              title={
                isDesktopRailCollapsed
                  ? "Show section rail"
                  : "Hide section rail"
              }
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Desktop Quiet Chapter / Section Rail */}
        {hasHeadings && !isDesktopRailCollapsed && (
          <nav
            id="reading-sections-rail"
            aria-label="Document sections"
            data-lenis-prevent
            className="hidden lg:flex flex-col pointer-events-auto w-44 max-h-[55vh] overflow-y-auto rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/90 p-2.5 shadow-none"
          >
            <span className="font-mono text-[0.625rem] uppercase tracking-[0.06em] text-[var(--text-secondary)] px-1.5 pb-1.5 mb-1 border-b border-[var(--border-hairline)]">
              Sections
            </span>
            <ul className="space-y-0.5">
              {headings.map((heading) => {
                const isActive = heading.id === activeId;
                return (
                  <li key={heading.id}>
                    <button
                      type="button"
                      onClick={() => handleJumpToSection(heading.id)}
                      aria-current={isActive ? "location" : undefined}
                      className={`w-full text-left font-sans text-[0.75rem] leading-snug py-1 pr-1.5 border-l-2 rounded-r-[3px] truncate cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] ${
                        prefersReducedMotion
                          ? ""
                          : "transition-colors duration-[var(--dur-fast)]"
                      } ${
                        heading.level === 1
                          ? "pl-2 font-medium"
                          : heading.level === 2
                            ? "pl-2"
                            : "pl-4 text-[0.6875rem]"
                      } ${
                        isActive
                          ? "border-[var(--accent-warm)] text-[var(--text-primary)] bg-[var(--bg-inset)]"
                          : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-hover)]"
                      }`}
                      title={heading.text}
                    >
                      {heading.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        {/* Mobile / Tablet (< lg) Compact Drawer */}
        {hasHeadings && isMobileDrawerOpen && (
          <div
            ref={mobileDrawerRef}
            id="reading-sections-drawer"
            role="dialog"
            aria-label="Document sections"
            data-lenis-prevent
            className="lg:hidden pointer-events-auto w-64 max-w-[calc(100vw-2rem)] max-h-[55vh] overflow-y-auto rounded-[var(--radius-card)] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 shadow-none"
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border-hairline)]">
              <span className="font-mono text-[0.6875rem] uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Sections
              </span>
              <button
                type="button"
                aria-label="Close sections"
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  mobileTriggerRef.current?.focus();
                }}
                className="p-1 rounded-[var(--radius-button)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
            <ul className="space-y-1">
              {headings.map((heading) => {
                const isActive = heading.id === activeId;
                return (
                  <li key={heading.id}>
                    <button
                      type="button"
                      onClick={() => handleJumpToSection(heading.id)}
                      aria-current={isActive ? "location" : undefined}
                      className={`w-full text-left font-sans text-xs leading-snug py-1.5 pr-2 border-l-2 rounded-r-[3px] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] ${
                        heading.level === 1
                          ? "pl-2 font-medium"
                          : heading.level === 2
                            ? "pl-2"
                            : "pl-4"
                      } ${
                        isActive
                          ? "border-[var(--accent-warm)] text-[var(--text-primary)] bg-[var(--bg-inset)]"
                          : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {heading.text}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
