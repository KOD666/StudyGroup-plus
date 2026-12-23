export const BACKGROUND_STYLES = [
  "ink-in-water",
  "none",
  "contour",
  "window-light",
  "halftone-lens",
  "concept-web",
  "voice-ribbons",
  "bending-ruled-paper",
  "ink-bloom",
  "graphite-flow",
  "glyph-tide",
  "lamp-dust",
  "growth-rings",
] as const;

export type BackgroundStyle = (typeof BACKGROUND_STYLES)[number];

export const DEFAULT_BACKGROUND_STYLE: BackgroundStyle = "ink-in-water";

export const BACKGROUND_META: Record<
  BackgroundStyle,
  { label: string; group: "Default" | "Lab" | "Atelier"; description: string; heavy?: boolean }
> = {
  "ink-in-water": {
    label: "Ink in water",
    group: "Default",
    description: "Slow diffusing ink wash across paper",
  },
  none: {
    label: "Plain paper",
    group: "Default",
    description: "Flat solid surface with no motion",
  },
  contour: {
    label: "Contour",
    group: "Lab",
    description: "Topographic isolines drifting gently",
  },
  "window-light": {
    label: "Window light",
    group: "Lab",
    description: "Soft angled daylight shafts across the page",
  },
  "halftone-lens": {
    label: "Halftone lens",
    group: "Lab",
    description: "Riso dot matrix responsive to pointer focus",
  },
  "concept-web": {
    label: "Concept web",
    group: "Lab",
    description: "Quiet graph of linked study nodes",
  },
  "voice-ribbons": {
    label: "Voice ribbons",
    group: "Lab",
    description: "Layered harmonic ink waves",
  },
  "bending-ruled-paper": {
    label: "Bending ruled paper",
    group: "Atelier",
    description: "Subtle notebook rules responding to scroll",
    heavy: true,
  },
  "ink-bloom": {
    label: "Ink bloom",
    group: "Atelier",
    description: "Organic radial ink pools settling outward",
    heavy: true,
  },
  "graphite-flow": {
    label: "Graphite flow",
    group: "Atelier",
    description: "Fine directional pencil grain streamlines",
    heavy: true,
  },
  "glyph-tide": {
    label: "Glyph tide",
    group: "Atelier",
    description: "Sparse typographic marks drifting in currents",
  },
  "lamp-dust": {
    label: "Lamp dust",
    group: "Atelier",
    description: "Weightless motes suspended in reading light",
  },
  "growth-rings": {
    label: "Growth rings",
    group: "Atelier",
    description: "Concentric archival rings pulsing slowly",
  },
};

export const COVER_STYLES = [
  "punch-card",
  "library-shelf",
  "cut-monogram",
  "molecule",
  "star-chart",
  "sound-print",
  "folded-paper",
  "postage-stamp",
  "contour",
  "orbit",
  "weave",
] as const;

export type CoverStyle = (typeof COVER_STYLES)[number];

export const DEFAULT_COVER_STYLE: CoverStyle = "punch-card";

export const COVER_META: Record<
  CoverStyle,
  { label: string; description: string }
> = {
  "punch-card": { label: "Punch card", description: "Seeded binary grid perforations" },
  "library-shelf": { label: "Library shelf", description: "Catalogued book spines" },
  "cut-monogram": { label: "Cut monogram", description: "Cropped editorial initial" },
  molecule: { label: "Molecule", description: "Bonded vertex cluster" },
  "star-chart": { label: "Star chart", description: "Constellation plot and arcs" },
  "sound-print": { label: "Sound print", description: "Symmetric waveform bars" },
  "folded-paper": { label: "Folded paper", description: "Crisp origami crease planes" },
  "postage-stamp": { label: "Postage stamp", description: "Perforated archival seal" },
  contour: { label: "Contour", description: "Topographic elevation rings" },
  orbit: { label: "Orbit", description: "Planetary ellipse tracks" },
  weave: { label: "Weave", description: "Interlaced textile pattern" },
};

const BACKGROUND_SET: ReadonlySet<string> = new Set(BACKGROUND_STYLES);
const COVER_SET: ReadonlySet<string> = new Set(COVER_STYLES);

export function isValidBackgroundStyle(value: unknown): value is BackgroundStyle {
  return typeof value === "string" && BACKGROUND_SET.has(value);
}

export function isValidCoverStyle(value: unknown): value is CoverStyle {
  return typeof value === "string" && COVER_SET.has(value);
}

export function resolveBackgroundStyle(value: unknown): BackgroundStyle {
  return isValidBackgroundStyle(value) ? value : DEFAULT_BACKGROUND_STYLE;
}

export function resolveCoverStyle(value: unknown): CoverStyle {
  return isValidCoverStyle(value) ? value : DEFAULT_COVER_STYLE;
}

export interface UserPreferences {
  background: BackgroundStyle;
}

export const BACKGROUND_STORAGE_KEY = "sg-background-style";
export const BACKGROUND_CHANGE_EVENT = "sg:background-change";

export function readCachedBackground(): BackgroundStyle {
  if (typeof window === "undefined") return DEFAULT_BACKGROUND_STYLE;
  try {
    return resolveBackgroundStyle(window.localStorage.getItem(BACKGROUND_STORAGE_KEY));
  } catch {
    return DEFAULT_BACKGROUND_STYLE;
  }
}

export function writeCachedBackground(style: BackgroundStyle): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BACKGROUND_STORAGE_KEY, style);
    window.dispatchEvent(new CustomEvent<BackgroundStyle>(BACKGROUND_CHANGE_EVENT, { detail: style }));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}
