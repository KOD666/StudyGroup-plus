import {
  clamp,
  createSeededRandom,
  lerp,
  noise2D,
  resizeCanvas2D,
  rgba,
  type BackgroundPalette,
  type BackgroundRenderer,
  type PointerState,
  type RendererOptions,
} from "./types";

export type AtelierBackgroundStyle =
  | "bending-ruled-paper"
  | "ink-bloom"
  | "graphite-flow"
  | "glyph-tide"
  | "lamp-dust"
  | "growth-rings";

function createAtelierBase(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions,
  heavy: boolean,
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
      throttled: boolean;
    }
  ) => void,
  onResize?: (width: number, height: number) => void
): BackgroundRenderer {
  const ctx = canvas.getContext("2d", { alpha: false });
  const throttled = heavy && (options.isMobile || options.isLowPower);
  const minIntervalMs = throttled ? 33 : 0; // ~30fps cap for heavy renderers on mobile/low-power

  let palette = initialPalette;
  let width = 1;
  let height = 1;
  let lastRenderTime = -Infinity;
  let disposed = false;

  return {
    render: (frameTimeMs, pointer, scrollY, isReducedMotion) => {
      if (disposed || !ctx) return;
      if (
        !isReducedMotion &&
        minIntervalMs > 0 &&
        frameTimeMs - lastRenderTime < minIntervalMs
      ) {
        return;
      }
      lastRenderTime = frameTimeMs;
      draw(ctx, {
        width,
        height,
        palette,
        frameTimeMs,
        pointer,
        scrollY,
        isReducedMotion,
        throttled,
      });
    },
    resize: (nextWidth, nextHeight, dpr) => {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      lastRenderTime = -Infinity;
      if (ctx) {
        resizeCanvas2D(canvas, ctx, width, height, dpr);
      }
      onResize?.(width, height);
    },
    updatePalette: (nextPalette) => {
      palette = nextPalette;
      lastRenderTime = -Infinity;
    },
    dispose: () => {
      disposed = true;
    },
  };
}

/** Heavy: subtle notebook ruled lines bending smoothly under scroll and pointer. */
function createBendingRuledPaperRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrActive = 0;
  let lastScrollY = 0;
  let scrollVelocity = 0;

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    true,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion, throttled }) => {
      const t = isReducedMotion ? 0 : frameTimeMs * 0.0005;
      const smooth = isReducedMotion ? 1 : 0.08;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);
      ptrActive = lerp(ptrActive, pointer.active && !isReducedMotion ? 1 : 0, 0.07);

      const rawVel = isReducedMotion ? 0 : clamp(scrollY - lastScrollY, -60, 60);
      lastScrollY = scrollY;
      scrollVelocity = lerp(scrollVelocity, rawVel, 0.14);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const lineSpacing = throttled ? 42 : 34;
      const stepX = throttled ? 36 : 22;
      const offsetY = (scrollY * 0.35) % lineSpacing;
      const px = ptrX * width;
      const py = ptrY * height;
      const radius = Math.min(width, height) * 0.28;
      const radiusSq = radius * radius;
      const ruleAlpha = palette.isDark ? 0.095 : 0.12;

      // Subtle vertical margin rule (editorial notebook cue)
      const marginX = clamp(width * 0.11, 48, 132);
      ctx.strokeStyle = rgba(palette.accentWarmRgb, palette.isDark ? 0.11 : 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, 0);
      ctx.lineTo(marginX, height);
      ctx.stroke();

      ctx.strokeStyle = rgba(palette.textSecondaryRgb, ruleAlpha);
      ctx.lineWidth = 0.85;

      for (let baseY = -offsetY; baseY <= height + lineSpacing; baseY += lineSpacing) {
        ctx.beginPath();
        let started = false;
        for (let x = 0; x <= width + stepX; x += stepX) {
          const nx = x / Math.max(width, 1);
          const scrollArc = Math.sin(nx * Math.PI) * scrollVelocity * 0.6;
          const breathing = isReducedMotion ? 0 : Math.sin(nx * 4 + t + baseY * 0.01) * 1.4;

          let deflect = 0;
          if (ptrActive > 0.01) {
            const dx = x - px;
            const dy = baseY - py;
            const distSq = dx * dx + dy * dy;
            if (distSq < radiusSq * 2.2) {
              const force = Math.exp(-distSq / (radiusSq * 0.52));
              deflect = Math.sign(dy || 1) * force * 18 * ptrActive;
            }
          }

          const y = baseY + scrollArc + breathing + deflect;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    }
  );
}

