import sharp from "sharp";

export const MAX_RENDER_IMAGE_DIMENSION = 2048;
export const MAX_RENDER_INPUT_PIXELS = 50_000_000;
const MIN_IMAGE_DIMENSION = 4;
const OBJ_RESOLVE_TIMEOUT_MS = 5_000;

// Fallback operator/kind constants matching pdfjs-dist@6.3.289 (used if mocked in unit tests).
const PDFJS_OPS_FALLBACK = {
  paintImageMaskXObject: 83,
  paintImageXObject: 85,
  paintInlineImageXObject: 86,
  paintInlineImageXObjectGroup: 87,
  paintImageXObjectRepeat: 88,
} as const;

const IMAGE_KIND_FALLBACK = {
  GRAYSCALE_1BPP: 1,
  RGB_24BPP: 2,
  RGBA_32BPP: 3,
} as const;

export interface PdfObjectPoolLike {
  has?: (objId: string) => boolean;
  get: (objId: string, callback?: (data: unknown) => void) => unknown;
}

export interface PdfPageLike {
  getOperatorList: () => Promise<{
    fnArray: ArrayLike<number>;
    argsArray: ArrayLike<unknown>;
  }>;
  objs: PdfObjectPoolLike;
  commonObjs?: PdfObjectPoolLike;
  cleanup?: () => boolean | void;
}

export interface PdfImageDataLike {
  width?: unknown;
  height?: unknown;
  kind?: unknown;
  data?: unknown;
  bitmap?: unknown;
  inverseDecode?: unknown;
}

export interface RenderPdfPageOptions {
  maxDimension?: number;
  maxInputPixels?: number;
  objTimeoutMs?: number;
}

function isBinaryArray(value: unknown): value is Uint8Array | Uint8ClampedArray {
  return (
    value instanceof Uint8Array ||
    value instanceof Uint8ClampedArray ||
    Buffer.isBuffer(value)
  );
}

function resolvePdfObject(
  pool: PdfObjectPoolLike | undefined,
  objId: string,
  timeoutMs: number
): Promise<unknown> {
  if (!pool) return Promise.resolve(null);

  if (typeof pool.has === "function") {
    try {
      if (pool.has(objId)) {
        return Promise.resolve(pool.get(objId) ?? null);
      }
    } catch {
      return Promise.resolve(null);
    }
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val ?? null);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    try {
      const maybeSync = pool.get(objId, (resolved) => finish(resolved));
      if (maybeSync !== null && maybeSync !== undefined) {
        finish(maybeSync);
      }
    } catch {
      finish(null);
    }
  });
}

function unpackGrayscale1Bpp(
  packed: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  inverseDecode: boolean
): Uint8Array | null {
  const rowBytes = Math.ceil(width / 8);
  if (packed.length < rowBytes * height) {
    return null;
  }

  const out = new Uint8Array(width * height);
  const zeroVal = inverseDecode ? 255 : 0;
  const oneVal = inverseDecode ? 0 : 255;

  let srcOffset = 0;
  let dstOffset = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = packed[srcOffset + (x >> 3)] ?? 0;
      const bit = (byte >> (7 - (x & 7))) & 1;
      out[dstOffset++] = bit ? oneVal : zeroVal;
    }
    srcOffset += rowBytes;
  }
  return out;
}

