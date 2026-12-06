export const MAX_DOC_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

export type SupportedDocFormat = "pdf" | "pptx" | "docx";

export const SUPPORTED_DOC_EXTENSIONS = [".pdf", ".pptx", ".docx"] as const;

export class DocConversionError extends Error {
  readonly code:
    | "UNSUPPORTED_FORMAT"
    | "LEGACY_FORMAT"
    | "EMPTY_FILE"
    | "FILE_TOO_LARGE"
    | "CORRUPT_FILE"
    | "ENCRYPTED_PDF"
    | "NO_TEXT_EXTRACTED";

  constructor(
    message: string,
    code: DocConversionError["code"] = "CORRUPT_FILE"
  ) {
    super(message);
    this.name = "DocConversionError";
    this.code = code;
  }
}

export interface DocumentInputMetadata {
  name: string;
  size: number;
}

export function getDocumentExtension(filename: string): string {
  const trimmed = filename.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return "";
  }
  return trimmed.slice(lastDot);
}

export function validateDocumentInput(
  file: DocumentInputMetadata
): SupportedDocFormat {
  const ext = getDocumentExtension(file.name);

  if (ext === ".ppt") {
    throw new DocConversionError(
      "Legacy binary .ppt files are not supported. Please save or export as .pptx first.",
      "LEGACY_FORMAT"
    );
  }

  if (ext === ".doc") {
    throw new DocConversionError(
      "Legacy binary .doc files are not supported. Please save or export as .docx first.",
      "LEGACY_FORMAT"
    );
  }

  if (ext !== ".pdf" && ext !== ".pptx" && ext !== ".docx") {
    throw new DocConversionError(
      "Unsupported file format. Please choose a .pdf, .pptx, or .docx file.",
      "UNSUPPORTED_FORMAT"
    );
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new DocConversionError(
      "The selected file is empty (0 bytes) and cannot be converted.",
      "EMPTY_FILE"
    );
  }

  if (file.size > MAX_DOC_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    throw new DocConversionError(
      `File size (${sizeMb} MB) exceeds the 5MB limit.`,
      "FILE_TOO_LARGE"
    );
  }

  return ext.slice(1) as SupportedDocFormat;
}

/**
 * Strips or neutralizes HTML/script sequences that direct-upload rejects
 * (`<script`, `<html`, `<!doctype html`, `<svg`, `javascript:`) while keeping
 * readable Markdown intact.
 */
export function sanitizeMarkdownOutput(markdown: string): string {
  return markdown
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "")
    .replace(/<!doctype\s+html[^>]*>/gi, "")
    .replace(/<\/?(?:script|html|svg|iframe|object|embed)\b[^>]*>/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/<script/gi, "&lt;script")
    .replace(/<html/gi, "&lt;html")
    .replace(/<!doctype\s+html/gi, "&lt;!doctype html")
    .replace(/<svg/gi, "&lt;svg")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  height?: number;
  width?: number;
  hasEOL?: boolean;
}

export interface PdfPageLike {
  getTextContent(): Promise<{ items: PdfTextItemLike[] }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  destroy?: () => Promise<void> | void;
}

export type PdfDocumentLoader = (data: Uint8Array) => Promise<PdfDocumentLike>;

async function defaultPdfLoader(data: Uint8Array): Promise<PdfDocumentLike> {
  const pdfjs = await import("pdfjs-dist");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }
  const loadingTask = pdfjs.getDocument({ data });
  return loadingTask.promise as unknown as Promise<PdfDocumentLike>;
}

function isPdfMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

interface PositionedTextItem {
  text: string;
  x: number;
  y: number;
  height: number;
  width: number;
  hasEOL: boolean;
}