interface InkBloomPool {
  x: number;
  y: number;
  phase: number;
  speed: number;
  maxRadius: number;
  seed: number;
  warm: boolean;
}

/** Heavy: organic radial ink pools settling outward in layered scalloped blooms. */
function createInkBloomRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const throttled = options.isMobile || options.isLowPower;
  const poolCount = throttled ? 4 : 7;
  const vertices = throttled ? 28 : 44;
  const rng = createSeededRandom(918273);
  const pools: InkBloomPool[] = [];

  for (let i = 0; i < poolCount; i += 1) {
    pools.push({
      x: 0.14 + rng() * 0.72,
      y: 0.16 + rng() * 0.68,
      phase: rng(),
      speed: 0.032 + rng() * 0.022,
      maxRadius: 0.22 + rng() * 0.18,
      seed: rng() * 100,
      warm: i === 2,
    });
  }

  let ptrX = 0.5;
  let ptrY = 0.5;

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    true,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 11.5 : frameTimeMs * 0.001 + 11.5;
      const smooth = isReducedMotion ? 1 : 0.05;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const minDim = Math.min(width, height);
      const scrollShift = (scrollY * 0.04) % (height * 0.4);

      for (let i = 0; i < pools.length; i += 1) {
        const pool = pools[i];
        if (!pool) continue;

        const life = isReducedMotion
          ? 0.28 + (i % 3) * 0.22
          : (pool.phase + t * pool.speed) % 1;
        const easeOut = 1 - Math.pow(1 - life, 2.4);
        const fade = Math.sin(life * Math.PI);
        const radius = minDim * pool.maxRadius * (0.35 + easeOut * 0.75);
        const cx =
          pool.x * width + (ptrX - 0.5) * 18 * (i % 2 === 0 ? 1 : -1);
        const cy =
          (pool.y * height - scrollShift * 0.35 + height) % height;

        const rgb = pool.warm ? palette.accentWarmRgb : palette.textPrimaryRgb;
        const baseAlpha = (pool.warm ? 0.042 : palette.isDark ? 0.052 : 0.06) * fade;

        // Draw two concentric soft organic petals per bloom
        const rings = throttled ? 2 : 3;
        for (let r = 0; r < rings; r += 1) {
          const ringScale = 0.62 + r * 0.22;
          ctx.beginPath();
          for (let v = 0; v <= vertices; v += 1) {
            const angle = (v / vertices) * Math.PI * 2;
            const n = noise2D(
              Math.cos(angle) * 1.6 + pool.seed + r * 2.1,
              Math.sin(angle) * 1.6 + pool.seed + t * 0.08
            );
            const lobe = 0.8 + n * 0.38;
            const px = cx + Math.cos(angle) * radius * ringScale * lobe;
            const py = cy + Math.sin(angle) * radius * ringScale * lobe;
            if (v === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();

          ctx.fillStyle = rgba(rgb, baseAlpha * (1 - r * 0.22));
          ctx.fill();

          if (r === rings - 1) {
            ctx.strokeStyle = rgba(rgb, baseAlpha * 1.6);
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }
        }
      }
    }
  );
}

interface FlowParticle {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  speed: number;
  warm: boolean;
}

