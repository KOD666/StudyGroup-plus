"use client";

import React, { useState } from "react";

export function MarkReviewedButton({ assetId }: { assetId: string }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");

  async function mark() {
    setState("saving");
    try {
      const res = await fetch(`/api/assets/${assetId}/review`, { method: "POST" });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <button
      type="button"
      onClick={mark}
      disabled={state === "saving" || state === "done"}
      aria-live="polite"
      className="px-2 py-0.5 rounded-[var(--radius-button)] bg-[var(--bg-inset)] border border-[var(--border-hairline)] text-[var(--text-primary)] font-medium cursor-pointer disabled:cursor-default"
    >
      {state === "done"
        ? "✓ Reviewed"
        : state === "saving"
          ? "Saving…"
          : state === "error"
            ? "Failed, retry"
            : "Mark reviewed"}
    </button>
  );
}