function groupPdfItemsIntoParagraphs(items: PdfTextItemLike[]): string {
  const positioned: PositionedTextItem[] = [];
  for (const item of items) {
    const str = typeof item.str === "string" ? item.str : "";
    if (!str.trim() && !item.hasEOL) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 12, 0, 0];
    const x = typeof transform[4] === "number" ? transform[4] : 0;
    const y = typeof transform[5] === "number" ? transform[5] : 0;
    const scaleY = typeof transform[3] === "number" ? Math.abs(transform[3]) : 0;
    const height = typeof item.height === "number" && item.height > 0 ? item.height : scaleY || 12;
    const width = typeof item.width === "number" ? item.width : 0;
    positioned.push({
      text: str,
      x,
      y,
      height,
      width,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (positioned.length === 0) return "";

  interface LineGroup {
    y: number;
    height: number;
    items: PositionedTextItem[];
  }

  const lines: LineGroup[] = [];
  for (const item of positioned) {
    const tolerance = Math.max(3, item.height * 0.4);
    const existingLine = lines.find((line) => Math.abs(line.y - item.y) <= tolerance);
    if (existingLine) {
      existingLine.items.push(item);
      existingLine.height = Math.max(existingLine.height, item.height);
    } else {
      lines.push({ y: item.y, height: item.height, items: [item] });
    }
  }

  // Top-to-bottom in PDF coordinates (larger y is higher on page)
  lines.sort((a, b) => b.y - a.y);

  const outputLines: string[] = [];
  let prevLineY: number | null = null;
  let prevLineHeight = 12;

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let lineText = "";
    let prevRightX: number | null = null;

    for (const part of line.items) {
      const cleaned = part.text.replace(/\s+/g, " ").trim();
      if (!cleaned) continue;
      if (lineText.length > 0 && prevRightX !== null) {
        const gap = part.x - prevRightX;
        if (gap > 1.5 || !lineText.endsWith(" ")) {
          lineText += " ";
        }
      }
      lineText += cleaned;
      prevRightX = part.x + (part.width > 0 ? part.width : cleaned.length * (part.height * 0.45));
    }

    const trimmedLine = lineText.trim();
    if (!trimmedLine) continue;

    if (prevLineY !== null) {
      const verticalGap = prevLineY - line.y;
      const lineStep = Math.max(prevLineHeight, line.height, 10);
      if (verticalGap > lineStep * 1.45) {
        outputLines.push("");
      }
    }

    outputLines.push(trimmedLine);
    prevLineY = line.y;
    prevLineHeight = line.height;
  }

  return outputLines.join("\n").trim();
}

export async function extractPdfToMarkdown(
  buffer: ArrayBuffer,
  loader: PdfDocumentLoader = defaultPdfLoader
): Promise<string> {
  const bytes = new Uint8Array(buffer);
  if (!isPdfMagicHeader(bytes)) {
    throw new DocConversionError(
      "The file does not appear to be a valid PDF document.",
      "CORRUPT_FILE"
    );
  }

  let doc: PdfDocumentLike;
  try {
    doc = await loader(bytes);
  } catch (err: unknown) {
    const errName = err instanceof Error ? err.name : "";
    const errMsg = err instanceof Error ? err.message.toLowerCase() : "";
    if (
      errName === "PasswordException" ||
      errMsg.includes("password") ||
      errMsg.includes("encrypted")
    ) {
      throw new DocConversionError(
        "This PDF is password-protected or encrypted and cannot be converted.",
        "ENCRYPTED_PDF"
      );
    }
    throw new DocConversionError(
      "Could not read this PDF file. It may be corrupted or unsupported.",
      "CORRUPT_FILE"
    );
  }

  try {
    const sections: string[] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = groupPdfItemsIntoParagraphs(content.items);
      if (pageText) {
        sections.push(`## Page ${pageNum}\n\n${pageText}`);
      }
    }

    if (sections.length === 0) {
      throw new DocConversionError(
        "No extractable text was found in this PDF. Scanned or image-only PDFs are not supported.",
        "NO_TEXT_EXTRACTED"
      );
    }

    return sections.join("\n\n");
  } finally {
    if (typeof doc.destroy === "function") {
      await doc.destroy();
    }
  }
}