/** Heavy: fine directional pencil grain streamlines following a calm flow field. */
function createGraphiteFlowRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const throttled = options.isMobile || options.isLowPower;
  const particleCount = throttled ? 65 : 150;
  const rng = createSeededRandom(424242);
  const particles: FlowParticle[] = [];
  let initialized = false;
  let clearPending = true;
  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrActive = 0;

  const resetParticle = (p: FlowParticle, width: number, height: number) => {
    p.x = rng() * width;
    p.y = rng() * height;
    p.age = Math.floor(rng() * 60);
    p.maxAge = 80 + Math.floor(rng() * 90);
    p.speed = 0.65 + rng() * 0.75;
  };

  for (let i = 0; i < particleCount; i += 1) {
    particles.push({
      x: 0,
      y: 0,
      age: 0,
      maxAge: 100,
      speed: 1,
      warm: i % 19 === 0,
    });
  }

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    true,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = frameTimeMs * 0.00018;
      if (!initialized) {
        initialized = true;
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          if (p) resetParticle(p, width, height);
        }
      }

      if (clearPending || isReducedMotion) {
        ctx.fillStyle = palette.bgPrimary;
        ctx.fillRect(0, 0, width, height);
        clearPending = false;
      } else {
        // Soft trail decay keeps delicate graphite sheen without heavy full redraws
        ctx.fillStyle = rgba(palette.bgPrimaryRgb, 0.085);
        ctx.fillRect(0, 0, width, height);
      }

      ptrX = lerp(ptrX, pointer.x, isReducedMotion ? 1 : 0.07);
      ptrY = lerp(ptrY, pointer.y, isReducedMotion ? 1 : 0.07);
      ptrActive = lerp(ptrActive, pointer.active && !isReducedMotion ? 1 : 0, 0.06);

      const scale = 0.0024;
      const scrollPhase = scrollY * 0.0005;
      const strokeAlpha = palette.isDark ? 0.14 : 0.15;

      // Under reduced motion, draw short static directional pencil hatches once
      if (isReducedMotion) {
        ctx.lineWidth = 0.85;
        for (let i = 0; i < particles.length; i += 1) {
          const p = particles[i];
          if (!p) continue;
          const angle = noise2D(p.x * scale, p.y * scale + scrollPhase) * Math.PI * 2;
          ctx.strokeStyle = rgba(
            p.warm ? palette.accentWarmRgb : palette.textPrimaryRgb,
            strokeAlpha * 0.85
          );
          ctx.beginPath();
          let cx = p.x;
          let cy = p.y;
          ctx.moveTo(cx, cy);
          for (let s = 0; s < 10; s += 1) {
            const a = noise2D(cx * scale, cy * scale + scrollPhase) * Math.PI * 2;
            cx += Math.cos(a + angle * 0.1) * 5.5;
            cy += Math.sin(a + angle * 0.1) * 5.5;
            ctx.lineTo(cx, cy);
          }
          ctx.stroke();
        }
        return;
      }

      const px = ptrX * width;
      const py = ptrY * height;
      ctx.lineWidth = 0.9;

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (!p) continue;

        const prevX = p.x;
        const prevY = p.y;
        const field = noise2D(p.x * scale + t, p.y * scale - t * 0.6 + scrollPhase);
        let angle = field * Math.PI * 2.4;

        if (ptrActive > 0.01) {
          const dx = p.x - px;
          const dy = p.y - py;
          const dist = Math.hypot(dx, dy);
          if (dist < 180) {
            const tangent = Math.atan2(dy, dx) + Math.PI * 0.5;
            const influence = (1 - dist / 180) * 0.55 * ptrActive;
            angle = lerp(angle, tangent, influence);
          }
        }

        p.x += Math.cos(angle) * p.speed * (throttled ? 1.5 : 1.25);
        p.y += Math.sin(angle) * p.speed * (throttled ? 1.5 : 1.25);
        p.age += 1;

        if (
          p.age > p.maxAge ||
          p.x < -10 ||
          p.x > width + 10 ||
          p.y < -10 ||
          p.y > height + 10
        ) {
          resetParticle(p, width, height);
          continue;
        }

        const lifeFade = Math.sin((p.age / p.maxAge) * Math.PI);
        ctx.strokeStyle = rgba(
          p.warm ? palette.accentWarmRgb : palette.textPrimaryRgb,
          strokeAlpha * lifeFade
        );
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    },
    () => {
      initialized = false;
      clearPending = true;
    }
  );
}

interface GlyphItem {
  char: string;
  x: number;
  y: number;
  speed: number;
  size: number;
  phase: number;
  amp: number;
  warm: boolean;
}

