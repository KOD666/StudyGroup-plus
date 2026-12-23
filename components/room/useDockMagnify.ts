"use client";

import React from "react";

const REACH = 120;
const GROW = 0.3;

/** Scale for a dock key whose centre is `distance` px from the pointer. */
export function magnifyScale(distance: number): number {
  return 1 + GROW * Math.max(0, 1 - Math.abs(distance) / REACH) ** 2;
}

function reset(dock: HTMLElement) {
  dock.querySelectorAll<HTMLElement>(":scope > button").forEach((key) => {
    key.style.scale = "";
    key.style.translate = "";
  });
}

/**
 * Pointer handlers for the call dock. Uses the `scale`/`translate` properties so
 * layout never moves and framer-motion's `transform` tap effect still composes.
 */
export function useDockMagnify(disabled: boolean) {
  return {
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      if (disabled || e.pointerType === "touch") return;
      e.currentTarget
        .querySelectorAll<HTMLElement>(":scope > button")
        .forEach((key) => {
          const r = key.getBoundingClientRect();
          const s = magnifyScale(e.clientX - (r.left + r.width / 2));
          key.style.scale = s.toFixed(3);
          key.style.translate = `0 ${(-(s - 1) * 10).toFixed(1)}px`;
        });
    },
    onPointerLeave(e: React.PointerEvent<HTMLElement>) {
      reset(e.currentTarget);
    },
  };
}
