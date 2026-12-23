"use client";

import React, { useMemo, useRef } from "react";
import {
  COVER_META,
  COVER_STYLES,
  type CoverStyle,
} from "@/lib/theme-options";

export interface CoverPickerProps {
  groupName: string;
  value: CoverStyle;
  onChange: (style: CoverStyle) => void;
  disabled?: boolean;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getInitialGlyph(groupName: string): string {
  const chars = Array.from(groupName.trim());
  const first = chars[0];
  return first ? first.toLocaleUpperCase() : "S";
}

function CoverThumbnail({
  style,
  seed,
  initial,
}: {
  style: CoverStyle;
  seed: number;
  initial: string;
}) {
  const art = useMemo(() => {
    const rng = createRng(seed);
    const ink = "var(--text-primary)";
    const muted = "var(--text-secondary)";
    const warm = "var(--accent-warm)";

    switch (style) {
      case "punch-card": {
        const dots: React.ReactNode[] = [];
        for (let row = 0; row < 4; row += 1) {
          for (let col = 0; col < 8; col += 1) {
            const filled = rng() > 0.42;
            const accent = filled && rng() > 0.88;
            dots.push(
              <circle
                key={`${row}-${col}`}
                cx={14 + col * 11.5}
                cy={12 + row * 10}
                r={filled ? 2.6 : 1.5}
                fill={accent ? warm : ink}
                fillOpacity={accent ? 0.72 : filled ? 0.62 : 0.16}
              />
            );
          }
        }
        return dots;
      }

      case "library-shelf": {
        const spines: React.ReactNode[] = [];
        let x = 8;
        let idx = 0;
        while (x < 98) {
          const w = 5 + Math.floor(rng() * 7);
          const h = 24 + Math.floor(rng() * 20);
          const y = 50 - h;
          const solid = rng() > 0.55;
          spines.push(
            <rect
              key={idx}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={solid ? ink : "none"}
              fillOpacity={solid ? 0.22 + rng() * 0.28 : 0}
              stroke={ink}
              strokeOpacity="0.45"
              strokeWidth="0.8"
            />
          );
          x += w + 2;
          idx += 1;
        }
        spines.push(
          <line
            key="shelf"
            x1="6"
            y1="50"
            x2="106"
            y2="50"
            stroke={ink}
            strokeOpacity="0.6"
            strokeWidth="1"
          />
        );
        return spines;
      }

      case "cut-monogram": {
        const offsetX = Math.round((rng() - 0.5) * 14);
        return (
          <>
            <line
              x1="0"
              y1="14"
              x2="112"
              y2="14"
              stroke="var(--border-hover)"
              strokeWidth="0.75"
            />
            <line
              x1="0"
              y1="44"
              x2="112"
              y2="44"
              stroke="var(--border-hover)"
              strokeWidth="0.75"
            />
            <text
              x={56 + offsetX}
              y="47"
              textAnchor="middle"
              fill={ink}
              fillOpacity="0.78"
              fontFamily="var(--font-display)"
              fontSize="44"
            >
              {initial}
            </text>
          </>
        );
      }

      case "molecule": {
        const pts = Array.from({ length: 6 }, (_, i) => ({
          x: 16 + i * 16 + (rng() - 0.5) * 8,
          y: 12 + rng() * 32,
          r: i === 2 ? 3.8 : 2.2 + rng() * 1.4,
        }));
        const edges: React.ReactNode[] = [];
        for (let i = 0; i < pts.length - 1; i += 1) {
          const from = pts[i];
          const to = pts[i + 1];
          if (!from || !to) continue;
          edges.push(
            <line
              key={`e-${i}`}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={muted}
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          );
          const skip = pts[i + 2];
          if (skip && rng() > 0.4) {
            edges.push(
              <line
                key={`c-${i}`}
                x1={from.x}
                y1={from.y}
                x2={skip.x}
                y2={skip.y}
                stroke={muted}
                strokeOpacity="0.28"
                strokeWidth="0.8"
              />
            );
          }
        }
        return (
          <>
            {edges}
            {pts.map((p, i) => (
              <circle
                key={`n-${i}`}
                cx={p.x}
                cy={p.y}
                r={p.r}
                fill={i === 2 ? warm : ink}
                fillOpacity={i === 2 ? 0.65 : 0.62}
              />
            ))}
          </>
        );
      }

      case "star-chart": {
        const stars = Array.from({ length: 8 }, () => ({
          x: 10 + rng() * 92,
          y: 8 + rng() * 40,
          r: 0.9 + rng() * 1.6,
        }));
        return (
          <>
            <circle
              cx="56"
              cy="28"
              r="22"
              fill="none"
              stroke={muted}
              strokeOpacity="0.22"
              strokeDasharray="2 3"
              strokeWidth="0.8"
            />
            {stars.slice(0, 5).map((s, i) => {
              const next = stars[i + 1];
              if (!next) return null;
              return (
                <line
                  key={`l-${i}`}
                  x1={s.x}
                  y1={s.y}
                  x2={next.x}
                  y2={next.y}
                  stroke={ink}
                  strokeOpacity="0.25"
                  strokeWidth="0.7"
                />
              );
            })}
            {stars.map((s, i) => (
              <circle
                key={`s-${i}`}
                cx={s.x}
                cy={s.y}
                r={s.r}
                fill={i === 0 ? warm : ink}
                fillOpacity={i === 0 ? 0.72 : 0.65}
              />
            ))}
          </>
        );
      }

      case "sound-print": {
        const bars: React.ReactNode[] = [];
        for (let i = 0; i < 18; i += 1) {
          const half = 4 + rng() * 17;
          bars.push(
            <line
              key={i}
              x1={10 + i * 5.4}
              y1={28 - half}
              x2={10 + i * 5.4}
              y2={28 + half}
              stroke={ink}
              strokeOpacity={0.35 + (half / 21) * 0.45}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          );
        }
        return bars;
      }

      case "folded-paper": {
        const midX = 40 + rng() * 32;
        const midY = 16 + rng() * 24;
        return (
          <>
            <polygon
              points={`0,0 ${midX},${midY} 0,56`}
              fill={ink}
              fillOpacity="0.08"
            />
            <polygon
              points={`${midX},${midY} 112,0 112,56`}
              fill={ink}
              fillOpacity="0.16"
            />
            <polygon
              points={`0,56 ${midX},${midY} 112,56`}
              fill={ink}
              fillOpacity="0.24"
            />
            <g stroke={ink} strokeOpacity="0.35" strokeWidth="0.75">
              <line x1="0" y1="0" x2={midX} y2={midY} />
              <line x1="112" y1="0" x2={midX} y2={midY} />
              <line x1="0" y1="56" x2={midX} y2={midY} />
              <line x1="112" y1="56" x2={midX} y2={midY} />
            </g>
          </>
        );
      }

      case "postage-stamp": {
        const tilt = Math.round((rng() - 0.5) * 8);
        return (
          <g transform={`rotate(${tilt} 56 28)`}>
            <rect
              x="28"
              y="10"
              width="56"
              height="36"
              fill="none"
              stroke={ink}
              strokeOpacity="0.45"
              strokeWidth="1.2"
              strokeDasharray="2.5 2.5"
            />
            <rect
              x="33"
              y="15"
              width="46"
              height="26"
              fill={ink}
              fillOpacity="0.08"
              stroke={ink}
              strokeOpacity="0.35"
              strokeWidth="0.8"
            />
            <circle cx="56" cy="28" r="6" fill={warm} fillOpacity="0.35" />
          </g>
        );
      }

      case "contour": {
        const cx = 44 + rng() * 24;
        const cy = 22 + rng() * 12;
        return [1, 2, 3, 4].map((ring) => (
          <ellipse
            key={ring}
            cx={cx + (ring - 2) * 3}
            cy={cy}
            rx={ring * 11}
            ry={ring * 6.5}
            fill="none"
            stroke={ink}
            strokeOpacity={0.55 - ring * 0.1}
            strokeWidth="0.9"
          />
        ));
      }

      case "orbit": {
        const angle = Math.round((rng() - 0.5) * 40);
        return (
          <g transform={`rotate(${angle} 56 28)`}>
            <ellipse
              cx="56"
              cy="28"
              rx="38"
              ry="13"
              fill="none"
              stroke={ink}
              strokeOpacity="0.38"
              strokeWidth="0.8"
            />
            <ellipse
              cx="56"
              cy="28"
              rx="22"
              ry="8"
              fill="none"
              stroke={muted}
              strokeOpacity="0.4"
              strokeWidth="0.8"
            />
            <circle cx="56" cy="28" r="4" fill={ink} fillOpacity="0.7" />
            <circle cx="94" cy="28" r="2.2" fill={warm} fillOpacity="0.72" />
            <circle cx="34" cy="28" r="1.6" fill={ink} fillOpacity="0.55" />
          </g>
        );
      }

      case "weave": {
        const lines: React.ReactNode[] = [];
        for (let i = 0; i < 6; i += 1) {
          lines.push(
            <line
              key={`h-${i}`}
              x1="0"
              y1={8 + i * 8}
              x2="112"
              y2={8 + i * 8}
              stroke={ink}
              strokeOpacity={i % 2 === 0 ? 0.34 : 0.18}
              strokeWidth="3"
              strokeDasharray="10 6"
              strokeDashoffset={i % 2 === 0 ? Math.round(rng() * 8) : 8}
            />
          );
        }
        for (let j = 0; j < 8; j += 1) {
          lines.push(
            <line
              key={`v-${j}`}
              x1={8 + j * 14}
              y1="0"
              x2={8 + j * 14}
              y2="56"
              stroke={muted}
              strokeOpacity={j % 2 === 0 ? 0.28 : 0.14}
              strokeWidth="2.5"
            />
          );
        }
        return lines;
      }
    }
  }, [style, seed, initial]);

  return (
    <svg viewBox="0 0 112 56" className="w-full h-full" aria-hidden="true">
      <rect width="112" height="56" fill="var(--bg-inset)" />
      {art}
    </svg>
  );
}

export function CoverPicker({
  groupName,
  value,
  onChange,
  disabled = false,
}: CoverPickerProps) {
  const buttonRefs = useRef<Partial<Record<CoverStyle, HTMLButtonElement | null>>>({});
  const seed = useMemo(
    () => hashSeed(groupName.trim() || "study-group"),
    [groupName]
  );
  const initial = useMemo(() => getInitialGlyph(groupName), [groupName]);

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    if (disabled) return;
    const total = COVER_STYLES.length;
    let nextIndex: number | null = null;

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

    const nextStyle = COVER_STYLES[nextIndex];
    if (!nextStyle) return;
    buttonRefs.current[nextStyle]?.focus();
    onChange(nextStyle);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span
          id="lounge-cover-picker-label"
          className="font-sans text-xs font-medium text-[var(--text-primary)]"
        >
          Lounge cover
        </span>
        <span className="font-mono text-xs text-[var(--text-secondary)]">
          {COVER_META[value].label}
        </span>
      </div>

      <p className="font-sans text-xs text-[var(--text-secondary)] leading-relaxed">
        Seeded deterministically from the lounge name. Changes take effect after
        saving.
      </p>

      <div
        role="radiogroup"
        aria-labelledby="lounge-cover-picker-label"
        className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
      >
        {COVER_STYLES.map((style, index) => {
          const meta = COVER_META[style];
          const isSelected = value === style;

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
              disabled={disabled}
              onClick={() => onChange(style)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              title={meta.description}
              className={`min-h-[44px] text-left rounded-[var(--radius-card)] border p-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-elevated)] ${
                isSelected
                  ? "border-[var(--border-focus)] bg-[var(--bg-overlay)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-inset)] hover:border-[var(--border-hover)]"
              }`}
            >
              <div className="relative h-12 w-full overflow-hidden rounded-[var(--radius-button)] border border-[var(--border-hairline)] mb-1.5">
                <CoverThumbnail style={style} seed={seed} initial={initial} />
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[var(--accent-warm)]"
                  />
                )}
              </div>
              <span className="block px-0.5 font-sans text-xs font-medium text-[var(--text-primary)] truncate">
                {meta.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
