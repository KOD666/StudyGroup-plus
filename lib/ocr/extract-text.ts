import { callVisionOcr, getConfiguredProviders } from "../ai/router.ts";
import {
  MAX_OCR_PAGES_PER_PDF,
  type OcrImageResult,
  type OcrPageResult,
  type PdfExtractionResult,
} from "./types.ts";
import { runTesseractOcr } from "./tesseract-ocr.ts";

export { MAX_OCR_PAGES_PER_PDF };
export const LOW_TEXT_PAGE_THRESHOLD = 50;

export type SupportedImageMimeType = "image/png" | "image/jpeg" | "image/webp";

export function detectImageMimeType(
  bytes: Uint8Array
): SupportedImageMimeType | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }

  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export interface ExtractImageTextOptions {
  mode?: "auto" | "local-only";
  ocrFallback?: (bytes: Uint8Array) => Promise<string>;
  visionOcr?: typeof callVisionOcr;
}

export async function extractImageText(
  bytes: Uint8Array,
  mimeType: string,
  options?: ExtractImageTextOptions
): Promise<OcrImageResult> {
  const mode = options?.mode ?? "auto";
  const ocrFallback = options?.ocrFallback ?? runTesseractOcr;
  const hasInjectedVision = typeof options?.visionOcr === "function";
  const providers = hasInjectedVision ? null : getConfiguredProviders();
  const hasConfiguredProvider = Boolean(providers?.gemini || providers?.groq);

  if (mode !== "local-only" && (hasInjectedVision || hasConfiguredProvider)) {
    const visionFn = options?.visionOcr ?? callVisionOcr;
    try {
      const visionResult = await visionFn({
        images: [{ bytes, mimeType }],
        preferredProvider: "gemini",
      });
      return {
        text: visionResult.text.trim(),
        source: visionResult.provider === "gemini" ? "ocr-gemini" : "ocr-groq",
        model: visionResult.model,
      };
    } catch {
      // Fall back to local Tesseract OCR when vision providers fail.
    }
  }

  const text = (await ocrFallback(bytes)).trim();
  return {
    text,
    source: "ocr-tesseract",
  };
}

export interface ExtractPdfTextOptions {
  maxPages?: number;
  maxOcrPages?: number;
  renderPageToImage?: (pageNum: number) => Promise<Uint8Array | null>;
  ocrPageImage?: (img: Uint8Array) => Promise<OcrImageResult>;
}

const DEFAULT_LINE_HEIGHT = 12;
const LINE_BREAK_Y_RATIO = 0.5;
const PARAGRAPH_GAP_RATIO = 1.75;
const SPACE_GAP_RATIO = 0.18;

interface ParsedTextItem {
  str: string;
  hasEOL: boolean;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
}

function parsePdfTextItem(raw: unknown): ParsedTextItem | null {
  if (!raw || typeof raw !== "object" || !("str" in raw) || typeof raw.str !== "string") {
    return null;
  }
  const item = raw as {
    str: string;
    hasEOL?: unknown;
    transform?: unknown;
    width?: unknown;
    height?: unknown;
  };
  const transform = Array.isArray(item.transform) ? item.transform : null;
  const hasCoords =
    transform !== null &&
    transform.length >= 6 &&
    typeof transform[4] === "number" &&
    typeof transform[5] === "number";
  const scaleY =
    transform !== null && transform.length >= 4 && typeof transform[3] === "number"
      ? Math.abs(transform[3])
      : 0;
  const height =
    typeof item.height === "number" && item.height > 0 ? item.height : scaleY;

  return {
    str: item.str,
    hasEOL: item.hasEOL === true,
    x: hasCoords ? (transform[4] as number) : null,
    y: hasCoords ? (transform[5] as number) : null,
    width: typeof item.width === "number" && item.width > 0 ? item.width : 0,
    height,
  };
}

function shouldInsertSpace(
  curText: string,
  nextStr: string,
  lastEndX: number | null,
  lastWidth: number,
  nextX: number | null,
  refHeight: number
): boolean {
  if (/\s$/.test(curText) || /^\s/.test(nextStr)) return false;
  if (lastEndX !== null && nextX !== null && lastWidth > 0) {
    const gap = nextX - lastEndX;
    return gap > Math.max(1.5, refHeight * SPACE_GAP_RATIO);
  }
  return true;
}

/**
 * Reconstructs page text from pdfjs-dist `getTextContent().items` while preserving
 * line breaks (`\n`) and paragraph breaks (`\n\n`).
 */
