import {
  clamp,
  lerp,
  resizeCanvas2D,
  rgba,
  rgbToGl,
  type BackgroundPalette,
  type BackgroundRenderer,
  type PointerState,
  type RendererOptions,
} from "./types";

const VERTEX_SHADER = `
attribute vec2 aPosition;
varying vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

function createFragmentShader(octaves: number): string {
  return `
precision mediump float;

varying vec2 vUv;

uniform float uTime;
uniform float uScroll;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uPointerActive;
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uMuted;
uniform vec3 uAccent;
uniform float uIsDark;
uniform float uReducedMotion;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < ${octaves}; i++) {
    value += amp * noise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = vUv;
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5) * 1.95;

  // Very gentle vertical scroll drift
  p.y -= uScroll * 0.00028;

  // Gentle pointer ripple & subtle advection
  vec2 ptr = vec2((uPointer.x - 0.5) * aspect, (1.0 - uPointer.y) - 0.5) * 1.95;
  float dPtr = length(p - ptr);
  float rippleFreq = 16.0;
  float rippleWave = sin(dPtr * rippleFreq - uTime * 2.2) * exp(-dPtr * 3.1);
  float rippleInfluence = rippleWave * 0.045 * uPointerActive * (1.0 - uReducedMotion);
  vec2 dirPtr = normalize(p - ptr + vec2(0.0001));
  p += dirPtr * rippleInfluence;

  float t = uTime * 0.055;

  // Domain-warped ink plumes settling across archival water/paper
  vec2 q = vec2(
    fbm(p + vec2(t * 0.72, -t * 0.34)),
    fbm(p + vec2(5.2, 1.3) + vec2(-t * 0.45, t * 0.52))
  );

  vec2 r = vec2(
    fbm(p + 2.35 * q + vec2(1.7, 9.2) + vec2(t * 0.25, t * 0.19)),
    fbm(p + 2.15 * q + vec2(8.3, 2.8) + vec2(-t * 0.31, -t * 0.14))
  );

  float field = fbm(p + 2.0 * r);

  // Offset focal plumes for calm editorial asymmetry
  float poolA = smoothstep(1.18, 0.12, length(p - vec2(-0.58 + sin(t * 0.8) * 0.12, 0.24)));
  float poolB = smoothstep(1.12, 0.18, length(p - vec2(0.62 + cos(t * 0.7) * 0.1, -0.26)));
  float wash = clamp(field * 0.72 + poolA * 0.26 + poolB * 0.22, 0.0, 1.0);

  // Soft ink tide edge (delicate watercolor ring)
  float edge = smoothstep(0.46, 0.54, wash) - smoothstep(0.54, 0.64, wash);

  // Gentle bloom under active pointer
  float ptrHalo = smoothstep(0.68, 0.0, dPtr) * uPointerActive * (1.0 - uReducedMotion);

  vec3 col = uBg;

  if (uIsDark > 0.5) {
    // Obsidian ground with delicate chalk ink diffusion
    float baseStrength = smoothstep(0.28, 0.90, wash);
    col = mix(col, uMuted, baseStrength * 0.095);
    col = mix(col, uInk, smoothstep(0.52, 0.96, wash) * 0.068);
    col = mix(col, uInk, edge * 0.055);
    col = mix(col, uInk, ptrHalo * 0.045);
    col = mix(col, uAccent, smoothstep(0.76, 0.98, field * poolA) * 0.022);
  } else {
    // Riso archival paper with indigo ink wash
    float baseStrength = smoothstep(0.24, 0.90, wash);
    col = mix(col, uMuted, baseStrength * 0.11);
    col = mix(col, uInk, smoothstep(0.46, 0.95, wash) * 0.082);
    col = mix(col, uInk, edge * 0.062);
    col = mix(col, uInk, ptrHalo * 0.038);
    // Faint warm vermilion bleed where ink pools overlap
    col = mix(col, uAccent, smoothstep(0.72, 0.98, field * poolB) * 0.032);
  }

  // Subtle paper/film tooth (static under reduced motion)
  float grainSeed = uReducedMotion > 0.5 ? 0.0 : fract(uTime * 0.25);
  float grain = (hash(uv * uResolution * 0.55 + grainSeed) - 0.5) * (uIsDark > 0.5 ? 0.026 : 0.022);
  col += grain;

  // Gentle vignette to keep edges composed
  float vig = smoothstep(1.38, 0.35, length((uv - 0.5) * vec2(aspect * 0.72, 1.0)));
  col = mix(uBg, col, 0.65 + 0.35 * vig);

  gl_FragColor = vec4(col, 1.0);
}
`;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/** Graceful 2D Canvas ink wash fallback when WebGL is unavailable. */
export function createInkInWaterFallback2D(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  const ctx = canvas.getContext("2d", { alpha: false });
  let palette = initialPalette;
  let width = 1;
  let height = 1;
  let ptrX = 0.5;
  let ptrY = 0.5;
  let ptrActive = 0;
  let disposed = false;

  // Precompute subtle deterministic ink pools so the fallback has zero GC churn.
  const pools = [
    { x: 0.24, y: 0.32, r: 0.44, speed: 0.00018, phase: 0.2, warm: false },
    { x: 0.74, y: 0.62, r: 0.42, speed: 0.00015, phase: 1.9, warm: true },
    { x: 0.52, y: 0.24, r: 0.34, speed: 0.00021, phase: 3.4, warm: false },
    { x: 0.36, y: 0.78, r: 0.38, speed: 0.00013, phase: 4.8, warm: false },
  ] as const;

  const drawFallback = (
    frameTimeMs: number,
    pointer: PointerState,
    scrollY: number,
    isReducedMotion: boolean
  ) => {
    if (disposed || !ctx) return;
    const t = isReducedMotion ? 14000 : frameTimeMs + 14000;
    const minDim = Math.min(width, height);
    const maxDim = Math.max(width, height);

    ptrX = lerp(ptrX, pointer.x, isReducedMotion ? 1 : 0.06);
    ptrY = lerp(ptrY, pointer.y, isReducedMotion ? 1 : 0.06);
    ptrActive = lerp(
      ptrActive,
      pointer.active && !isReducedMotion ? 1 : 0,
      0.08
    );

    ctx.fillStyle = palette.bgPrimary;
    ctx.fillRect(0, 0, width, height);

    const scrollShift = ((scrollY * 0.04) % (height * 0.3)) * (options.isMobile ? 0.6 : 1);

    for (let i = 0; i < pools.length; i += 1) {
      const pool = pools[i];
      if (!pool) continue;
      const dx = Math.sin(t * pool.speed + pool.phase) * width * 0.06;
      const dy = Math.cos(t * pool.speed * 0.8 + pool.phase) * height * 0.05;
      const cx = pool.x * width + dx;
      const cy = pool.y * height + dy - scrollShift * 0.3;
      const radius = pool.r * maxDim;

      const grad = ctx.createRadialGradient(cx, cy, radius * 0.04, cx, cy, radius);
      if (palette.isDark) {
        const rgb = pool.warm ? palette.accentWarmRgb : palette.textPrimaryRgb;
        const alpha = pool.warm ? 0.03 : 0.065;
        grad.addColorStop(0, rgba(rgb, alpha));
        grad.addColorStop(0.55, rgba(palette.textSecondaryRgb, 0.028));
        grad.addColorStop(1, rgba(palette.bgPrimaryRgb, 0));
      } else {
        const rgb = pool.warm ? palette.accentWarmRgb : palette.textPrimaryRgb;
        const alpha = pool.warm ? 0.032 : 0.072;
        grad.addColorStop(0, rgba(rgb, alpha));
        grad.addColorStop(0.55, rgba(palette.textSecondaryRgb, 0.034));
        grad.addColorStop(1, rgba(palette.bgPrimaryRgb, 0));
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle pointer ripple ring when active
    if (ptrActive > 0.02 && !isReducedMotion) {
      const px = ptrX * width;
      const py = ptrY * height;
      const ringRadius = minDim * (0.08 + ((t * 0.00018) % 1) * 0.14);
      ctx.strokeStyle = rgba(palette.textPrimaryRgb, 0.045 * ptrActive);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  return {
    render: drawFallback,
    resize: (nextWidth: number, nextHeight: number, dpr: number) => {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      if (ctx) {
        resizeCanvas2D(canvas, ctx, width, height, dpr);
      }
    },
    updatePalette: (nextPalette: BackgroundPalette) => {
      palette = nextPalette;
    },
    dispose: () => {
      disposed = true;
    },
  };
}

function createNoopRenderer(): BackgroundRenderer {
  return {
    render: () => undefined,
    resize: () => undefined,
    updatePalette: () => undefined,
    dispose: () => undefined,
  };
}

export function createInkInWaterRenderer(
  canvas: HTMLCanvasElement,
  initialPalette: BackgroundPalette,
  options: RendererOptions
): BackgroundRenderer {
  if (options.force2DFallback) {
    return createInkInWaterFallback2D(canvas, initialPalette, options);
  }

  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "low-power",
    });
  } catch {
    gl = null;
  }

  if (!gl) {
    return createInkInWaterFallback2D(canvas, initialPalette, options);
  }

  const context = gl;
  const octaves = options.isMobile || options.isLowPower ? 3 : 4;
  const vert = compileShader(context, context.VERTEX_SHADER, VERTEX_SHADER);
  const frag = compileShader(
    context,
    context.FRAGMENT_SHADER,
    createFragmentShader(octaves)
  );

  if (!vert || !frag) {
    if (vert) context.deleteShader(vert);
    if (frag) context.deleteShader(frag);
    const loseExt = context.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    options.onWebGLContextLost?.();
    return createNoopRenderer();
  }

  const program = context.createProgram();
  if (!program) {
    context.deleteShader(vert);
    context.deleteShader(frag);
    const loseExt = context.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    options.onWebGLContextLost?.();
    return createNoopRenderer();
  }

  context.attachShader(program, vert);
  context.attachShader(program, frag);
  context.linkProgram(program);

  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    context.deleteProgram(program);
    context.deleteShader(vert);
    context.deleteShader(frag);
    const loseExt = context.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    options.onWebGLContextLost?.();
    return createNoopRenderer();
  }

  // Fullscreen triangle (fewer vertices and no diagonal seam)
  const buffer = context.createBuffer();
  if (!buffer) {
    context.deleteProgram(program);
    context.deleteShader(vert);
    context.deleteShader(frag);
    const loseExt = context.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    options.onWebGLContextLost?.();
    return createNoopRenderer();
  }

  context.bindBuffer(context.ARRAY_BUFFER, buffer);
  context.bufferData(
    context.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    context.STATIC_DRAW
  );

  const aPosition = context.getAttribLocation(program, "aPosition");
  context.useProgram(program);
  context.enableVertexAttribArray(aPosition);
  context.vertexAttribPointer(aPosition, 2, context.FLOAT, false, 0, 0);

  const uTime = context.getUniformLocation(program, "uTime");
  const uScroll = context.getUniformLocation(program, "uScroll");
  const uResolution = context.getUniformLocation(program, "uResolution");
  const uPointer = context.getUniformLocation(program, "uPointer");
  const uPointerActive = context.getUniformLocation(program, "uPointerActive");
  const uBg = context.getUniformLocation(program, "uBg");
  const uInk = context.getUniformLocation(program, "uInk");
  const uMuted = context.getUniformLocation(program, "uMuted");
  const uAccent = context.getUniformLocation(program, "uAccent");
  const uIsDark = context.getUniformLocation(program, "uIsDark");
  const uReducedMotion = context.getUniformLocation(program, "uReducedMotion");

  let palette = initialPalette;
  let smoothPtrX = 0.5;
  let smoothPtrY = 0.5;
  let smoothPtrActive = 0;
  let width = Math.max(1, canvas.width);
  let height = Math.max(1, canvas.height);
  let disposed = false;
  let contextLost = false;

  const applyPalette = (next: BackgroundPalette) => {
    palette = next;
    if (disposed || contextLost) return;
    const bg = rgbToGl(palette.bgPrimaryRgb);
    const ink = rgbToGl(palette.textPrimaryRgb);
    const muted = rgbToGl(palette.textSecondaryRgb);
    const accent = rgbToGl(palette.accentWarmRgb);

    context.useProgram(program);
    context.uniform3f(uBg, bg[0], bg[1], bg[2]);
    context.uniform3f(uInk, ink[0], ink[1], ink[2]);
    context.uniform3f(uMuted, muted[0], muted[1], muted[2]);
    context.uniform3f(uAccent, accent[0], accent[1], accent[2]);
    context.uniform1f(uIsDark, palette.isDark ? 1 : 0);
  };

  applyPalette(initialPalette);

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    options.onWebGLContextLost?.();
  };

  canvas.addEventListener("webglcontextlost", handleContextLost, false);

  return {
    render: (
      frameTimeMs: number,
      pointer: PointerState,
      scrollY: number,
      isReducedMotion: boolean
    ) => {
      if (disposed || contextLost) return;

      const t = isReducedMotion ? 16.4 : frameTimeMs * 0.001 + 16.4;
      const smoothing = isReducedMotion ? 1 : 0.06;

      smoothPtrX = lerp(smoothPtrX, clamp(pointer.x, 0, 1), smoothing);
      smoothPtrY = lerp(smoothPtrY, clamp(pointer.y, 0, 1), smoothing);
      smoothPtrActive = lerp(
        smoothPtrActive,
        pointer.active && !isReducedMotion ? 1 : 0,
        0.075
      );

      context.useProgram(program);
      context.uniform1f(uTime, t);
      context.uniform1f(uScroll, scrollY);
      context.uniform2f(uResolution, width, height);
      context.uniform2f(uPointer, smoothPtrX, smoothPtrY);
      context.uniform1f(uPointerActive, smoothPtrActive);
      context.uniform1f(uReducedMotion, isReducedMotion ? 1 : 0);
      context.drawArrays(context.TRIANGLES, 0, 3);
    },
    resize: (nextWidth: number, nextHeight: number, dpr: number) => {
      if (disposed || contextLost) return;
      const safeDpr = Math.max(1, dpr);
      width = Math.max(1, Math.round(Math.max(1, nextWidth) * safeDpr));
      height = Math.max(1, Math.round(Math.max(1, nextHeight) * safeDpr));

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.viewport(0, 0, width, height);
    },
    updatePalette: applyPalette,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("webglcontextlost", handleContextLost, false);

      if (!contextLost) {
        context.bindBuffer(context.ARRAY_BUFFER, null);
        context.deleteBuffer(buffer);
        context.deleteProgram(program);
        context.deleteShader(vert);
        context.deleteShader(frag);
        const loseExt = context.getExtension("WEBGL_lose_context");
        loseExt?.loseContext();
      }
    },
  };
}
