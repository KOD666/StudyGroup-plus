"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import {
  BACKGROUND_CHANGE_EVENT,
  BACKGROUND_META,
  BACKGROUND_STORAGE_KEY,
  readCachedBackground,
  resolveBackgroundStyle,
  writeCachedBackground,
  type BackgroundStyle,
} from "@/lib/theme-options";
import {
  createPaletteFromStyles,
  type BackgroundPalette,
  type BackgroundRenderer,
  type PointerState,
} from "./renderers/types";

interface DeviceProfile {
  isMobile: boolean;
  isLowPower: boolean;
}

function getDeviceProfile(): DeviceProfile {
  if (typeof window === "undefined") {
    return { isMobile: false, isLowPower: false };
  }
  const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
  const isMobile = window.innerWidth < 768 || coarsePointer;

  const nav = window.navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const lowCores =
    typeof nav.hardwareConcurrency === "number" &&
    nav.hardwareConcurrency > 0 &&
    nav.hardwareConcurrency <= 4;
  const lowMemory =
    typeof nav.deviceMemory === "number" &&
    nav.deviceMemory > 0 &&
    nav.deviceMemory <= 4;
  const saveData = Boolean(nav.connection?.saveData);

  return {
    isMobile,
    isLowPower: lowCores || lowMemory || saveData,
  };
}

function readDocumentPalette(): BackgroundPalette {
  const root = document.documentElement;
  const dataTheme = root.getAttribute("data-theme");
  const isDark =
    dataTheme === "dark" ||
    (dataTheme !== "light" && root.classList.contains("dark"));
  const styles = window.getComputedStyle(root);
  return createPaletteFromStyles(styles, isDark);
}

function computeDprCap(
  style: BackgroundStyle,
  profile: DeviceProfile
): number {
  const isHeavy = Boolean(BACKGROUND_META[style].heavy);
  if (profile.isMobile || profile.isLowPower || isHeavy) {
    return 1;
  }
  return Math.min(window.devicePixelRatio || 1, 1.5);
}

