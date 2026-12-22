import { callVisionOcr, getConfiguredProviders } from "../ai/router.ts";
import type { OcrImageResult, OcrPageResult, PdfExtractionResult } from "./types.ts";
import { runTesseractOcr } from "./tesseract-ocr.ts";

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
  renderPageToImage?: (pageNum: number) => Promise<Uint8Array | null>;
  ocrPageImage?: (img: Uint8Array) => Promise<OcrImageResult>;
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

    for (let p = 1; p <= limit; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) =>
          "str" in item && typeof item.str === "string" ? item.str : ""
        )
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (pageText.length >= LOW_TEXT_PAGE_THRESHOLD) {
        pages.push({ pageNumber: p, text: pageText, source: "pdf-text" });
        continue;
      }

      if (options?.renderPageToImage) {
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
        source: pageText.length > 0 ? "pdf-text" : "none",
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
