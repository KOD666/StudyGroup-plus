export const MAX_OCR_PAGES_PER_PDF = 25;

export type OcrSource =
  | "pdf-text"
  | "ocr-gemini"
  | "ocr-groq"
  | "ocr-tesseract"
  | "none";

export interface OcrImageResult {
  text: string;
  source: Exclude<OcrSource, "pdf-text">;
  model?: string;
}

export interface OcrPageResult {
  pageNumber: number;
  text: string;
  source: OcrSource;
}

export interface PdfExtractionResult {
  numPages: number;
  pages: OcrPageResult[];
  ocrPagesCount: number;
  fullText: string;
}