export function BackgroundEngine() {
  const { isLoaded, isSignedIn } = useAuth();
  const [style, setStyle] = useState<BackgroundStyle | null>(null);
  const [force2DFallback, setForce2DFallback] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BackgroundRenderer | null>(null);
  const userOverrodeRef = useRef(false);

  // Hydrate cached style on client and listen for preference changes.
  useEffect(() => {
    setStyle(readCachedBackground());

    const handleBackgroundChange = (event: Event) => {
      userOverrodeRef.current = true;
      const detail = (event as CustomEvent<unknown>).detail;
      const next =
        detail !== undefined ? resolveBackgroundStyle(detail) : readCachedBackground();
      setStyle(next);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === BACKGROUND_STORAGE_KEY) {
        userOverrodeRef.current = true;
        setStyle(resolveBackgroundStyle(event.newValue));
      }
    };

    window.addEventListener(BACKGROUND_CHANGE_EVENT, handleBackgroundChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(BACKGROUND_CHANGE_EVENT, handleBackgroundChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  // Sync from server preferences only when signed in (never triggers 401 for guests).
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    const controller = new AbortController();
    fetch("/api/users/preferences", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          preferences?: { background?: unknown };
        };
      })
      .then((data) => {
        if (!data || controller.signal.aborted || userOverrodeRef.current) {
          return;
        }
        const resolved = resolveBackgroundStyle(data.preferences?.background);
        writeCachedBackground(resolved);
        setStyle(resolved);
      })
      .catch(() => {
        // Ignore aborts and transient network failures silently.
      });

    return () => {
      controller.abort();
    };
  }, [isLoaded, isSignedIn]);

  // Mount and drive the active renderer cleanly with zero leaked contexts.
  useEffect(() => {
    if (!style || style === "none") {
      if (rendererRef.current) {
        rendererRef.current.dispose();
        rendererRef.current = null;
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let rafId: number | null = null;
    let elapsedMs = 0;
    let lastTimestamp: number | null = null;

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let isReducedMotion = mediaQuery.matches;
    let isHidden = document.hidden;
    let profile = getDeviceProfile();

    const pointer: PointerState = {
      x: 0.5,
      y: 0.5,
      vx: 0,
      vy: 0,
      active: false,
    };

    const drawStaticFrame = () => {
      const activeRenderer = rendererRef.current;
      if (!activeRenderer) return;
      activeRenderer.render(0, pointer, window.scrollY || 0, true);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTimestamp = null;
    };

    const tick = (timestamp: number) => {
      rafId = null;
      if (cancelled || isHidden || isReducedMotion) return;

      const activeRenderer = rendererRef.current;
      if (!activeRenderer) return;

      if (lastTimestamp === null) {
        lastTimestamp = timestamp;
      }
      // Clamp frame delta to avoid jumps after tab wake-ups
      const dt = Math.min(timestamp - lastTimestamp, 64);
      lastTimestamp = timestamp;
      elapsedMs += Math.max(0, dt);

      activeRenderer.render(elapsedMs, pointer, window.scrollY || 0, false);
      rafId = window.requestAnimationFrame(tick);
    };

    const syncPlayback = () => {
      if (cancelled || !rendererRef.current) return;
      if (isReducedMotion) {
        stopLoop();
        drawStaticFrame();
        return;
      }
      if (isHidden) {
        stopLoop();
        return;
      }
      if (rafId === null) {
        lastTimestamp = null;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleResize = () => {
      const activeRenderer = rendererRef.current;
      if (!activeRenderer) return;
      profile = getDeviceProfile();
      const dpr = computeDprCap(style, profile);
      activeRenderer.resize(window.innerWidth, window.innerHeight, dpr);
      if (isReducedMotion || isHidden) {
        drawStaticFrame();
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      const nx = event.clientX / w;
      const ny = event.clientY / h;
      pointer.vx = nx - pointer.x;
      pointer.vy = ny - pointer.y;
      pointer.x = nx;
      pointer.y = ny;
      pointer.active = true;
    };

    const handlePointerLeave = () => {
      pointer.active = false;
      pointer.vx = 0;
      pointer.vy = 0;
    };

    const handleVisibilityChange = () => {
      isHidden = document.hidden;
      syncPlayback();
    };

    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      isReducedMotion = event.matches;
      syncPlayback();
    };

    const themeObserver = new MutationObserver(() => {
      const activeRenderer = rendererRef.current;
      if (!activeRenderer) return;
      activeRenderer.updatePalette?.(readDocumentPalette());
      if (isReducedMotion || isHidden) {
        drawStaticFrame();
      }
    });

    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    let resizeRaf: number | null = null;
    const onWindowResize = () => {
      if (resizeRaf !== null) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        handleResize();
      });
    };

    window.addEventListener("resize", onWindowResize, { passive: true });
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("pointerleave", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    mediaQuery.addEventListener("change", handleReducedMotionChange);

    // Dynamic import keeps canvas/shader modules out of the initial route bundle.
    void import("./renderers/registry").then(({ createBackgroundRenderer }) => {
      if (cancelled) return;

      const palette = readDocumentPalette();
      const renderer = createBackgroundRenderer(style, canvas, palette, {
        isMobile: profile.isMobile,
        isLowPower: profile.isLowPower,
        force2DFallback: style === "ink-in-water" && force2DFallback,
        onWebGLContextLost: () => {
          if (!cancelled && style === "ink-in-water") {
            setForce2DFallback(true);
          }
        },
      });

      if (!renderer) return;

      rendererRef.current = renderer;
      renderer.resize(
        window.innerWidth,
        window.innerHeight,
        computeDprCap(style, profile)
      );

      if (isReducedMotion) {
        drawStaticFrame();
      } else {
        renderer.render(0, pointer, window.scrollY || 0, false);
        syncPlayback();
      }
    });

    return () => {
      cancelled = true;
      stopLoop();
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf);
      }
      themeObserver.disconnect();
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      mediaQuery.removeEventListener("change", handleReducedMotionChange);
      if (rendererRef.current) {
        rendererRef.current.dispose();
        rendererRef.current = null;
      }
    };
  }, [style, force2DFallback]);

  const showCanvas = style !== null && style !== "none";
  const canvasMode =
    style === "ink-in-water" && !force2DFallback ? "webgl" : "2d";

  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      aria-hidden="true"
    >
      {showCanvas && (
        <canvas
          key={canvasMode}
          ref={canvasRef}
          className="block h-full w-full"
        />
      )}
      {/* Quiet text-protect wash layer preserves AA+ foreground legibility */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 85% 75% at 50% 45%, color-mix(in srgb, var(--bg-primary) 12%, transparent) 0%, color-mix(in srgb, var(--bg-primary) 3%, transparent) 100%)",
        }}
      />
    </div>
  );
}
