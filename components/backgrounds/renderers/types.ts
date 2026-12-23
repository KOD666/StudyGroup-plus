export type RgbTuple = readonly [number, number, number];

export interface BackgroundPalette {
  bgPrimary: string;
  bgInset: string;
  bgElevated: string;
  textPrimary: string;
  textSecondary: string;
  accentWarm: string;
  borderHairline: string;
  bgPrimaryRgb: RgbTuple;
  bgInsetRgb: RgbTuple;
  textPrimaryRgb: RgbTuple;
  textSecondaryRgb: RgbTuple;
  accentWarmRgb: RgbTuple;
  isDark: boolean;
}

export interface PointerState {
  /** Normalized horizontal coordinate in [0, 1]. */
  x: number;
  /** Normalized vertical coordinate in [0, 1]. */
  y: number;
  /** Normalized horizontal velocity. */
  vx: number;
  /** Normalized vertical velocity. */
  vy: number;
  /** Whether the pointer is actively inside the viewport. */
  active: boolean;
}

export interface RendererOptions {
  isMobile: boolean;
  isLowPower: boolean;
  force2DFallback?: boolean;
  onWebGLContextLost?: () => void;
}

export interface RendererContext {
  canvas: HTMLCanvasElement;
  palette: BackgroundPalette;
  isMobile: boolean;
  isLowPower: boolean;
}

export interface BackgroundRenderer {
  render: (
    frameTimeMs: number,
    pointer: PointerState,
    scrollY: number,
    isReducedMotion: boolean
  ) => void;
  resize: (width: number, height: number, dpr: number) => void;
  updatePalette?: (palette: BackgroundPalette) => void;
  dispose: () => void;
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function rgba(rgb: RgbTuple, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1).toFixed(4)})`;
}

export function rgbToGl(rgb: RgbTuple): [number, number, number] {
  return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
}

export function parseColorToRgb(
  input: string,
  fallback: RgbTuple
): RgbTuple {
  const trimmed = input.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = Number.parseInt(`${hex[0] ?? "0"}${hex[0] ?? "0"}`, 16);
      const g = Number.parseInt(`${hex[1] ?? "0"}${hex[1] ?? "0"}`, 16);
      const b = Number.parseInt(`${hex[2] ?? "0"}${hex[2] ?? "0"}`, 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r, g, b];
      }
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r, g, b];
      }
    }
    return fallback;
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i
  );
  if (rgbMatch) {
    const r = clamp(Math.round(Number(rgbMatch[1])), 0, 255);
    const g = clamp(Math.round(Number(rgbMatch[2])), 0, 255);
    const b = clamp(Math.round(Number(rgbMatch[3])), 0, 255);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }

  return fallback;
}

export function createPaletteFromStyles(
  styles: CSSStyleDeclaration | null,
  isDark: boolean
): BackgroundPalette {
  const defaultBg: RgbTuple = isDark ? [10, 10, 10] : [243, 244, 241];
  const defaultInset: RgbTuple = isDark ? [5, 5, 5] : [232, 234, 229];
  const defaultPrimary: RgbTuple = isDark ? [237, 237, 237] : [22, 38, 122];
  const defaultSecondary: RgbTuple = isDark ? [138, 138, 138] : [74, 86, 153];
  const defaultWarm: RgbTuple = [255, 90, 54];

  const getVar = (name: string, fallback: string): string => {
    const value = styles?.getPropertyValue(name).trim();
    return value || fallback;
  };

  const bgPrimary = getVar(
    "--bg-primary",
    isDark ? "#0a0a0a" : "#f3f4f1"
  );
  const bgInset = getVar("--bg-inset", isDark ? "#050505" : "#e8eae5");
  const bgElevated = getVar(
    "--bg-elevated",
    isDark ? "#141414" : "#fafbf8"
  );
  const textPrimary = getVar(
    "--text-primary",
    isDark ? "#ededed" : "#16267a"
  );
  const textSecondary = getVar(
    "--text-secondary",
    isDark ? "#8a8a8a" : "#4a5699"
  );
  const accentWarm = getVar("--accent-warm", "#ff5a36");
  const borderHairline = getVar(
    "--border-hairline",
    isDark ? "rgba(237, 237, 237, 0.08)" : "rgba(22, 38, 122, 0.12)"
  );

  return {
    bgPrimary,
    bgInset,
    bgElevated,
    textPrimary,
    textSecondary,
    accentWarm,
    borderHairline,
    bgPrimaryRgb: parseColorToRgb(bgPrimary, defaultBg),
    bgInsetRgb: parseColorToRgb(bgInset, defaultInset),
    textPrimaryRgb: parseColorToRgb(textPrimary, defaultPrimary),
    textSecondaryRgb: parseColorToRgb(textSecondary, defaultSecondary),
    accentWarmRgb: parseColorToRgb(accentWarm, defaultWarm),
    isDark,
  };
}

/** Deterministic PRNG (Mulberry32) for repeatable editorial layouts. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast smooth 2D hash in [0, 1]. */
export function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Smooth 2D value noise in [0, 1]. */
export function noise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

/** Low-cost fractal Brownian motion helper for 2D canvas renderers. */
export function fbm2D(x: number, y: number, octaves = 3): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;

  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * noise2D(x * frequency, y * frequency);
    norm += amplitude;
    frequency *= 2.02;
    amplitude *= 0.5;
  }

  return norm > 0 ? value / norm : 0;
}

/** Resize a 2D canvas backing store cleanly while keeping CSS dimensions crisp. */
export function resizeCanvas2D(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number
): void {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const safeDpr = Math.max(1, dpr);

  const targetW = Math.max(1, Math.round(safeW * safeDpr));
  const targetH = Math.max(1, Math.round(safeH * safeDpr));

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
}
