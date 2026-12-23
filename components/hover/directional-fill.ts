import type { PointerEvent } from "react";

/** Where the fill sits when it is just outside the edge the pointer crossed. */
function edge(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  const x = (e.clientX - r.left - r.width / 2) / r.width;
  const y = (e.clientY - r.top - r.height / 2) / r.height;
  return Math.abs(x) > Math.abs(y)
    ? `translate(${x > 0 ? 101 : -101}%, 0)`
    : `translate(0, ${y > 0 ? 101 : -101}%)`;
}

function slide(e: PointerEvent<HTMLElement>, entering: boolean) {
  const el = e.currentTarget;
  if (!entering) el.removeAttribute("data-fill");
  if (e.pointerType !== "mouse" || (el as HTMLButtonElement).disabled) return;
  if (entering) el.setAttribute("data-fill", "");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const out = { transform: edge(e) };
  const full = { transform: "translate(0, 0)" };
  el.animate?.(entering ? [out, full] : [full, out], {
    pseudoElement: "::before",
    duration: 450,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  });
}

export const fillIn = (e: PointerEvent<HTMLElement>) => slide(e, true);
export const fillOut = (e: PointerEvent<HTMLElement>) => slide(e, false);
