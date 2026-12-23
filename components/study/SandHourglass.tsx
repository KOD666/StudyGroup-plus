"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import {
  createHourglass,
  formatRemaining,
  isDone,
  pause,
  progress,
  remainingMs,
  start,
} from "@/lib/hourglass-timer";

const W = 180;
const H = 250;
const MID = H / 2;
const TOP = 14;
const BULB = MID - TOP;
const PRESETS = [5, 15, 25, 50];

/** Half width of the glass, k = 0 at the neck and 1 at either cap. */
const half = (k: number) => 4 + 66 * Math.sin((Math.min(1, k * 1.15) * Math.PI) / 2) ** 1.4;

// Cumulative bulb area from the neck outwards, so sand volume tracks time.
const STEPS = 100;
const AREA = [0];
for (let i = 1; i <= STEPS; i++) AREA.push(AREA[i - 1]! + half((i - 0.5) / STEPS));
/** Height (0..1) from the neck that holds `fraction` of the bulb area. */
function levelFromNeck(fraction: number) {
  const target = fraction * AREA[STEPS]!;
  let i = 1;
  while (i < STEPS && AREA[i]! < target) i++;
  return (i - 1 + (target - AREA[i - 1]!) / (AREA[i]! - AREA[i - 1]!)) / STEPS;
}

// Fixed speckle so the sand reads as grains without shimmering.
const GRAINS = Array.from({ length: 420 }, (_, i) => ({
  x: ((i * 0.6180339887) % 1) * W,
  y: ((i * 0.7548776662) % 1) * H,
}));

function glassPath(g: CanvasRenderingContext2D) {
  g.beginPath();
  for (let y = TOP; y <= H - TOP; y += 2) {
    const x = W / 2 + half(Math.abs(y - MID) / BULB);
    if (y === TOP) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  for (let y = H - TOP; y >= TOP; y -= 2) g.lineTo(W / 2 - half(Math.abs(y - MID) / BULB), y);
  g.closePath();
}

function draw(g: CanvasRenderingContext2D, p: number, flow: number | null) {
  const css = getComputedStyle(g.canvas);
  const ink = css.getPropertyValue("--text-primary").trim();
  const warm = css.getPropertyValue("--accent-warm").trim();
  g.clearRect(0, 0, W, H);

  g.save();
  glassPath(g);
  g.clip();
  g.beginPath();
  // Top bulb: what is left, with a funnel dipping over the neck.
  if (p < 1) {
    const surface = MID - levelFromNeck(1 - p) * BULB;
    const dip = Math.min(14, (MID - surface) * 0.5) * Math.min(1, p * 12);
    g.moveTo(0, surface);
    g.lineTo(W / 2 - 34, surface);
    g.quadraticCurveTo(W / 2, surface + dip * 2, W / 2 + 34, surface);
    g.lineTo(W, surface);
    g.lineTo(W, MID);
    g.lineTo(0, MID);
    g.closePath();
  }
  // Bottom bulb: the pile, mounded under the stream.
  let peak = H - TOP;
  if (p > 0) {
    const level = H - TOP - (1 - levelFromNeck(1 - p)) * BULB;
    const mound = Math.min(18, p * 90) * (1 - p * 0.6);
    peak = level - mound * 0.7;
    g.moveTo(0, level + mound * 0.5);
    g.lineTo(W / 2 - 50, level + mound * 0.5);
    g.quadraticCurveTo(W / 2, level - mound * 1.9, W / 2 + 50, level + mound * 0.5);
    g.lineTo(W, level + mound * 0.5);
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
  }
  g.fillStyle = warm;
  g.fill();
  g.clip();
  g.fillStyle = ink;
  g.globalAlpha = 0.28;
  for (const grain of GRAINS) g.fillRect(grain.x, grain.y, 1.6, 1.6);
  g.restore();

  if (flow !== null && p < 1) {
    g.fillStyle = warm;
    g.fillRect(W / 2 - 1, MID - 2, 2, Math.max(0, peak - MID + 2));
    for (let i = 0; i < 14; i++) {
      const t = (flow / 520 + i / 14) % 1;
      g.fillRect(W / 2 + Math.sin(i * 7.3) * 2.4, MID + t * t * (peak - MID), 1.8, 1.8);
    }
  }

  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.globalAlpha = 0.45;
  glassPath(g);
  g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = ink;
  g.fillRect(W / 2 - 78, TOP - 8, 156, 6);
  g.fillRect(W / 2 - 78, H - TOP + 2, 156, 6);
}

export function SandHourglass() {
  const [timer, setTimer] = useState(() => createHourglass(25 * 60_000));
  const [now, setNow] = useState(() => Date.now());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const done = isDone(timer, now);
  const running = timer.startedAt !== null && !done;

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    let frame = 0;
    let interval = 0;
    let shown = "";
    const paint = (flowing: boolean) => {
      const t = Date.now();
      draw(g, progress(timer, t), flowing && !isDone(timer, t) ? t : null);
      // Re-render React only when the readout changes.
      const label = formatRemaining(remainingMs(timer, t));
      if (label !== shown) {
        shown = label;
        setNow(t);
      }
    };
    const loop = () => {
      paint(true);
      if (!isDone(timer, Date.now())) frame = requestAnimationFrame(loop);
    };
    const run = () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
      if (document.hidden) return; // no drawing in the background; time is timestamped
      if (timer.startedAt === null) paint(false);
      else if (reduced) {
        paint(false);
        interval = window.setInterval(() => paint(false), 1000);
      } else loop();
    };
    run();
    const theme = new MutationObserver(() => paint(false));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    document.addEventListener("visibilitychange", run);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
      theme.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, [timer, reduced]);

  const act = (next: (t: number) => typeof timer) => {
    const t = Date.now();
    setNow(t);
    setTimer(next(t));
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ width: W, height: H }}
      />
      <div role="timer" aria-label="Hourglass time remaining" className="font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
        {formatRemaining(remainingMs(timer, now))}
      </div>
      <p role="status" className="sr-only">
        {done ? "Hourglass finished" : ""}
      </p>
      <div className="flex gap-1" role="group" aria-label="Hourglass length">
        {PRESETS.map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-pressed={timer.durationMs === minutes * 60_000}
            onClick={() => act(() => createHourglass(minutes * 60_000))}
            className="min-h-10 min-w-10 rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-secondary)] aria-pressed:border-[var(--border-focus)] aria-pressed:text-[var(--text-primary)] cursor-pointer"
          >
            {minutes}m
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => act((t) => (running ? pause(timer, t) : start(timer, t)))}
          className="min-h-10 px-4 rounded-[var(--radius-button)] bg-[var(--invert-bg)] text-[var(--invert-text)] text-xs font-mono cursor-pointer"
        >
          {running ? "Pause" : done ? "Turn over" : "Start"}
        </button>
        <button
          type="button"
          onClick={() => act(() => createHourglass(timer.durationMs))}
          className="min-h-10 px-4 rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-xs font-mono text-[var(--text-secondary)] cursor-pointer"
        >
          Reset
        </button>
      </div>
    </div>
  );
}
