import {
  clamp,
  createSeededRandom,
  lerp,
  resizeCanvas2D,
  rgba,
  type BackgroundPalette,
  type BackgroundRenderer,
  type PointerState,
  type RendererOptions,
} from "./types";

export type LabBackgroundStyle =
  | "contour"
  | "window-light"
  | "halftone-lens"
  | "concept-web"
  | "voice-ribbons";

function createCanvas2DBase(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  draw: (
    ctx: CanvasRenderingContext2D,
    state: {
      width: number;
      height: number;
      palette: BackgroundPalette;
      frameTimeMs: number;
      pointer: PointerState;
      scrollY: number;
      isReducedMotion: boolean;
    }
  ) => void,
  onResize?: (width: number, height: number) => void
): BackgroundRenderer {
  const ctx = canvas.getContext("2d", { alpha: false });
  let palette = initialPalette;
  let width = 1;
  let height = 1;
  let disposed = false;

  return {
    render: (frameTimeMs, pointer, scrollY, isReducedMotion) => {
      if (disposed || !ctx) return;
      draw(ctx, {
        width,
        height,
        palette,
        frameTimeMs,
        pointer,
        scrollY,
        isReducedMotion,
      });
    },
    resize: (nextWidth, nextHeight, dpr) => {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      if (ctx) {
        resizeCanvas2D(canvas, ctx, width, height, dpr);
      }
      onResize?.(width, height);
    },
    updatePalette: (nextPalette) => {
      palette = nextPalette;
    },
    dispose: () => {
      disposed = true;
    },
  };
}

/** Topographic isolines drifting gently across archival paper or obsidian. */
function createContourRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrActive = 0;

  return createCanvas2DBase(
    canvas,
    initialPalette,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 12.0 : frameTimeMs * 0.00022 + 12.0;
      const smooth = isReducedMotion ? 1 : 0.06;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);
      ptrActive = lerp(ptrActive, pointer.active && !isReducedMotion ? 1 : 0, 0.07);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const lineCount = options.isMobile ? 14 : 22;
      const stepX = options.isMobile ? 26 : 20;
      const scrollPhase = scrollY * 0.0012;
      const baseAlpha = palette.isDark ? 0.085 : 0.1;

      const peaks = [
        {
          x: width * (0.28 + Math.sin(t * 0.65) * 0.05),
          y: height * (0.34 + Math.cos(t * 0.55) * 0.04),
          r: Math.min(width, height) * 0.42,
        },
        {
          x: width * (0.74 + Math.cos(t * 0.5) * 0.05),
          y: height * (0.64 + Math.sin(t * 0.45) * 0.04),
          r: Math.min(width, height) * 0.36,
        },
      ] as const;

      for (let i = 0; i < lineCount; i += 1) {
        const ratio = i / Math.max(1, lineCount - 1);
        const baseY = lerp(-40, height + 40, ratio);
        const isIndex = i % 5 === 0;

        ctx.strokeStyle = isIndex
          ? rgba(palette.textPrimaryRgb, baseAlpha * 1.45)
          : rgba(palette.textSecondaryRgb, baseAlpha);
        ctx.lineWidth = isIndex ? 1.15 : 0.75;
        ctx.beginPath();

        let started = false;
        for (let x = -stepX; x <= width + stepX; x += stepX) {
          const nx = x / Math.max(width, 1);
          const wave =
            Math.sin(nx * 5.2 + t + i * 0.28 + scrollPhase) * 24 +
            Math.cos(nx * 2.8 - t * 0.7 + i * 0.42) * 16 +
            Math.sin(nx * 9.5 + i * 0.18 - t * 0.4) * 6;

          let lift = 0;
          for (let p = 0; p < peaks.length; p += 1) {
            const peak = peaks[p];
            if (!peak) continue;
            const dx = x - peak.x;
            const dy = baseY - peak.y;
            const distSq = dx * dx + dy * dy;
            lift -= Math.exp(-distSq / (peak.r * peak.r * 0.42)) * 38;
          }

          if (ptrActive > 0.01) {
            const dx = x - ptrX * width;
            const dy = baseY - ptrY * height;
            const distSq = dx * dx + dy * dy;
            lift -= Math.exp(-distSq / (220 * 220)) * 22 * ptrActive;
          }

          const y = baseY + wave + lift;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }

      // Faint elevation registration ticks on peaks
      ctx.strokeStyle = rgba(palette.accentWarmRgb, palette.isDark ? 0.14 : 0.18);
      ctx.lineWidth = 1;
      for (let p = 0; p < peaks.length; p += 1) {
        const peak = peaks[p];
        if (!peak) continue;
        ctx.beginPath();
        ctx.moveTo(peak.x - 5, peak.y);
        ctx.lineTo(peak.x + 5, peak.y);
        ctx.moveTo(peak.x, peak.y - 5);
        ctx.lineTo(peak.x, peak.y + 5);
        ctx.stroke();
      }
    }
  );
}