function extractRawPixels(
  rawImg: PdfImageDataLike,
  imageKind: typeof IMAGE_KIND_FALLBACK,
  maxInputPixels: number
): { buffer: Buffer; width: number; height: number; channels: 1 | 3 | 4 } | null {
  const bitmapObj =
    rawImg.bitmap && typeof rawImg.bitmap === "object"
      ? (rawImg.bitmap as PdfImageDataLike)
      : null;

  const source =
    isBinaryArray(rawImg.data) || !bitmapObj ? rawImg : bitmapObj;

  const width =
    typeof source.width === "number" && Number.isFinite(source.width)
      ? Math.trunc(source.width)
      : 0;
  const height =
    typeof source.height === "number" && Number.isFinite(source.height)
      ? Math.trunc(source.height)
      : 0;

  if (
    width < MIN_IMAGE_DIMENSION ||
    height < MIN_IMAGE_DIMENSION ||
    width * height > maxInputPixels
  ) {
    return null;
  }

  const data = source.data;
  if (!isBinaryArray(data)) {
    return null;
  }

  const pixelCount = width * height;
  const kind = typeof source.kind === "number" ? source.kind : undefined;

  if (kind === imageKind.RGBA_32BPP) {
    const expected = pixelCount * 4;
    if (data.length < expected) return null;
    return {
      buffer: Buffer.from(data.buffer, data.byteOffset, expected),
      width,
      height,
      channels: 4,
    };
  }

  if (kind === imageKind.RGB_24BPP) {
    const expected = pixelCount * 3;
    if (data.length < expected) return null;
    return {
      buffer: Buffer.from(data.buffer, data.byteOffset, expected),
      width,
      height,
      channels: 3,
    };
  }

  if (kind === imageKind.GRAYSCALE_1BPP) {
    // Some mocks or 8-bit grayscale buffers may pass pixelCount bytes directly.
    if (data.length === pixelCount && pixelCount > Math.ceil(width / 8) * height) {
      return {
        buffer: Buffer.from(data.buffer, data.byteOffset, pixelCount),
        width,
        height,
        channels: 1,
      };
    }
    const unpacked = unpackGrayscale1Bpp(
      data,
      width,
      height,
      source.inverseDecode === true
    );
    if (!unpacked) return null;
    return {
      buffer: Buffer.from(unpacked.buffer, unpacked.byteOffset, unpacked.byteLength),
      width,
      height,
      channels: 1,
    };
  }

  // Fallback when `kind` is omitted: infer channel count from exact byte length.
  if (data.length === pixelCount * 4) {
    return {
      buffer: Buffer.from(data.buffer, data.byteOffset, data.length),
      width,
      height,
      channels: 4,
    };
  }
  if (data.length === pixelCount * 3) {
    return {
      buffer: Buffer.from(data.buffer, data.byteOffset, data.length),
      width,
      height,
      channels: 3,
    };
  }
  if (data.length === pixelCount) {
    return {
      buffer: Buffer.from(data.buffer, data.byteOffset, data.length),
      width,
      height,
      channels: 1,
    };
  }

  return null;
}

/**
 * Extracts the largest embedded raster image from a pdfjs-dist `PDFPageProxy`
 * and encodes it as a dimension-bounded PNG buffer using `sharp` (Node/serverless-safe).
 * Returns `null` when the page has no extractable raster image.
 */