const GLYPHS = ["§", "¶", "†", "‡", "°", "·", "Δ", "π", "∴", "′", "∫", "Σ"] as const;

/** Sparse typographic marks drifting calmly in reading currents. */
function createGlyphTideRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const count = options.isMobile || options.isLowPower ? 24 : 42;
  const rng = createSeededRandom(314159);
  const glyphs: GlyphItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const char = GLYPHS[i % GLYPHS.length] ?? "·";
    glyphs.push({
      char,
      x: rng(),
      y: rng(),
      speed: 0.008 + rng() * 0.012,
      size: 13 + Math.floor(rng() * 14),
      phase: rng() * Math.PI * 2,
      amp: 0.012 + rng() * 0.02,
      warm: i % 11 === 0,
    });
  }

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    false,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 10 : frameTimeMs * 0.001 + 10;

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const baseAlpha = palette.isDark ? 0.11 : 0.13;
      const scrollDrift = scrollY * 0.00018;

      for (let i = 0; i < glyphs.length; i += 1) {
        const g = glyphs[i];
        if (!g) continue;

        const nx = (g.x + t * g.speed * 0.35 + (pointer.active ? (pointer.x - 0.5) * 0.02 : 0)) % 1.12;
        const x = (nx - 0.06) * width;
        const rawY = g.y + Math.sin(t * 0.55 + g.phase) * g.amp - scrollDrift;
        const y = (((rawY % 1) + 1) % 1) * height;

        ctx.font = `italic ${g.size}px Georgia, serif`;
        ctx.fillStyle = rgba(
          g.warm ? palette.accentWarmRgb : palette.textPrimaryRgb,
          baseAlpha * (0.6 + 0.4 * Math.sin(t * 0.7 + g.phase))
        );
        ctx.fillText(g.char, x, y);
      }
    }
  );
}

interface DustMote {
  x: number;
  y: number;
  size: number;
  speedY: number;
  speedX: number;
  phase: number;
  depth: number;
}

