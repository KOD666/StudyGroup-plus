import type { PointerEvent } from "react";

/** Spread on any element with `sg-ink`: the wash starts where the pointer entered. */
export function setInkOrigin(e: PointerEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--sg-x", `${e.clientX - box.left}px`);
  e.currentTarget.style.setProperty("--sg-y", `${e.clientY - box.top}px`);
}