export async function renderPdfPageToImage(
  page: PdfPageLike,
  options?: RenderPdfPageOptions
): Promise<Uint8Array | null> {
  const maxDimension = options?.maxDimension ?? MAX_RENDER_IMAGE_DIMENSION;
  const maxInputPixels = options?.maxInputPixels ?? MAX_RENDER_INPUT_PIXELS;
  const timeoutMs = options?.objTimeoutMs ?? OBJ_RESOLVE_TIMEOUT_MS;

  const pdfjsLib = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as Record<
    string,
    unknown
  >;
  let mockSafeOps: Partial<typeof PDFJS_OPS_FALLBACK> = {};
  let mockSafeImageKind: Partial<typeof IMAGE_KIND_FALLBACK> = {};
  try {
    if (pdfjsLib.OPS && typeof pdfjsLib.OPS === "object") {
      mockSafeOps = pdfjsLib.OPS as Partial<typeof PDFJS_OPS_FALLBACK>;
    }
  } catch {
    // Unit-test mocks of pdfjs-dist may omit OPS; fall back to known constants.
  }
  try {
    if (pdfjsLib.ImageKind && typeof pdfjsLib.ImageKind === "object") {
      mockSafeImageKind = pdfjsLib.ImageKind as Partial<typeof IMAGE_KIND_FALLBACK>;
    }
  } catch {
    // Unit-test mocks of pdfjs-dist may omit ImageKind; fall back to known constants.
  }
  const ops = { ...PDFJS_OPS_FALLBACK, ...mockSafeOps };
  const imageKind = { ...IMAGE_KIND_FALLBACK, ...mockSafeImageKind };

  const opList = await page.getOperatorList();
  const candidates: Array<{ buffer: Buffer; width: number; height: number; channels: 1 | 3 | 4 }> = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];
    if (!Array.isArray(args) || args.length === 0) continue;

    let imgObj: PdfImageDataLike | null = null;

    if (fn === ops.paintImageXObject || fn === ops.paintImageXObjectRepeat) {
      const objId = args[0];
      if (typeof objId !== "string") continue;
      const pool = objId.startsWith("g_") ? page.commonObjs : page.objs;
      const resolved = await resolvePdfObject(pool, objId, timeoutMs);
      if (resolved && typeof resolved === "object") {
        imgObj = resolved as PdfImageDataLike;
      }
    } else if (
      fn === ops.paintInlineImageXObject ||
      fn === ops.paintInlineImageXObjectGroup
    ) {
      const inline = args[0];
      if (inline && typeof inline === "object") {
        imgObj = inline as PdfImageDataLike;
      }
    } else if (fn === ops.paintImageMaskXObject) {
      const maskArg = args[0];
      if (maskArg && typeof maskArg === "object") {
        const mask = maskArg as PdfImageDataLike;
        if (typeof mask.data === "string") {
          const pool = mask.data.startsWith("g_") ? page.commonObjs : page.objs;
          const resolved = await resolvePdfObject(pool, mask.data, timeoutMs);
          if (resolved && typeof resolved === "object") {
            imgObj = resolved as PdfImageDataLike;
          }
        } else {
          imgObj = { ...mask, kind: imageKind.GRAYSCALE_1BPP };
        }
      }
    }

    if (!imgObj) continue;

    const extracted = extractRawPixels(imgObj, imageKind, maxInputPixels);
    if (extracted) {
      candidates.push(extracted);
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Pick the largest raster image on the page (scanned pages are dominated by one full-page scan).
  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    if (candidate.width * candidate.height > best.width * best.height) {
      best = candidate;
    }
  }

  let pipeline = sharp(best.buffer, {
    raw: {
      width: best.width,
      height: best.height,
      channels: best.channels,
    },
    limitInputPixels: maxInputPixels,
  });

  if (best.width > maxDimension || best.height > maxDimension) {
    pipeline = pipeline.resize({
      width: maxDimension,
      height: maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  return pipeline.png().toBuffer();
}

export interface PdfPageRendererHandle {
  renderPageToImage: (pageNumber: number) => Promise<Uint8Array | null>;
  cleanup: () => Promise<void>;
}

/**
 * Creates a lazy, single-document page image renderer for a PDF byte buffer.
 * Defers opening `pdfjs-dist` until a low-text page actually requires OCR,
 * reuses the parsed document across pages, and releases page/doc memory on `cleanup()`.
 */
export function createPdfPageRenderer(
  pdfBytes: Uint8Array,
  options?: RenderPdfPageOptions
): PdfPageRendererHandle {
  type LoadedDoc = {
    numPages: number;
    getPage: (pageNumber: number) => Promise<PdfPageLike>;
    cleanup?: () => Promise<void> | void;
    destroy?: () => Promise<void> | void;
  };

  // Eagerly copy bytes before caller transfers pdfBytes.buffer to pdfjs worker.
  let ownedBytes: Uint8Array | null = pdfBytes.slice();
  let docPromise: Promise<LoadedDoc> | null = null;

  const getDoc = async (): Promise<LoadedDoc> => {
    if (!docPromise) {
      docPromise = (async () => {
        const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const data = ownedBytes ?? new Uint8Array(0);
        ownedBytes = null;
        const loadingTask = pdfjsLib.getDocument({
          data,
          disableFontFace: true,
        });
        return (await loadingTask.promise) as unknown as LoadedDoc;
      })();
    }
    return docPromise;
  };

  const renderPageToImage = async (pageNumber: number): Promise<Uint8Array | null> => {
    const doc = await getDoc();
    if (pageNumber < 1 || pageNumber > doc.numPages) {
      return null;
    }
    const page = await doc.getPage(pageNumber);
    try {
      return await renderPdfPageToImage(page, options);
    } finally {
      page.cleanup?.();
    }
  };

  const cleanup = async (): Promise<void> => {
    ownedBytes = null;
    if (!docPromise) return;
    try {
      const doc = await docPromise;
      await doc.cleanup?.();
      await doc.destroy?.();
    } catch {
      // Ignore cleanup errors on partially loaded documents.
    } finally {
      docPromise = null;
    }
  };

  return { renderPageToImage, cleanup };
}