/** Weightless dust motes suspended in soft reading-lamp illumination. */
function createLampDustRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const count = options.isMobile || options.isLowPower ? 36 : 68;
  const rng = createSeededRandom(777333);
  const motes: DustMote[] = [];

  for (let i = 0; i < count; i += 1) {
    motes.push({
      x: rng(),
      y: rng(),
      size: 0.9 + rng() * 2.1,
      speedY: 0.003 + rng() * 0.006,
      speedX: (rng() - 0.5) * 0.004,
      phase: rng() * Math.PI * 2,
      depth: 0.45 + rng() * 0.55,
    });
  }

  let ptrX = 0.5;
  let ptrY = 0.3;

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    false,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 14 : frameTimeMs * 0.001 + 14;
      const smooth = isReducedMotion ? 1 : 0.05;
      ptrX = lerp(ptrX, pointer.x, smooth);
      ptrY = lerp(ptrY, pointer.y, smooth);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      // Soft warm lamp cone descending from upper-right edge
      const lampX = width * (0.72 + (ptrX - 0.5) * 0.08);
      const lampY = height * -0.06;
      const cone = ctx.createRadialGradient(
        lampX,
        lampY,
        16,
        lampX - width * 0.14,
        height * 0.42,
        Math.max(width, height) * 0.72
      );
      cone.addColorStop(
        0,
        rgba(palette.accentWarmRgb, palette.isDark ? 0.045 : 0.048)
      );
      cone.addColorStop(
        0.48,
        rgba(palette.textPrimaryRgb, palette.isDark ? 0.025 : 0.022)
      );
      cone.addColorStop(1, rgba(palette.bgPrimaryRgb, 0));
      ctx.fillStyle = cone;
      ctx.fillRect(0, 0, width, height);

      const scrollShift = scrollY * 0.00022;
      const maxAlpha = palette.isDark ? 0.24 : 0.18;

      for (let i = 0; i < motes.length; i += 1) {
        const m = motes[i];
        if (!m) continue;

        const mx =
          (((m.x + t * m.speedX + Math.sin(t * 0.45 + m.phase) * 0.02) % 1) + 1) % 1;
        const my =
          (((m.y - t * m.speedY - scrollShift * m.depth) % 1) + 1) % 1;

        const x = mx * width;
        const y = my * height;
        const distFromLamp = Math.hypot((x - lampX) / Math.max(width, 1), y / Math.max(height, 1));
        const lit = clamp(1.15 - distFromLamp * 1.15, 0.2, 1);
        const twinkle = 0.55 + 0.45 * Math.sin(t * 1.1 + m.phase * 2.1);

        ctx.fillStyle = rgba(
          lit > 0.72 ? palette.accentWarmRgb : palette.textPrimaryRgb,
          maxAlpha * m.depth * lit * twinkle
        );
        ctx.beginPath();
        ctx.arc(x, y, m.size * (0.85 + lit * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  );
}

/** Concentric archival growth rings pulsing gently from an off-axis center. */
function createGrowthRingsRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  let ptrX = 0.68;
  let ptrY = 0.42;

  return createAtelierBase(
    canvas,
    initialPalette,
    options,
    false,
    (ctx, { width, height, palette, frameTimeMs, pointer, scrollY, isReducedMotion }) => {
      const t = isReducedMotion ? 9.0 : frameTimeMs * 0.00038 + 9.0;
      const smooth = isReducedMotion ? 1 : 0.04;
      ptrX = lerp(ptrX, pointer.active ? pointer.x : 0.68, smooth);
      ptrY = lerp(ptrY, pointer.active ? pointer.y : 0.42, smooth);

      ctx.fillStyle = palette.bgPrimary;
      ctx.fillRect(0, 0, width, height);

      const cx = width * lerp(0.68, ptrX, 0.14);
      const cy = height * lerp(0.42, ptrY, 0.14) - ((scrollY * 0.06) % 120);
      const maxRadius = Math.hypot(width, height) * 0.85;
      const ringCount = options.isMobile ? 16 : 26;
      const segments = options.isMobile ? 48 : 72;
      const baseAlpha = palette.isDark ? 0.095 : 0.11;

      for (let i = 1; i <= ringCount; i += 1) {
        const progress = (i / ringCount + (isReducedMotion ? 0 : t * 0.03)) % 1;
        const radius = progress * maxRadius;
        if (radius < 10) continue;

        const isIndex = i % 6 === 0;
        const edgeFade = Math.sin(progress * Math.PI);
        const rgb =
          i === Math.floor(ringCount * 0.5)
            ? palette.accentWarmRgb
            : isIndex
              ? palette.textPrimaryRgb
              : palette.textSecondaryRgb;

        ctx.strokeStyle = rgba(
          rgb,
          baseAlpha * (isIndex ? 1.35 : 0.9) * clamp(edgeFade * 1.4, 0.15, 1)
        );
        ctx.lineWidth = isIndex ? 1.1 : 0.75;
        ctx.beginPath();

        for (let s = 0; s <= segments; s += 1) {
          const angle = (s / segments) * Math.PI * 2;
          const warp =
            Math.sin(angle * 3 + i * 0.5 + t * 0.8) * 6 +
            Math.cos(angle * 5 - i * 0.35 - t * 0.5) * 4 +
            (noise2D(Math.cos(angle) * 1.2 + i * 0.15, Math.sin(angle) * 1.2 + i * 0.15) - 0.5) *
              14;
          const r = radius + warp * clamp(radius / 180, 0.2, 1.35);
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  );
}

export function createAtelierRenderer(
  style: AtelierBackgroundStyle,
  canvas: HTMLCanvasElement,
  palette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  switch (style) {
    case "bending-ruled-paper":
      return createBendingRuledPaperRenderer(canvas, palette, options);
    case "ink-bloom":
      return createInkBloomRenderer(canvas, palette, options);
    case "graphite-flow":
      return createGraphiteFlowRenderer(canvas, palette, options);
    case "glyph-tide":
      return createGlyphTideRenderer(canvas, palette, options);
    case "lamp-dust":
      return createLampDustRenderer(canvas, palette, options);
    case "growth-rings":
      return createGrowthRingsRenderer(canvas, palette, options);
  }
}
