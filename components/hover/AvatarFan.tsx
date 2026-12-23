"use client";

import React, { useState } from "react";

/** Stacked member initials that fan out on hover, focus or tap. */
export function AvatarFan({ members }: { members: { id: string; name: string; role: string }[] }) {
  const [open, setOpen] = useState(false);
  const shown = members.slice(0, 5);

  return (
    <button
      type="button"
      className="sg-fan"
      data-open={open}
      aria-pressed={open}
      aria-label={`Members: ${shown.map((m) => `${m.name} (${m.role})`).join(", ")}`}
      onClick={() => setOpen((v) => !v)}
      onBlur={() => setOpen(false)}
      // Room for the spread, so the fan never covers the text beside it.
      style={{ paddingRight: `${Math.max(0, shown.length - 1) * 0.75}rem` }}
    >
      {shown.map((m, i) => (
        <span
          key={m.id}
          title={`${m.name} (${m.role})`}
          style={{ "--sg-i": i, "--sg-tilt": `${i % 2 ? 5 : -4}deg` } as React.CSSProperties}
        >
          {m.name.substring(0, 2).toUpperCase()}
        </span>
      ))}
    </button>
  );
}
