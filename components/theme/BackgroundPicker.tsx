"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BACKGROUND_CHANGE_EVENT,
  BACKGROUND_META,
  BACKGROUND_STYLES,
  DEFAULT_BACKGROUND_STYLE,
  isValidBackgroundStyle,
  readCachedBackground,
  resolveBackgroundStyle,
  writeCachedBackground,
  type BackgroundStyle,
} from "@/lib/theme-options";
import { toast } from "@/components/ui/Toaster";

type BackgroundGroup = "Default" | "Lab" | "Atelier";

const GROUP_ORDER: readonly BackgroundGroup[] = ["Default", "Lab", "Atelier"];

const GROUP_DESCRIPTIONS: Record<BackgroundGroup, string> = {
  Default: "Core reading surfaces",
  Lab: "Subtle interactive geometry",
  Atelier: "Expressive paper and ink studies",
};

function BackgroundPreview({ style }: { style: BackgroundStyle }) {
  const strokePrimary = "var(--text-primary)";
  const strokeMuted = "var(--text-secondary)";
  const warmAccent = "var(--accent-warm)";

  switch (style) {
    case "ink-in-water":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <ellipse cx="42" cy="34" rx="28" ry="18" fill={strokePrimary} fillOpacity="0.1" />
          <ellipse cx="52" cy="30" rx="18" ry="11" fill={strokePrimary} fillOpacity="0.14" />
          <ellipse cx="78" cy="24" rx="20" ry="12" fill={strokeMuted} fillOpacity="0.16" />
          <circle cx="48" cy="32" r="5" fill={warmAccent} fillOpacity="0.22" />
          <path
            d="M14 48 C34 36, 56 54, 82 32 S108 22, 118 28"
            fill="none"
            stroke={strokePrimary}
            strokeOpacity="0.28"
            strokeWidth="1"
          />
        </svg>
      );

    case "none":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-primary)" />
          <line
            x1="16"
            y1="48"
            x2="104"
            y2="48"
            stroke="var(--border-hairline)"
            strokeWidth="1"
          />
        </svg>
      );

    case "contour":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g fill="none" stroke={strokePrimary} strokeOpacity="0.34" strokeWidth="1">
            <path d="M-4 46 C22 30, 38 56, 66 32 S102 10, 124 26" />
            <path d="M-4 38 C24 22, 42 46, 68 24 S100 4, 124 18" />
            <path d="M-4 54 C20 40, 44 62, 72 40 S104 20, 124 34" />
            <ellipse cx="74" cy="26" rx="18" ry="9" strokeOpacity="0.24" />
            <ellipse cx="74" cy="26" rx="9" ry="4.5" strokeOpacity="0.45" />
          </g>
        </svg>
      );

    case "window-light":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <polygon points="8,0 38,0 66,64 26,64" fill={strokePrimary} fillOpacity="0.1" />
          <polygon points="48,0 74,0 104,64 70,64" fill={strokePrimary} fillOpacity="0.07" />
          <polygon points="84,0 102,0 120,44 120,64 112,64" fill={strokePrimary} fillOpacity="0.05" />
        </svg>
      );

    case "halftone-lens":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          {[12, 24, 36, 48, 60, 72, 84, 96, 108].map((cx) =>
            [12, 24, 36, 48].map((cy) => {
              const dist = Math.hypot(cx - 60, cy - 30);
              const r = Math.max(0.8, 3.4 - dist * 0.055);
              return (
                <circle
                  key={`${cx}-${cy}`}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={dist < 18 ? warmAccent : strokePrimary}
                  fillOpacity={dist < 18 ? 0.45 : Math.max(0.14, 0.42 - dist * 0.006)}
                />
              );
            })
          )}
        </svg>
      );

    case "concept-web":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g stroke={strokeMuted} strokeOpacity="0.35" strokeWidth="1">
            <line x1="22" y1="20" x2="54" y2="14" />
            <line x1="22" y1="20" x2="40" y2="44" />
            <line x1="54" y1="14" x2="68" y2="36" />
            <line x1="40" y1="44" x2="68" y2="36" />
            <line x1="68" y1="36" x2="98" y2="20" />
            <line x1="68" y1="36" x2="92" y2="48" />
            <line x1="54" y1="14" x2="98" y2="20" />
          </g>
          {[
            [22, 20, 2.5],
            [54, 14, 3],
            [40, 44, 2.5],
            [68, 36, 3.5],
            [98, 20, 2.5],
            [92, 48, 2],
          ].map(([cx, cy, r], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill={idx === 3 ? warmAccent : strokePrimary}
              fillOpacity={idx === 3 ? 0.65 : 0.48}
            />
          ))}
        </svg>
      );

    case "voice-ribbons":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g fill="none" strokeLinecap="round">
            <path
              d="M0 34 Q30 12, 60 32 T120 30"
              stroke={strokePrimary}
              strokeOpacity="0.4"
              strokeWidth="1.4"
            />
            <path
              d="M0 38 Q30 22, 60 36 T120 34"
              stroke={strokeMuted}
              strokeOpacity="0.34"
              strokeWidth="1.2"
            />
            <path
              d="M0 28 Q30 44, 60 26 T120 38"
              stroke={strokePrimary}
              strokeOpacity="0.24"
              strokeWidth="1"
            />
          </g>
        </svg>
      );

    case "bending-ruled-paper":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <line x1="22" y1="0" x2="22" y2="64" stroke={warmAccent} strokeOpacity="0.32" strokeWidth="1" />
          {[12, 22, 32, 42, 52].map((y, idx) => (
            <path
              key={y}
              d={`M0 ${y} Q60 ${y + (idx - 2) * 3.2}, 120 ${y}`}
              fill="none"
              stroke={strokePrimary}
              strokeOpacity="0.28"
              strokeWidth="1"
            />
          ))}
        </svg>
      );

    case "ink-bloom":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <circle cx="60" cy="32" r="24" fill={strokePrimary} fillOpacity="0.08" />
          <circle cx="60" cy="32" r="16" fill={strokePrimary} fillOpacity="0.12" />
          <circle cx="60" cy="32" r="8" fill={strokePrimary} fillOpacity="0.2" />
          <circle cx="34" cy="20" r="9" fill={strokeMuted} fillOpacity="0.14" />
          <circle cx="88" cy="44" r="11" fill={strokeMuted} fillOpacity="0.12" />
          <circle cx="60" cy="32" r="3" fill={warmAccent} fillOpacity="0.4" />
        </svg>
      );

    case "graphite-flow":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g fill="none" stroke={strokePrimary} strokeOpacity="0.3" strokeWidth="0.9">
            <path d="M4 14 C28 10, 44 20, 72 16 S102 8, 116 12" />
            <path d="M4 26 C30 22, 48 32, 76 28 S100 20, 116 24" />
            <path d="M4 38 C26 34, 46 44, 70 40 S98 32, 116 36" />
            <path d="M4 50 C32 46, 52 54, 78 50 S102 44, 116 48" />
          </g>
        </svg>
      );

    case "glyph-tide":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g
            fill={strokePrimary}
            fillOpacity="0.34"
            fontFamily="var(--font-mono)"
            fontSize="9"
          >
            <text x="12" y="18">§</text>
            <text x="36" y="26">¶</text>
            <text x="58" y="16">·</text>
            <text x="80" y="24">†</text>
            <text x="102" y="18">∫</text>
            <text x="20" y="42">∑</text>
            <text x="48" y="48">δ</text>
            <text x="72" y="40">≈</text>
            <text x="96" y="46">×</text>
          </g>
        </svg>
      );

    case "lamp-dust":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <polygon points="36,0 84,0 112,64 8,64" fill={strokePrimary} fillOpacity="0.06" />
          {[
            [24, 34, 1.4],
            [40, 22, 1.8],
            [52, 42, 1.2],
            [62, 16, 1.5],
            [70, 32, 2],
            [82, 24, 1.2],
            [92, 46, 1.6],
            [48, 52, 1],
            [76, 52, 1.4],
          ].map(([cx, cy, r], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill={idx === 4 ? warmAccent : strokePrimary}
              fillOpacity={idx === 4 ? 0.5 : 0.36}
            />
          ))}
        </svg>
      );

    case "growth-rings":
      return (
        <svg viewBox="0 0 120 64" className="w-full h-full" aria-hidden="true">
          <rect width="120" height="64" fill="var(--bg-inset)" />
          <g fill="none" stroke={strokePrimary} strokeWidth="0.9">
            <ellipse cx="60" cy="32" rx="44" ry="26" strokeOpacity="0.16" />
            <ellipse cx="60" cy="32" rx="34" ry="20" strokeOpacity="0.22" />
            <ellipse cx="60" cy="32" rx="24" ry="14" strokeOpacity="0.28" />
            <ellipse cx="60" cy="32" rx="14" ry="8" strokeOpacity="0.38" />
            <ellipse cx="60" cy="32" rx="6" ry="3.5" strokeOpacity="0.52" />
          </g>
        </svg>
      );
  }
}

