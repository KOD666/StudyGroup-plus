"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { flushSync } from "react-dom";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export interface ThemeToggleOrigin {
  x?: number;
  y?: number;
}

interface ThemeContextType {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
  toggleTheme: (origin?: ThemeToggleOrigin) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const STORAGE_KEY = "studygroup_theme";

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("system");
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>("light");
  const [mounted, setMounted] = useState(false);

  // Apply theme to DOM
  const applyTheme = useCallback((targetTheme: Theme) => {
    const resolved: ResolvedTheme =
      targetTheme === "system" ? getSystemTheme() : targetTheme;
    setResolvedTheme(resolved);

    if (typeof document !== "undefined") {
      const root = document.documentElement;
      if (resolved === "dark") {
        root.classList.add("dark");
        root.setAttribute("data-theme", "dark");
        root.style.colorScheme = "dark";
      } else {
        root.classList.remove("dark");
        root.setAttribute("data-theme", "light");
        root.style.colorScheme = "light";
      }
    }
  }, []);

  // Initialize theme from localStorage on mount
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(STORAGE_KEY) as Theme | null;
      const initialTheme: Theme =
        savedTheme && ["light", "dark", "system"].includes(savedTheme)
          ? savedTheme
          : "system";

      setThemeState(initialTheme);
      applyTheme(initialTheme);
    } catch {
      applyTheme("system");
    } finally {
      setMounted(true);
    }
  }, [applyTheme]);

  // Listen for system theme changes if theme === "system"
  useEffect(() => {
    if (!mounted || theme !== "system") return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      applyTheme("system");
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [mounted, theme, applyTheme]);

  const setTheme = useCallback(
    (newTheme: Theme) => {
      setThemeState(newTheme);
      try {
        localStorage.setItem(STORAGE_KEY, newTheme);
      } catch {
        // Ignore storage errors (e.g. incognito restrictions)
      }
      applyTheme(newTheme);
    },
    [applyTheme]
  );

  const toggleTheme = useCallback(
    (origin?: ThemeToggleOrigin) => {
      const nextTheme: Theme = resolvedTheme === "dark" ? "light" : "dark";
      if (typeof document === "undefined" || typeof window === "undefined") {
        setTheme(nextTheme);
        return;
      }

      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready?: Promise<void>;
          finished?: Promise<void>;
        };
      };

      if (!doc.startViewTransition || prefersReducedMotion()) {
        setTheme(nextTheme);
        return;
      }

      const x =
        typeof origin?.x === "number" && Number.isFinite(origin.x)
          ? origin.x
          : window.innerWidth / 2;
      const y =
        typeof origin?.y === "number" && Number.isFinite(origin.y)
          ? origin.y
          : window.innerHeight / 2;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      let transition:
        | { ready?: Promise<void>; finished?: Promise<void> }
        | undefined;
      try {
        transition = doc.startViewTransition(() => {
          flushSync(() => {
            setTheme(nextTheme);
          });
        });
      } catch {
        setTheme(nextTheme);
        return;
      }

      if (transition?.finished && typeof transition.finished.catch === "function") {
        transition.finished.catch(() => {
          // Ignore aborted view transitions
        });
      }

      if (transition?.ready && typeof transition.ready.then === "function") {
        transition.ready
          .then(() => {
            if (typeof document.documentElement.animate !== "function") return;
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 650,
                easing: "cubic-bezier(0.16, 1, 0.3, 1)",
                pseudoElement: "::view-transition-new(root)",
              }
            );
          })
          .catch(() => {
            // Ignore aborted transitions
          });
      }
    },
    [resolvedTheme, setTheme]
  );

  return (
    <ThemeContext.Provider
      value={{ theme, resolvedTheme, setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
