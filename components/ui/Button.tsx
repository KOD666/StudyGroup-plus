"use client";

import React from "react";
import { fillIn, fillOut } from "@/components/hover/directional-fill";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "editorial"
  | "forest";
export type ButtonSize = "sm" | "md" | "lg";
export type ButtonStatus = "idle" | "busy" | "done";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
  iconPosition?: "left" | "right";
  isLoading?: boolean;
  status?: ButtonStatus;
  doneLabel?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = "primary",
      size = "md",
      icon,
      iconPosition = "left",
      isLoading = false,
      status,
      doneLabel = "Done",
      className = "",
      disabled,
      onPointerEnter,
      onPointerLeave,
      ...props
    },
    ref
  ) => {
    const effectiveStatus: ButtonStatus =
      status ?? (isLoading ? "busy" : "idle");

    const sizeClasses = {
      sm: "text-xs px-3 py-2 gap-2 h-8 font-medium",
      md: "text-sm px-4 py-2 gap-2 h-10 font-medium",
      lg: "text-base px-6 py-2 gap-2 h-12 font-medium",
    }[size];

    // DESIGN.md §5: Primary button inverts on hover over --dur-fast --ease-out-quart. Press scales to 0.97.
    // Secondary/ghost has no fill at rest; hover adds --bg-elevated fill only.
    const variantClasses = {
      primary:
        "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--border-focus)] active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] rounded-[var(--radius-button)]",
      secondary:
        "bg-transparent text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--border-hover)] active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] rounded-[var(--radius-button)]",
      ghost:
        "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] rounded-[var(--radius-button)]",
      forest:
        "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--invert-bg)] hover:text-[var(--invert-text)] active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] rounded-[var(--radius-button)]",
      editorial:
        "bg-transparent text-[var(--text-primary)] hover:text-[var(--text-secondary)] border-0 p-0 h-auto font-mono text-xs tracking-[0.02em] relative group transition-colors duration-[var(--dur-fast)]",
    }[variant];

    const idleContent = (
      <>
        {icon && iconPosition === "left" && (
          <span className="inline-flex shrink-0">{icon}</span>
        )}
        <span className="relative">
          {children}
          {variant === "editorial" && (
            <span className="absolute bottom-0 left-0 w-full h-[1px] bg-current scale-x-0 origin-left transition-transform duration-200 ease-[var(--ease-out-quart)] group-hover:scale-x-100" />
          )}
        </span>
        {icon && iconPosition === "right" && (
          <span className="inline-flex shrink-0">{icon}</span>
        )}
      </>
    );

    const isMorphMode = status !== undefined;
    const directional = variant === "primary" || variant === "secondary";

    return (
      <button
        ref={ref}
        disabled={disabled || effectiveStatus === "busy"}
        data-cursor-invert="true"
        data-status={effectiveStatus}
        className={`cursor-element inline-flex items-center justify-center cursor-pointer select-none font-sans disabled:opacity-40 disabled:cursor-not-allowed shadow-none ${
          effectiveStatus === "done" ? "pointer-events-none" : ""
        } ${variant === "editorial" ? "" : sizeClasses} ${directional ? "sg-dir" : ""} ${variantClasses} ${className}`}
        {...props}
        onPointerEnter={(e) => {
          if (directional) fillIn(e);
          onPointerEnter?.(e);
        }}
        onPointerLeave={(e) => {
          if (directional) fillOut(e);
          onPointerLeave?.(e);
        }}
      >
        {isMorphMode ? (
          <span className="grid place-items-center">
            <span
              aria-hidden={effectiveStatus !== "idle"}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] ${
                effectiveStatus === "idle"
                  ? "opacity-100 translate-y-0"
                  : "opacity-0 translate-y-1.5 pointer-events-none"
              }`}
            >
              {idleContent}
            </span>

            <span
              aria-hidden={effectiveStatus !== "busy"}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-1 whitespace-nowrap transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] ${
                effectiveStatus === "busy"
                  ? "opacity-100 translate-y-0"
                  : "opacity-0 translate-y-1.5 pointer-events-none"
              }`}
              aria-label="Loading"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-1" />
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-2" />
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-3" />
            </span>

            <span
              aria-hidden={effectiveStatus !== "done"}
              className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 whitespace-nowrap transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out-quart)] ${
                effectiveStatus === "done"
                  ? "opacity-100 translate-y-0 sg-check-draw"
                  : "opacity-0 translate-y-1.5 pointer-events-none"
              }`}
            >
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path className="sg-check-path" d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              <span>{doneLabel}</span>
            </span>
          </span>
        ) : effectiveStatus === "busy" ? (
          /* DESIGN.md §5: 3-dot pulse rather than a spinner */
          <span
            className="inline-flex items-center gap-1 py-1"
            aria-label="Loading"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-1" />
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-2" />
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-busy-dot-3" />
          </span>
        ) : (
          idleContent
        )}
      </button>
    );
  }
);

Button.displayName = "Button";
