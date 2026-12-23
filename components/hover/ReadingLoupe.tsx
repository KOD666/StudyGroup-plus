"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";

const ZOOM = 1.9;
const SIZE = 176;

/**
 * Magnifier over `children`. Toggle it on, then move the pointer, drag a
 * finger, or use the arrow keys (Shift for bigger steps, Escape to close).
 */
export function ReadingLoupe({ children, contentKey }: { children: React.ReactNode; contentKey: unknown }) {
  const [on, setOn] = useState(false);
  const sourceRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const point = useRef({ x: 0, y: 0 });

  const move = useCallback((x: number, y: number) => {
    const source = sourceRef.current;
    const lens = lensRef.current;
    const zoom = zoomRef.current;
    if (!source || !lens || !zoom) return;
    x = Math.max(0, Math.min(source.offsetWidth, x));
    y = Math.max(0, Math.min(source.offsetHeight, y));
    point.current = { x, y };
    lens.style.transform = `translate(${x - SIZE / 2}px, ${y - SIZE / 2}px)`;
    zoom.style.transform = `translate(${SIZE / 2 - x * ZOOM}px, ${SIZE / 2 - y * ZOOM}px) scale(${ZOOM})`;
  }, []);

  useEffect(() => {
    const source = sourceRef.current;
    const zoom = zoomRef.current;
    if (!on || !source || !zoom) return;
    const copy = source.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    zoom.style.width = `${source.offsetWidth}px`;
    zoom.replaceChildren(copy);
    areaRef.current?.focus({ preventScroll: true });
    // Start in the middle of what is on screen.
    const box = source.getBoundingClientRect();
    move(box.width / 2, window.innerHeight / 2 - box.top);
    return () => zoom.replaceChildren();
  }, [on, contentKey, move]);

  const fromPointer = (e: React.PointerEvent) => {
    const box = sourceRef.current!.getBoundingClientRect();
    move(e.clientX - box.left, e.clientY - box.top);
  };

  return (
    <div>
      <button
        ref={toggleRef}
        type="button"
        aria-pressed={on}
        onClick={() => setOn((v) => !v)}
        className="mb-4 ml-auto flex min-h-10 items-center gap-2 rounded-[var(--radius-button)] border border-[var(--border-hairline)] px-3 font-mono text-xs text-[var(--text-secondary)] aria-pressed:border-[var(--border-focus)] aria-pressed:text-[var(--text-primary)] cursor-pointer"
      >
        <Search className="h-3.5 w-3.5" />
        Loupe
      </button>
      <div
        ref={areaRef}
        className="relative focus-visible:outline-1 focus-visible:outline-[var(--border-focus)]"
        {...(on && {
          tabIndex: 0,
          role: "group",
          "aria-label": "Reading loupe. Arrow keys move it, Escape closes it.",
          style: { touchAction: "none" },
          onPointerMove: fromPointer,
          onPointerDown: fromPointer,
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === "Escape") {
              setOn(false);
              toggleRef.current?.focus();
              return;
            }
            const step = e.shiftKey ? 96 : 24;
            const delta = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            }[e.key];
            if (!delta) return;
            e.preventDefault();
            move(point.current.x + delta[0]!, point.current.y + delta[1]!);
            lensRef.current?.scrollIntoView({ block: "nearest" });
          },
        })}
      >
        <div ref={sourceRef}>{children}</div>
        {on && (
          <div ref={lensRef} className="sg-lens" style={{ width: SIZE, height: SIZE }} aria-hidden="true" inert>
            <div ref={zoomRef} className="absolute left-0 top-0 origin-top-left" />
          </div>
        )}
      </div>
    </div>
  );
}