export function BackgroundPicker() {
  const [selected, setSelected] = useState<BackgroundStyle>(
    DEFAULT_BACKGROUND_STYLE
  );
  const [isSaving, setIsSaving] = useState(false);
  const buttonRefs = useRef<Partial<Record<BackgroundStyle, HTMLButtonElement | null>>>({});
  const latestRequestRef = useRef(0);

  useEffect(() => {
    setSelected(readCachedBackground());

    const controller = new AbortController();

    async function syncPreferences() {
      try {
        const res = await fetch("/api/users/preferences", {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        const raw =
          typeof data?.preferences?.background === "string"
            ? data.preferences.background
            : data?.background;
        if (isValidBackgroundStyle(raw)) {
          setSelected(raw);
          writeCachedBackground(raw);
        }
      } catch {
        // Keep cached background when offline or endpoint unavailable.
      }
    }

    syncPreferences();

    function handleExternalChange(event: Event) {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isValidBackgroundStyle(detail)) {
        setSelected(detail);
      }
    }

    window.addEventListener(BACKGROUND_CHANGE_EVENT, handleExternalChange);
    return () => {
      controller.abort();
      window.removeEventListener(BACKGROUND_CHANGE_EVENT, handleExternalChange);
    };
  }, []);

  async function selectBackground(style: BackgroundStyle) {
    const resolved = resolveBackgroundStyle(style);
    if (resolved === selected) return;

    const previous = selected;
    const requestId = ++latestRequestRef.current;

    setSelected(resolved);
    writeCachedBackground(resolved);
    setIsSaving(true);

    try {
      const res = await fetch("/api/users/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ background: resolved }),
      });

      if (!res.ok) {
        throw new Error("Preference update failed");
      }
    } catch {
      if (requestId === latestRequestRef.current) {
        setSelected(previous);
        writeCachedBackground(previous);
        toast.error(
          "Could not save background",
          `Restored ${BACKGROUND_META[previous].label}. Please try again.`
        );
      }
    } finally {
      if (requestId === latestRequestRef.current) {
        setIsSaving(false);
      }
    }
  }

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    let nextIndex: number | null = null;
    const total = BACKGROUND_STYLES.length;

    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % total;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + total) % total;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = total - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();

    const nextStyle = BACKGROUND_STYLES[nextIndex];
    if (!nextStyle) return;
    buttonRefs.current[nextStyle]?.focus();
    void selectBackground(nextStyle);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-sans text-sm font-medium text-[var(--text-primary)]">
            Change background
          </h3>
          <p className="font-sans text-xs text-[var(--text-secondary)] mt-0.5">
            Applies immediately and syncs to your account across devices.
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className="font-mono text-xs px-2 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--text-secondary)]"
        >
          {isSaving ? "Saving..." : BACKGROUND_META[selected].label}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="Reading background"
        className="space-y-5"
      >
        {GROUP_ORDER.map((group) => {
          const items = BACKGROUND_STYLES.filter(
            (style) => BACKGROUND_META[style].group === group
          );
          const headingId = `sg-bg-group-${group.toLowerCase()}`;

          return (
            <div key={group} role="group" aria-labelledby={headingId}>
              <div className="flex items-baseline justify-between gap-2 mb-2.5">
                <span
                  id={headingId}
                  className="font-sans text-xs font-medium text-[var(--text-primary)]"
                >
                  {group}
                </span>
                <span className="font-sans text-xs text-[var(--text-secondary)]">
                  {GROUP_DESCRIPTIONS[group]}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {items.map((style) => {
                  const meta = BACKGROUND_META[style];
                  const isSelected = selected === style;
                  const globalIndex = BACKGROUND_STYLES.indexOf(style);

                  return (
                    <button
                      key={style}
                      ref={(el) => {
                        buttonRefs.current[style] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      tabIndex={isSelected ? 0 : -1}
                      onClick={() => void selectBackground(style)}
                      onKeyDown={(e) => handleKeyDown(e, globalIndex)}
                      className={`group min-h-[44px] text-left rounded-[var(--radius-card)] border p-2 transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-elevated)] ${
                        isSelected
                          ? "border-[var(--border-focus)] bg-[var(--bg-overlay)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-inset)] hover:border-[var(--border-hover)]"
                      }`}
                    >
                      <div className="relative h-14 w-full overflow-hidden rounded-[var(--radius-button)] border border-[var(--border-hairline)] mb-2">
                        <BackgroundPreview style={style} />
                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent-warm)]"
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1.5 px-0.5">
                        <span className="font-sans text-xs font-medium text-[var(--text-primary)] truncate">
                          {meta.label}
                        </span>
                        {meta.heavy && (
                          <span
                            className="shrink-0 font-mono text-[0.625rem] px-1.5 py-0.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-[var(--text-secondary)]"
                            title="Throttles automatically on lower-power devices"
                          >
                            Rich
                          </span>
                        )}
                      </div>
                      <p className="font-sans text-[0.6875rem] leading-snug text-[var(--text-secondary)] px-0.5 mt-0.5 line-clamp-2">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
