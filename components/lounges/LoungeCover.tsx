import React from "react";
import { resolveCoverStyle, type CoverStyle } from "@/lib/theme-options";

export interface LoungeCoverProps {
  name: string;
  style?: CoverStyle | string | null;
  className?: string;
}

const VIEW_WIDTH = 320;
const VIEW_HEIGHT = 96;

const BG_INSET = "var(--bg-inset)";
const BG_ELEVATED = "var(--bg-elevated)";
const INK = "var(--text-primary)";
const MUTED = "var(--text-secondary)";
const HAIRLINE = "var(--border-hairline)";
const ACCENT = "var(--accent-warm)";

function r2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Deterministic unsigned 32-bit FNV-1a hash over Unicode code points.
 * Empty and whitespace-only names resolve to a stable default seed.
 */
export function seedFromName(name: string): number {
  const normalized = name.trim() || "study-group";
  let hash = 2166136261;
  for (const char of Array.from(normalized)) {
    const codePoint = char.codePointAt(0) ?? 0;
    hash ^= codePoint & 0xff;
    hash = Math.imul(hash, 16777619);
    if (codePoint > 0xff) {
      hash ^= (codePoint >>> 8) & 0xff;
      hash = Math.imul(hash, 16777619);
    }
    if (codePoint > 0xffff) {
      hash ^= (codePoint >>> 16) & 0xff;
      hash = Math.imul(hash, 16777619);
    }
  }
  return hash >>> 0;
}

/**
 * Extracts a single display glyph safely across Unicode code points (emoji,
 * CJK, Cyrillic, accented Latin, and arbitrarily long names).
 */
export function extractInitial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase() : "S";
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

