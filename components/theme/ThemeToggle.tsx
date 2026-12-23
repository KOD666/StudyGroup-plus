"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";

interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
  size?: "sm" | "md";
}

export function ThemeToggle({
  className = "",
  showLabel = false,
  size = "md",
}: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted ? resolvedTheme === "dark" : false;

  const sizeClasses = {
    sm: "p-2 text-xs gap-2",
    md: "p-2 text-xs sm:text-sm gap-2",
  }[size];

  const iconSizes = {
    sm: "w-3.5 h-3.5",
    md: "w-4 h-4",
  }[size];

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || rect.left + rect.width / 2;
    const y = e.clientY || rect.top + rect.height / 2;
    toggleTheme({ x, y });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={
        isDark
          ? "Dark mode active. Switch to light mode"
          : "Light mode active. Switch to dark mode"
      }
      className={`relative inline-flex items-center justify-center rounded-[var(--radius-button)] border border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-overlay)] transition-colors duration-[var(--dur-fast)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-primary)] ${sizeClasses} ${className}`}
    >
      <span className="relative flex items-center justify-center">
        <Sun
          className={`${iconSizes} hidden dark:block text-[var(--text-primary)]`}
          aria-hidden="true"
        />
        <Moon
          className={`${iconSizes} block dark:hidden text-[var(--text-primary)]`}
          aria-hidden="true"
        />
      </span>

      {showLabel && (
        <span className="font-mono text-xs" suppressHydrationWarning>
          {mounted ? (isDark ? "Light Mode" : "Dark Mode") : "Theme"}
        </span>
      )}
    </button>
  );
}
