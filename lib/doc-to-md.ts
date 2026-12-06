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