export function reconstructPdfPageText(items: ReadonlyArray<unknown>): string {
  const lines: string[] = [];
  let prevLineY: number | null = null;
  let prevLineHeight = 0;

  let curText = "";
  let curY: number | null = null;
  let curHeight = 0;
  let lastEndX: number | null = null;
  let lastWidth = 0;

  const flushLine = (explicitBlankIfEmpty: boolean): void => {
    const trimmed = curText.replace(/[ \t]+/g, " ").trim();
    const lineY = curY;
    const lineHeight = curHeight;

    curText = "";
    curY = null;
    curHeight = 0;
    lastEndX = null;
    lastWidth = 0;

    if (trimmed.length === 0) {
      if (explicitBlankIfEmpty && lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      return;
    }

    if (prevLineY !== null && lineY !== null) {
      const dy = Math.abs(prevLineY - lineY);
      const avgH =
        prevLineHeight > 0 && lineHeight > 0
          ? (prevLineHeight + lineHeight) / 2
          : prevLineHeight || lineHeight || DEFAULT_LINE_HEIGHT;
      if (dy > avgH * PARAGRAPH_GAP_RATIO && lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
    }

    lines.push(trimmed);
    prevLineY = lineY;
    prevLineHeight = lineHeight;
  };

  for (const raw of items) {
    const item = parsePdfTextItem(raw);
    if (!item) continue;

    if (item.str.length > 0) {
      if (curText.trim().length > 0 && curY !== null && item.y !== null) {
        const refH = Math.max(curHeight, item.height, 4);
        if (Math.abs(item.y - curY) > Math.max(2, refH * LINE_BREAK_Y_RATIO)) {
          flushLine(false);
        }
      }

      if (curText.length === 0) {
        curText = item.str;
      } else {
        const refH = curHeight > 0 ? curHeight : item.height || DEFAULT_LINE_HEIGHT;
        const spacer = shouldInsertSpace(
          curText,
          item.str,
          lastEndX,
          lastWidth,
          item.x,
          refH
        )
          ? " "
          : "";
        curText += spacer + item.str;
      }

      if (item.str.trim().length > 0) {
        if (curY === null) curY = item.y;
        if (item.height > curHeight) curHeight = item.height;
      }

      if (item.x !== null) {
        lastEndX = item.x + item.width;
        lastWidth = item.width;
      } else {
        lastEndX = null;
        lastWidth = 0;
      }
    }

    if (item.hasEOL) {
      // Without coordinates, an empty EOL item after an already-flushed line marks a blank line.
      flushLine(curText.length === 0 && item.y === null);
    }
  }

  flushLine(false);
  return lines.join("\n").trim();
}

export async function extractPdfTextWithOcr(
  pdfBytes: Uint8Array,
  options?: ExtractPdfTextOptions
): Promise<PdfExtractionResult> {
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjsLib.getDocument({
    data: pdfBytes,
    disableFontFace: true,
  });
  const doc = await loadingTask.promise;

  const pages: OcrPageResult[] = [];
  let ocrPagesCount = 0;

  try {
    const limit =
      options?.maxPages !== undefined
        ? Math.min(doc.numPages, Math.max(0, options.maxPages))
        : doc.numPages;
    const maxOcrPages =
      options?.maxOcrPages !== undefined
        ? Math.max(0, Math.floor(options.maxOcrPages))
        : MAX_OCR_PAGES_PER_PDF;

    for (let p = 1; p <= limit; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const pageText = reconstructPdfPageText(content.items);
      const nonWhitespaceLength = pageText.replace(/\s+/g, "").length;

      if (nonWhitespaceLength >= LOW_TEXT_PAGE_THRESHOLD) {
        pages.push({ pageNumber: p, text: pageText, source: "pdf-text" });
        continue;
      }

      if (options?.renderPageToImage && ocrPagesCount < maxOcrPages) {
        const img = await options.renderPageToImage(p);
        if (img) {
          const ocrFn =
            options.ocrPageImage ??
            ((imageBytes: Uint8Array) =>
              extractImageText(imageBytes, "image/png"));
          const ocrResult = await ocrFn(img);
          ocrPagesCount++;
          pages.push({
            pageNumber: p,
            text: ocrResult.text,
            source: ocrResult.source,
          });
          continue;
        }
      }

      pages.push({
        pageNumber: p,
        text: pageText,
        source: nonWhitespaceLength > 0 ? "pdf-text" : "none",
      });
    }
  } finally {
    await doc.cleanup?.();
  }

  const fullText = pages
    .filter((page) => page.text.length > 0)
    .map((page) => `--- Page ${page.pageNumber} ---\n\n${page.text}`)
    .join("\n\n");

  return {
    numPages: doc.numPages,
    pages,
    ocrPagesCount,
    fullText,
  };
}
