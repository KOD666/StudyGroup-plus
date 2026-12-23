import { BACKGROUND_STYLES, type BackgroundStyle } from "@/lib/theme-options";
import { createInkInWaterRenderer } from "./inkInWater";
import { createLabRenderer } from "./labRenderers";
import { createAtelierRenderer } from "./atelierRenderers";
import type {
  BackgroundPalette,
  BackgroundRenderer,
  RendererOptions,
} from "./types";

export const REGISTERED_BACKGROUND_STYLES: readonly BackgroundStyle[] =
  BACKGROUND_STYLES;

export function createBackgroundRenderer(
  style: BackgroundStyle,
  canvas: HTMLCanvasElement,
  palette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer | null {
  switch (style) {
    case "none":
      return null;
    case "ink-in-water":
      return createInkInWaterRenderer(canvas, palette, options);
    case "contour":
    case "window-light":
    case "halftone-lens":
    case "concept-web":
    case "voice-ribbons":
      return createLabRenderer(style, canvas, palette, options);
    case "bending-ruled-paper":
    case "ink-bloom":
    case "graphite-flow":
    case "glyph-tide":
    case "lamp-dust":
    case "growth-rings":
      return createAtelierRenderer(style, canvas, palette, options);
  }
}