/** Soft angled daylight shafts drifting across the reading surface. */
function createWindowLightRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrX = 0.5;

  const panes = [
    { offset: 0.06, width: 0.19, intensity: 1.0, drift: 0.018, phase: 0.0 },
    { offset: 0.30, width: 0.16, intensity: 0.78, drift: 0.015, phase: 1.3 },
    { offset: 0.52, width: 0.21, intensity: 0.88, drift: 0.02, phase: 2.6 },
    { offset: 0.78, width: 0.13, intensity: 0.62, drift: 0.014, phase: 4.1 },
  ] as const;

  return createCanvas2DBase(
    canvas,
    initialPalette,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 5.0 : frameTimeMs * 0.00016 + 5.0;
      ptrX = lerp(ptrX, pointer.x, isReducedMotion ? 1 : 0.04);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const skew = width * (0.28 + (ptrX - 0.5) * 0.05);
      const scrollShift = ((scrollY * 0.05) % width) * (options.isMobile ? 0.3 : 0.45);
      const beamColor = palette.isDark
        ? palette.textPrimaryRgb
        : palette.textPrimaryRgb;
      const baseAlpha = palette.isDark ? 0.05 : 0.048;

      ctx.save();
      for (let i = 0; i < panes.length; i += 1) {
        const pane = panes[i];
        if (!pane) continue;

        const sway = Math.sin(t + pane.phase) * pane.drift * width;
        const xTop = pane.offset * width + sway - scrollShift * 0.18;
        const paneW = pane.width * width;

        const grad = ctx.createLinearGradient(
          xTop,
          0,
          xTop + skew + paneW * 0.65,
          height
        );
        const peakAlpha = baseAlpha * pane.intensity;
        grad.addColorStop(0, rgba(beamColor, peakAlpha * 1.15));
        grad.addColorStop(0.45, rgba(beamColor, peakAlpha * 0.72));
        grad.addColorStop(1, rgba(beamColor, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(xTop, -20);
        ctx.lineTo(xTop + paneW, -20);
        ctx.lineTo(xTop + paneW + skew, height + 20);
        ctx.lineTo(xTop + skew - paneW * 0.08, height + 20);
        ctx.closePath();
        ctx.fill();

        // Subtle horizontal window sash bar
        const sashY = height * (0.34 + Math.cos(t * 0.6 + pane.phase) * 0.02);
        const sashAlpha = palette.isDark ? 0.045 : 0.05;
        ctx.fillStyle = rgba(palette.bgPrimaryRgb, sashAlpha * 6);
        ctx.beginPath();
        ctx.moveTo(xTop - 40, sashY);
        ctx.lineTo(xTop + paneW + skew + 40, sashY + height * 0.04);
        ctx.lineTo(xTop + paneW + skew + 40, sashY + height * 0.068);
        ctx.lineTo(xTop - 40, sashY + height * 0.028);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Warm ambient corner wash near top-left light source
      const glow = ctx.createRadialGradient(
        width * 0.15,
        0,
        10,
        width * 0.15,
        0,
        Math.max(width, height) * 0.72
      );
      glow.addColorStop(
        0,
        rgba(palette.accentWarmRgb, palette.isDark ? 0.028 : 0.036)
      );
      glow.addColorStop(1, rgba(palette.bgPrimaryRgb, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }
  );
}

/** Riso halftone dot matrix responsive to pointer focus. */
function createHalftoneLensRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrX = 0.56;
  let ptrY = 0.44;
  let ptrStrength = 0;

  return createCanvas2DBase(
    canvas,
    initialPalette,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 0 : frameTimeMs * 0.0005;
      const smooth = isReducedMotion ? 1 : 0.09;

      const targetX = pointer.active
        ? pointer.x
        : 0.5 + Math.sin(t * 0.42) * 0.18;
      const targetY = pointer.active
        ? pointer.y
        : 0.48 + Math.cos(t * 0.34) * 0.14;

      ptrX = lerp(ptrX, targetX, isReducedMotion ? 1 : smooth);
      ptrY = lerp(ptrY, targetY, isReducedMotion ? 1 : smooth);
      ptrStrength = lerp(
        ptrStrength,
        pointer.active || isReducedMotion ? 1 : 0.55,
        0.06
      );

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const spacing = options.isMobile || options.isLowPower ? 34 : 26;
      const lensRadius = Math.min(width, height) * 0.34;
      const fx = ptrX * width;
      const fy = ptrY * height;
      const yOffset = (scrollY * 0.15) % spacing;

      const baseRgb = palette.textPrimaryRgb;
      const warmRgb = palette.accentWarmRgb;
      const maxBaseAlpha = palette.isDark ? 0.11 : 0.125;

      const cols = Math.ceil(width / spacing) + 2;
      const rows = Math.ceil(height / spacing) + 2;

      for (let row = -1; row < rows; row += 1) {
        const isOdd = (row & 1) === 1;
        const y = row * spacing - yOffset;
        for (let col = -1; col < cols; col += 1) {
          const x = col * spacing + (isOdd ? spacing * 0.5 : 0);
          const dist = Math.hypot(x - fx, y - fy);
          const focus = clamp(1 - dist / lensRadius, 0, 1) * ptrStrength;
          const eased = focus * focus * (3 - 2 * focus);

          const ambientWave =
            Math.sin(x * 0.006 + t * 0.9) * Math.cos(y * 0.006 - t * 0.7) * 0.5 +
            0.5;
          const radius = 0.85 + ambientWave * 0.65 + eased * 3.1;

          if (eased > 0.38) {
            ctx.fillStyle = rgba(warmRgb, 0.08 + eased * 0.16);
          } else {
            ctx.fillStyle = rgba(
              baseRgb,
              maxBaseAlpha * (0.48 + ambientWave * 0.34 + eased * 0.75)
            );
          }

          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  );
}

interface ConceptNode {
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  radius: number;
  phase: number;
  speed: number;
  ampX: number;
  ampY: number;
  hollow: boolean;
}

/** Quiet graph of linked study nodes drifting calmly in formation. */
function createConceptWebRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const nodeCount = options.isMobile || options.isLowPower ? 24 : 42;
  const rng = createSeededRandom(202604);
  const nodes: ConceptNode[] = [];

  for (let i = 0; i < nodeCount; i += 1) {
    const ax = 0.06 + rng() * 0.88;
    const ay = 0.06 + rng() * 0.88;
    nodes.push({
      anchorX: ax,
      anchorY: ay,
      x: ax,
      y: ay,
      radius: 1.8 + rng() * 2.4,
      phase: rng() * Math.PI * 2,
      speed: 0.00018 + rng() * 0.00022,
      ampX: 0.015 + rng() * 0.025,
      ampY: 0.015 + rng() * 0.025,
      hollow: rng() > 0.55,
    });
  }

  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrActive = 0;

  return createCanvas2DBase(
    canvas,
    initialPalette,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 8500 : frameTimeMs + 8500;
      const smooth = isReducedMotion ? 1 : 0.08;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);
      ptrActive = lerp(ptrActive, pointer.active && !isReducedMotion ? 1 : 0, 0.07);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const maxDist = Math.min(width, height) * (options.isMobile ? 0.28 : 0.24);
      const maxDistSq = maxDist * maxDist;
      const scrollNorm = ((scrollY * 0.00018) % 1) * 0.08;
      const px = ptrX * width;
      const py = ptrY * height;

      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        node.x = (node.anchorX + Math.sin(t * node.speed + node.phase) * node.ampX) * width;
        const wrappedY =
          (node.anchorY + Math.cos(t * node.speed * 0.85 + node.phase) * node.ampY - scrollNorm + 1) %
          1;
        node.y = wrappedY * height;
      }

      // Draw edges
      const edgeBase = palette.isDark ? 0.095 : 0.11;
      ctx.lineWidth = 0.8;
      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i];
        if (!a) continue;
        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j];
          if (!b) continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > maxDistSq) continue;

          const closeness = 1 - Math.sqrt(distSq) / maxDist;
          let alpha = edgeBase * closeness;

          if (ptrActive > 0.01) {
            const mx = (a.x + b.x) * 0.5;
            const my = (a.y + b.y) * 0.5;
            const pd = Math.hypot(mx - px, my - py);
            if (pd < 180) {
              alpha += (1 - pd / 180) * 0.12 * ptrActive;
            }
          }

          ctx.strokeStyle = rgba(palette.textSecondaryRgb, alpha);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // Draw nodes
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (!node) continue;
        const pd = ptrActive > 0.01 ? Math.hypot(node.x - px, node.y - py) : 9999;
        const highlight = clamp(1 - pd / 170, 0, 1) * ptrActive;
        const nodeRgb =
          highlight > 0.35 ? palette.accentWarmRgb : palette.textPrimaryRgb;
        const alpha = (palette.isDark ? 0.16 : 0.2) + highlight * 0.24;

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + highlight * 1.6, 0, Math.PI * 2);
        if (node.hollow) {
          ctx.fillStyle = palette.bgPrimary;
          ctx.fill();
          ctx.strokeStyle = rgba(nodeRgb, alpha);
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.fillStyle = rgba(nodeRgb, alpha);
          ctx.fill();
        }
      }
    }
  );
}