function renderCoverArt(
  coverStyle: CoverStyle,
  seed: number,
  initial: string
): React.ReactNode {
  const rng = createRng(seed);

  switch (coverStyle) {
    case "punch-card": {
      const cols = 16;
      const rows = 4;
      const startX = 20;
      const startY = 19;
      const stepX = 18.67;
      const stepY = 19.33;
      const accentSlot = Math.floor(rng() * (cols * rows));
      const nodes: React.ReactNode[] = [
        <line
          key="reg-top"
          x1="0"
          y1="10"
          x2={VIEW_WIDTH}
          y2="10"
          stroke={HAIRLINE}
          strokeWidth="1"
        />,
        <line
          key="reg-bottom"
          x1="0"
          y1={VIEW_HEIGHT - 10}
          x2={VIEW_WIDTH}
          y2={VIEW_HEIGHT - 10}
          stroke={HAIRLINE}
          strokeWidth="1"
        />,
      ];

      let index = 0;
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const punched = rng() > 0.44;
          const isAccent = punched && index === accentSlot;
          const cx = r2(startX + col * stepX);
          const cy = r2(startY + row * stepY);
          const width = punched ? 8 : 3.5;
          const height = punched ? 11 : 3.5;
          nodes.push(
            <rect
              key={`p-${row}-${col}`}
              x={r2(cx - width / 2)}
              y={r2(cy - height / 2)}
              width={width}
              height={height}
              rx={punched ? 1.5 : 1.75}
              fill={isAccent ? ACCENT : punched ? INK : MUTED}
              fillOpacity={isAccent ? 0.8 : punched ? 0.56 : 0.18}
            />
          );
          index += 1;
        }
      }
      return nodes;
    }

    case "library-shelf": {
      const shelfY = 82;
      const nodes: React.ReactNode[] = [
        <rect
          key="shelf-base"
          x="0"
          y={shelfY}
          width={VIEW_WIDTH}
          height={VIEW_HEIGHT - shelfY}
          fill={BG_ELEVATED}
        />,
        <line
          key="shelf-rule"
          x1="0"
          y1={shelfY}
          x2={VIEW_WIDTH}
          y2={shelfY}
          stroke={INK}
          strokeOpacity="0.48"
          strokeWidth="1"
        />,
      ];

      let x = 14;
      let idx = 0;
      const accentIdx = Math.floor(rng() * 14);
      while (x < VIEW_WIDTH - 22) {
        const w = 9 + Math.floor(rng() * 13);
        const h = 34 + Math.floor(rng() * 34);
        const y = shelfY - h;
        const solid = rng() > 0.5;
        const isAccent = idx === accentIdx;
        nodes.push(
          <g key={`spine-${idx}`}>
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx="1"
              fill={isAccent ? ACCENT : solid ? INK : BG_ELEVATED}
              fillOpacity={isAccent ? 0.24 : solid ? 0.18 + rng() * 0.22 : 1}
              stroke={INK}
              strokeOpacity={isAccent ? 0.55 : 0.36}
              strokeWidth="0.9"
            />
            <line
              x1={x + 2}
              y1={y + 8}
              x2={x + w - 2}
              y2={y + 8}
              stroke={isAccent ? ACCENT : INK}
              strokeOpacity={isAccent ? 0.72 : 0.32}
              strokeWidth="0.9"
            />
            {h > 48 && (
              <line
                x1={x + 2}
                y1={shelfY - 9}
                x2={x + w - 2}
                y2={shelfY - 9}
                stroke={MUTED}
                strokeOpacity="0.34"
                strokeWidth="0.8"
              />
            )}
          </g>
        );
        x += w + 3 + Math.floor(rng() * 3);
        idx += 1;
      }
      return nodes;
    }

    case "cut-monogram": {
      const offsetX = r2((rng() - 0.5) * 44);
      const barX = r2(24 + rng() * 220);
      const accentDotX = r2(160 + offsetX + (rng() > 0.5 ? 58 : -58));
      return (
        <>
          <line
            x1="0"
            y1="18"
            x2={VIEW_WIDTH}
            y2="18"
            stroke={HAIRLINE}
            strokeWidth="1"
          />
          <line
            x1="0"
            y1="78"
            x2={VIEW_WIDTH}
            y2="78"
            stroke={HAIRLINE}
            strokeWidth="1"
          />
          <line
            x1={barX}
            y1="0"
            x2={barX}
            y2={VIEW_HEIGHT}
            stroke={HAIRLINE}
            strokeWidth="1"
          />
          <circle cx={accentDotX} cy="24" r="3" fill={ACCENT} fillOpacity="0.72" />
          <text
            x={r2(160 + offsetX)}
            y="84"
            textAnchor="middle"
            fill={INK}
            fillOpacity="0.78"
            fontFamily="var(--font-display)"
            fontSize="94"
            fontWeight="400"
          >
            {initial}
          </text>
          <text
            x={r2(160 - offsetX * 0.55)}
            y="86"
            textAnchor="middle"
            fill="none"
            stroke={MUTED}
            strokeOpacity="0.22"
            strokeWidth="0.8"
            fontFamily="var(--font-display)"
            fontSize="94"
            fontWeight="400"
          >
            {initial}
          </text>
        </>
      );
    }

    case "molecule": {
      const nodeCount = 9;
      const pts = Array.from({ length: nodeCount }, (_, i) => ({
        x: r2(26 + i * 33.5 + (rng() - 0.5) * 16),
        y: r2(20 + rng() * 56),
        r: r2(i === 4 ? 5.5 : 2.8 + rng() * 2.2),
      }));
      const edges: React.ReactNode[] = [];
      for (let i = 0; i < pts.length - 1; i += 1) {
        const from = pts[i];
        const to = pts[i + 1];
        if (!from || !to) continue;
        edges.push(
          <line
            key={`bond-${i}`}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={MUTED}
            strokeOpacity="0.46"
            strokeWidth="1.1"
          />
        );
        const skip = pts[i + 2];
        if (skip && rng() > 0.36) {
          edges.push(
            <line
              key={`cross-${i}`}
              x1={from.x}
              y1={from.y}
              x2={skip.x}
              y2={skip.y}
              stroke={MUTED}
              strokeOpacity="0.24"
              strokeWidth="0.85"
              strokeDasharray="3 3"
            />
          );
        }
      }
      return (
        <>
          {edges}
          {pts.map((p, i) => (
            <g key={`atom-${i}`}>
              {i === 4 && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r2(p.r + 6)}
                  fill="none"
                  stroke={ACCENT}
                  strokeOpacity="0.35"
                  strokeWidth="0.9"
                />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r={p.r}
                fill={i === 4 ? ACCENT : i % 3 === 0 ? BG_ELEVATED : INK}
                fillOpacity={i === 4 ? 0.78 : i % 3 === 0 ? 1 : 0.6}
                stroke={i % 3 === 0 ? INK : "none"}
                strokeOpacity="0.55"
                strokeWidth="1.1"
              />
            </g>
          ))}
        </>
      );
    }

    case "star-chart": {
      const stars = Array.from({ length: 16 }, () => ({
        x: r2(16 + rng() * 288),
        y: r2(10 + rng() * 76),
        r: r2(1 + rng() * 1.9),
      }));
      const orbitCx = r2(120 + rng() * 80);
      const orbitCy = r2(42 + rng() * 14);
      const primary = stars[0];
      return (
        <>
          <circle
            cx={orbitCx}
            cy={orbitCy}
            r="34"
            fill="none"
            stroke={HAIRLINE}
            strokeWidth="1"
          />
          <circle
            cx={orbitCx}
            cy={orbitCy}
            r="68"
            fill="none"
            stroke={MUTED}
            strokeOpacity="0.24"
            strokeWidth="0.85"
            strokeDasharray="2 4"
          />
          <line
            x1="0"
            y1={orbitCy}
            x2={VIEW_WIDTH}
            y2={orbitCy}
            stroke={HAIRLINE}
            strokeWidth="0.8"
          />
          <line
            x1={orbitCx}
            y1="0"
            x2={orbitCx}
            y2={VIEW_HEIGHT}
            stroke={HAIRLINE}
            strokeWidth="0.8"
          />
          {stars.slice(0, 8).map((s, i) => {
            const next = stars[i + 1];
            if (!next) return null;
            return (
              <line
                key={`arc-${i}`}
                x1={s.x}
                y1={s.y}
                x2={next.x}
                y2={next.y}
                stroke={INK}
                strokeOpacity="0.26"
                strokeWidth="0.75"
              />
            );
          })}
          {primary && (
            <g stroke={ACCENT} strokeOpacity="0.55" strokeWidth="0.8">
              <line x1={r2(primary.x - 6)} y1={primary.y} x2={r2(primary.x + 6)} y2={primary.y} />
              <line x1={primary.x} y1={r2(primary.y - 6)} x2={primary.x} y2={r2(primary.y + 6)} />
            </g>
          )}
          {stars.map((s, i) => (
            <circle
              key={`star-${i}`}
              cx={s.x}
              cy={s.y}
              r={s.r}
              fill={i === 0 ? ACCENT : INK}
              fillOpacity={i === 0 ? 0.85 : 0.62}
            />
          ))}
        </>
      );
    }

    case "sound-print": {
      const bars = 44;
      const startX = 16;
      const stepX = 6.6;
      const centerY = VIEW_HEIGHT / 2;
      const peakIndex = 8 + Math.floor(rng() * (bars - 16));
      const nodes: React.ReactNode[] = [
        <line
          key="baseline"
          x1="0"
          y1={centerY}
          x2={VIEW_WIDTH}
          y2={centerY}
          stroke={HAIRLINE}
          strokeWidth="1"
        />,
      ];
      for (let i = 0; i < bars; i += 1) {
        const envelope = Math.sin((i / (bars - 1)) * Math.PI);
        const half = r2(4 + (rng() * 0.65 + envelope * 0.45) * 28);
        const x = r2(startX + i * stepX);
        const isPeak = i === peakIndex;
        nodes.push(
          <line
            key={`bar-${i}`}
            x1={x}
            y1={r2(centerY - half)}
            x2={x}
            y2={r2(centerY + half)}
            stroke={isPeak ? ACCENT : INK}
            strokeOpacity={isPeak ? 0.82 : r2(0.28 + (half / 36) * 0.44)}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        );
      }
      return nodes;
    }

    case "folded-paper": {
      const midX = r2(106 + rng() * 108);
      const midY = r2(24 + rng() * 48);
      const topX = r2(88 + rng() * 144);
      return (
        <>
          <polygon
            points={`0,0 ${topX},0 ${midX},${midY} 0,${VIEW_HEIGHT}`}
            fill={BG_ELEVATED}
          />
          <polygon
            points={`${topX},0 ${VIEW_WIDTH},0 ${midX},${midY}`}
            fill={INK}
            fillOpacity="0.08"
          />
          <polygon
            points={`${VIEW_WIDTH},0 ${VIEW_WIDTH},${VIEW_HEIGHT} ${midX},${midY}`}
            fill={INK}
            fillOpacity="0.14"
          />
          <polygon
            points={`0,${VIEW_HEIGHT} ${midX},${midY} ${VIEW_WIDTH},${VIEW_HEIGHT}`}
            fill={INK}
            fillOpacity="0.2"
          />
          <g stroke={INK} strokeOpacity="0.34" strokeWidth="0.9">
            <line x1="0" y1="0" x2={midX} y2={midY} />
            <line x1={topX} y1="0" x2={midX} y2={midY} />
            <line x1={VIEW_WIDTH} y1="0" x2={midX} y2={midY} />
            <line x1="0" y1={VIEW_HEIGHT} x2={midX} y2={midY} />
            <line x1={VIEW_WIDTH} y1={VIEW_HEIGHT} x2={midX} y2={midY} />
          </g>
          <circle cx={midX} cy={midY} r="2.6" fill={ACCENT} fillOpacity="0.72" />
        </>
      );
    }

    case "postage-stamp": {
      const tilt = r2((rng() - 0.5) * 9);
      const cancelY = r2(34 + rng() * 24);
      return (
        <>
          <line
            x1="0"
            y1="48"
            x2={VIEW_WIDTH}
            y2="48"
            stroke={HAIRLINE}
            strokeWidth="1"
          />
          <g transform={`rotate(${tilt} 160 48)`}>
            <rect
              x="108"
              y="14"
              width="104"
              height="68"
              rx="2"
              fill={BG_ELEVATED}
              stroke={INK}
              strokeOpacity="0.52"
              strokeWidth="1.2"
              strokeDasharray="3.5 3.5"
            />
            <rect
              x="116"
              y="22"
              width="88"
              height="52"
              fill={INK}
              fillOpacity="0.06"
              stroke={MUTED}
              strokeOpacity="0.45"
              strokeWidth="0.85"
            />
            <circle
              cx="160"
              cy="48"
              r="14"
              fill={ACCENT}
              fillOpacity="0.2"
              stroke={ACCENT}
              strokeOpacity="0.6"
              strokeWidth="0.9"
            />
            <circle cx="160" cy="48" r="5" fill={INK} fillOpacity="0.58" />
          </g>
          {[0, 6, 12].map((dy) => (
            <path
              key={`cancel-${dy}`}
              d={`M 22 ${r2(cancelY + dy)} Q 52 ${r2(cancelY + dy - 5)}, 82 ${r2(cancelY + dy)} T 142 ${r2(cancelY + dy)}`}
              fill="none"
              stroke={MUTED}
              strokeOpacity="0.32"
              strokeWidth="0.9"
            />
          ))}
        </>
      );
    }

    case "contour": {
      const cx = r2(126 + rng() * 68);
      const cy = r2(34 + rng() * 28);
      const rings = [1, 2, 3, 4, 5, 6];
      return (
        <>
          {rings.map((ring) => (
            <ellipse
              key={`ring-${ring}`}
              cx={r2(cx + (ring - 3) * 9)}
              cy={r2(cy + (ring % 2 === 0 ? -3 : 3))}
              rx={r2(ring * 24)}
              ry={r2(ring * 10.5)}
              fill="none"
              stroke={ring === 1 ? ACCENT : INK}
              strokeOpacity={ring === 1 ? 0.56 : r2(0.5 - ring * 0.065)}
              strokeWidth={ring === 1 ? "1.1" : "0.9"}
            />
          ))}
          <circle cx={cx} cy={cy} r="2" fill={ACCENT} fillOpacity="0.72" />
        </>
      );
    }

    case "orbit": {
      const angle = r2((rng() - 0.5) * 26);
      const satAngle = rng() * Math.PI * 2;
      const satX = r2(160 + Math.cos(satAngle) * 110);
      const satY = r2(48 + Math.sin(satAngle) * 24);
      const moonAngle = satAngle + 2.2;
      const moonX = r2(160 + Math.cos(moonAngle) * 62);
      const moonY = r2(48 + Math.sin(moonAngle) * 15);
      return (
        <g transform={`rotate(${angle} 160 48)`}>
          <ellipse
            cx="160"
            cy="48"
            rx="110"
            ry="24"
            fill="none"
            stroke={INK}
            strokeOpacity="0.34"
            strokeWidth="0.9"
          />
          <ellipse
            cx="160"
            cy="48"
            rx="62"
            ry="15"
            fill="none"
            stroke={MUTED}
            strokeOpacity="0.4"
            strokeWidth="0.9"
            strokeDasharray="4 4"
          />
          <ellipse
            cx="160"
            cy="48"
            rx="28"
            ry="7.5"
            fill="none"
            stroke={HAIRLINE}
            strokeWidth="0.9"
          />
          <circle cx="160" cy="48" r="6" fill={INK} fillOpacity="0.72" />
          <circle cx={satX} cy={satY} r="3.6" fill={ACCENT} fillOpacity="0.8" />
          <circle cx={moonX} cy={moonY} r="2.4" fill={INK} fillOpacity="0.58" />
        </g>
      );
    }

    case "weave": {
      const nodes: React.ReactNode[] = [];
      const accentRow = 1 + Math.floor(rng() * 5);
      for (let row = 0; row < 7; row += 1) {
        const y = 10 + row * 12.6;
        const offset = row % 2 === 0 ? Math.round(rng() * 14) : 14;
        const isAccent = row === accentRow;
        nodes.push(
          <line
            key={`weft-${row}`}
            x1="0"
            y1={r2(y)}
            x2={VIEW_WIDTH}
            y2={r2(y)}
            stroke={isAccent ? ACCENT : INK}
            strokeOpacity={isAccent ? 0.32 : row % 2 === 0 ? 0.28 : 0.14}
            strokeWidth="4.2"
            strokeDasharray="22 14"
            strokeDashoffset={offset}
          />
        );
      }
      for (let col = 0; col < 14; col += 1) {
        const x = 12 + col * 22.8;
        nodes.push(
          <line
            key={`warp-${col}`}
            x1={r2(x)}
            y1="0"
            x2={r2(x)}
            y2={VIEW_HEIGHT}
            stroke={MUTED}
            strokeOpacity={col % 2 === 0 ? 0.26 : 0.13}
            strokeWidth="3.6"
          />
        );
      }
      return nodes;
    }

    default: {
      const _exhaustive: never = coverStyle;
      return _exhaustive;
    }
  }
}

export function LoungeCover({ name, style, className = "" }: LoungeCoverProps) {
  const resolvedStyle = resolveCoverStyle(style);
  const seed = seedFromName(name);
  const initial = extractInitial(name);

  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      data-cover-style={resolvedStyle}
      className={`block ${className}`.trim()}
    >
      <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill={BG_INSET} />
      {renderCoverArt(resolvedStyle, seed, initial)}
    </svg>
  );
}
