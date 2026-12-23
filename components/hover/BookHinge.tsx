import React from "react";

/** The cover swings open when the surrounding link is hovered, focused or pressed. */
export function BookHinge({ children, inside }: { children: React.ReactNode; inside: React.ReactNode }) {
  return (
    <div className="sg-hinge">
      <div className="sg-hinge-inside" aria-hidden="true">
        {inside}
      </div>
      <div className="sg-hinge-cover">{children}</div>
    </div>
  );
}