/** Layered harmonic ink waves inspired by calm study voice ribbons. */
function createVoiceRibbonsRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrY = 0.5;
  let ptrX = 0.5;

  const ribbons = [
    { base: 0.28, amp: 0.042, freq: 1.8, speed: 0.42, phase: 0.2, warm: false },
    { base: 0.38, amp: 0.055, freq: 2.3, speed: -0.34, phase: 1.4, warm: false },
    { base: 0.50, amp: 0.068, freq: 1.6, speed: 0.28, phase: 2.5, warm: true },
    { base: 0.62, amp: 0.052, freq: 2.6, speed: -0.38, phase: 3.9, warm: false },
    { base: 0.74, amp: 0.044, freq: 2.1, speed: 0.31, phase: 5.1, warm: false },
  ] as const;

  return createCanvas2DBase(
    canvas,
    initialPalette,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 7.2 : frameTimeMs * 0.00055 + 7.2;
      const smooth = isReducedMotion ? 1 : 0.05;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const stepX = options.isMobile ? 24 : 16;
      const scrollPhase = scrollY * 0.0014;
      const ampScale = 0.85 + Math.abs(ptrY - 0.5) * 0.45;

      for (let i = 0; i < ribbons.length; i += 1) {
        const ribbon = ribbons[i];
        if (!ribbon) continue;

        const centerY = height * (ribbon.base + (ptrY - 0.5) * 0.03 * (i - 2));
        const rgb = ribbon.warm ? palette.accentWarmRgb : palette.textPrimaryRgb;
        const fillAlpha = ribbon.warm
          ? palette.isDark
            ? 0.022
            : 0.026
          : palette.isDark
            ? 0.026
            : 0.03;
        const strokeAlpha = ribbon.warm
          ? palette.isDark
            ? 0.12
            : 0.16
          : palette.isDark
            ? 0.1
            : 0.12;

        // Soft translucent ribbon body extending beneath harmonic curve
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width + stepX; x += stepX) {
          const nx = x / Math.max(width, 1);
          const envelope = Math.sin(nx * Math.PI);
          const wave =
            Math.sin(nx * Math.PI * 2 * ribbon.freq + t * ribbon.speed + ribbon.phase + scrollPhase) *
              height *
              ribbon.amp *
              ampScale +
            Math.cos(nx * Math.PI * 3.4 - t * ribbon.speed * 0.65 + ribbon.phase) *
              height *
              ribbon.amp *
              0.38;
          const ptrOffset = Math.exp(-Math.pow((nx - ptrX) * 3.2, 2)) * (ptrY - 0.5) * 28;
          ctx.lineTo(x, centerY + wave * (0.45 + envelope * 0.55) + ptrOffset);
        }
        ctx.lineTo(width, height);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, centerY - 60, 0, centerY + 140);
        grad.addColorStop(0, rgba(rgb, fillAlpha));
        grad.addColorStop(1, rgba(palette.bgPrimaryRgb, 0));
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp hairline ink crest
        ctx.beginPath();
        for (let x = 0; x <= width + stepX; x += stepX) {
          const nx = x / Math.max(width, 1);
          const envelope = Math.sin(nx * Math.PI);
          const wave =
            Math.sin(nx * Math.PI * 2 * ribbon.freq + t * ribbon.speed + ribbon.phase + scrollPhase) *
              height *
              ribbon.amp *
              ampScale +
            Math.cos(nx * Math.PI * 3.4 - t * ribbon.speed * 0.65 + ribbon.phase) *
              height *
              ribbon.amp *
              0.38;
          const ptrOffset = Math.exp(-Math.pow((nx - ptrX) * 3.2, 2)) * (ptrY - 0.5) * 28;
          const y = centerY + wave * (0.45 + envelope * 0.55) + ptrOffset;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(rgb, strokeAlpha);
        ctx.lineWidth = ribbon.warm ? 1.1 : 0.85;
        ctx.stroke();
      }
    }
  );
}

export function createLabRenderer(
  style: LabBackgroundStyle,
  canvas: HTMLCanvasElement,
  palette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  switch (style) {
    case "contour":
      return createContourRenderer(canvas, palette, options);
    case "window-light":
      return createWindowLightRenderer(canvas, palette, options);
    case "halftone-lens":
      return createHalftoneLensRenderer(canvas, palette, options);
    case "concept-web":
      return createConceptWebRenderer(canvas, palette, options);
    case "voice-ribbons":
      return createVoiceRibbonsRenderer(canvas, palette, options);
  }
}
