import JSZip from "jszip";
import {
  XmlNode,
  parseXml,
  findChild,
  findChildren,
  findDescendants,
  collectText,
  stripXmlNamespace,
} from "./ooxml-xml";

export const MAX_DOC_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_ZIP_ENTRIES = 1000;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25MB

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

function isSafeMarkdownUrl(rawUrl: string): boolean {
  const cleaned = rawUrl
    .trim()
    .replace(/^<|>$/g, "")
    .replace(/&#0*58;?|&#x0*3a;?|&colon;/gi, ":")
    .replace(/[\u0000-\u0020]+/g, "");
  if (!cleaned) return false;
  return !/^(?:javascript|vbscript|data):/i.test(cleaned);
}

function sanitizeMarkdownLinks(markdown: string): string {
  let result = "";
  let i = 0;

  while (i < markdown.length) {
    const isImage = markdown[i] === "!" && markdown[i + 1] === "[";
    const bracketStart = isImage ? i + 1 : i;

    if (markdown[bracketStart] === "[") {
      let closeBracket = bracketStart + 1;
      while (closeBracket < markdown.length) {
        if (markdown[closeBracket] === "\\") {
          closeBracket += 2;
          continue;
        }
        if (markdown[closeBracket] === "]" || markdown[closeBracket] === "\n") {
          break;
        }
        closeBracket++;
      }

      if (
        closeBracket < markdown.length &&
        markdown[closeBracket] === "]" &&
        markdown[closeBracket + 1] === "("
      ) {
        let depth = 1;
        let cursor = closeBracket + 2;
        while (cursor < markdown.length && depth > 0) {
          const ch = markdown[cursor];
          if (ch === "\\") {
            cursor += 2;
            continue;
          }
          if (ch === "\n") {
            break;
          }
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
          if (depth > 0) cursor++;
        }

        if (depth === 0) {
          const linkText = markdown.slice(bracketStart + 1, closeBracket);
          const linkUrl = markdown.slice(closeBracket + 2, cursor);
          result += isSafeMarkdownUrl(linkUrl)
            ? markdown.slice(i, cursor + 1)
            : linkText;
          i = cursor + 1;
          continue;
        }
      }
    }

    result += markdown[i];
    i++;
  }

  return result;
}

/**
 * Strips or neutralizes HTML/script sequences that direct-upload rejects
 * (`<script`, `<html`, `<!doctype html`, `<svg`, `javascript:`) while keeping
 * readable Markdown intact.
 */
export function sanitizeMarkdownOutput(markdown: string): string {
  return sanitizeMarkdownLinks(markdown)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "")
    .replace(/<!doctype\s+html[^>]*>/gi, "")
    .replace(/<\/?(?:script|html|svg|iframe|object|embed)\b[^>]*>/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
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

interface ZipArchiveContext {
  zip: JSZip;
  readBytes: number;
}

function getZipEntryDeclaredSize(entry: JSZip.JSZipObject): number {
  const rawData = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
  const size = rawData?.uncompressedSize;
  return typeof size === "number" && Number.isFinite(size) ? size : 0;
}

async function loadZipArchive(
  buffer: ArrayBuffer,
  formatLabel: string
): Promise<ZipArchiveContext> {
  const bytes = new Uint8Array(buffer);
  const hasZipHeader =
    bytes.length >= 4 &&
    bytes[0] === 0x50 && // P
    bytes[1] === 0x4b && // K
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (!hasZipHeader) {
    throw new DocConversionError(
      `The file is not a valid ${formatLabel} archive.`,
      "CORRUPT_FILE"
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new DocConversionError(
      `Could not open this ${formatLabel} file. The archive may be corrupted or encrypted.`,
      "CORRUPT_FILE"
    );
  }

  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new DocConversionError(
      "Archive exceeds safe uncompressed size limits.",
      "CORRUPT_FILE"
    );
  }

  let totalDeclaredBytes = 0;
  for (const entry of entries) {
    const size = getZipEntryDeclaredSize(entry);
    if (size < 0 || size > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new DocConversionError(
        "Archive exceeds safe uncompressed size limits.",
        "CORRUPT_FILE"
      );
    }
    totalDeclaredBytes += size;
    if (totalDeclaredBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new DocConversionError(
        "Archive exceeds safe uncompressed size limits.",
        "CORRUPT_FILE"
      );
    }
  }

  return { zip, readBytes: 0 };
}

async function readZipText(
  ctx: ZipArchiveContext,
  path: string
): Promise<string | null> {
  const file = ctx.zip.file(path);
  if (!file) return null;

  const declaredSize = getZipEntryDeclaredSize(file);
  if (
    declaredSize < 0 ||
    ctx.readBytes + declaredSize > MAX_ZIP_UNCOMPRESSED_BYTES
  ) {
    throw new DocConversionError(
      "Archive exceeds safe uncompressed size limits.",
      "CORRUPT_FILE"
    );
  }

  const text = await file.async("string");
  const byteLength = new TextEncoder().encode(text).byteLength;
  ctx.readBytes += byteLength;
  if (ctx.readBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
    throw new DocConversionError(
      "Archive exceeds safe uncompressed size limits.",
      "CORRUPT_FILE"
    );
  }

  return text;
}

function renderGfmTable(rows: string[][]): string {
  const nonEmptyRows = rows.filter((row) => row.some((cell) => cell.length > 0));
  if (nonEmptyRows.length === 0) return "";

  const colCount = Math.max(...nonEmptyRows.map((row) => row.length));
  if (colCount === 0) return "";

  const formatRow = (row: string[]) => {
    const padded = Array.from({ length: colCount }, (_, idx) => {
      const cell = (row[idx] ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
      return cell || " ";
    });
    return `| ${padded.join(" | ")} |`;
  };

  const header = formatRow(nonEmptyRows[0]!);
  const separator = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`;
  const body = nonEmptyRows.slice(1).map(formatRow);

  return [header, separator, ...body].join("\n");
}

function wrapInlineFormatting(
  text: string,
  options: { bold?: boolean; italic?: boolean; code?: boolean }
): string {
  if (!text) return "";
  const leadingSpace = text.match(/^\s*/)?.[0] ?? "";
  const trailingSpace = text.match(/\s*$/)?.[0] ?? "";
  const core = text.trim();
  if (!core) return text;

  let formatted = core;
  if (options.code) {
    formatted = `\`${formatted.replace(/`/g, "\\`")}\``;
  } else {
    if (options.bold && options.italic) {
      formatted = `***${formatted}***`;
    } else if (options.bold) {
      formatted = `**${formatted}**`;
    } else if (options.italic) {
      formatted = `*${formatted}*`;
    }
  }

  return `${leadingSpace}${formatted}${trailingSpace}`;
}

interface RelationshipMap {
  byId: Record<string, { type: string; target: string }>;
}

async function readRelationships(
  ctx: ZipArchiveContext,
  relsPath: string
): Promise<RelationshipMap> {
  const byId: Record<string, { type: string; target: string }> = {};
  const xml = await readZipText(ctx, relsPath);
  if (!xml) return { byId };
  const root = parseXml(xml);
  if (!root) return { byId };

  for (const rel of findDescendants(root, "Relationship")) {
    const id = rel.attrs["Id"];
    const target = rel.attrs["Target"];
    const type = rel.attrs["Type"] ?? "";
    if (id && target) {
      byId[id] = { type, target };
    }
  }
  return { byId };
}

function resolveZipRelativePath(baseDir: string, relativeTarget: string): string {
  const parts = baseDir ? baseDir.split("/").filter(Boolean) : [];
  for (const segment of relativeTarget.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

function extractDrawingParagraphText(
  pNode: XmlNode,
  rels?: RelationshipMap
): string {
  let out = "";
  for (const child of pNode.children) {
    const local = stripXmlNamespace(child.name);
    if (local === "r") {
      const rPr = findChild(child, "rPr");
      const bold = rPr?.attrs["b"] === "1" || rPr?.attrs["b"] === "true";
      const italic = rPr?.attrs["i"] === "1" || rPr?.attrs["i"] === "true";
      const tNode = findChild(child, "t");
      const raw = tNode ? collectText(tNode) : collectText(child);
      const formatted = wrapInlineFormatting(raw, { bold, italic });

      const hlink = rPr ? findChild(rPr, "hlinkClick") : undefined;
      const rId = hlink?.attrs["r:id"];
      const target = rId && rels ? rels.byId[rId]?.target : undefined;
      if (target && formatted.trim() && isSafeMarkdownUrl(target)) {
        out += `[${formatted.trim()}](${target})`;
      } else {
        out += formatted;
      }
    } else if (local === "fld") {
      const tNode = findChild(child, "t");
      out += tNode ? collectText(tNode) : collectText(child);
    } else if (local === "br") {
      out += " ";
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function extractPptxShapeLines(
  spNode: XmlNode,
  options: { isBodyPlaceholder: boolean; rels?: RelationshipMap }
): string[] {
  const txBody = findChild(spNode, "txBody");
  if (!txBody) return [];

  const lines: string[] = [];
  for (const pNode of findChildren(txBody, "p")) {
    const text = extractDrawingParagraphText(pNode, options.rels);
    if (!text) continue;

    const pPr = findChild(pNode, "pPr");
    const lvlRaw = pPr?.attrs["lvl"];
    const lvl = lvlRaw ? Number.parseInt(lvlRaw, 10) : 0;
    const hasBuNone = Boolean(pPr && findChild(pPr, "buNone"));
    const hasBuAutoNum = Boolean(pPr && findChild(pPr, "buAutoNum"));
    const hasBuChar = Boolean(pPr && findChild(pPr, "buChar"));

    const isListItem =
      !hasBuNone &&
      (hasBuChar || hasBuAutoNum || (lvlRaw !== undefined) || options.isBodyPlaceholder);

    if (isListItem) {
      const indent = "  ".repeat(Number.isFinite(lvl) && lvl > 0 ? lvl : 0);
      const prefix = hasBuAutoNum ? "1. " : "- ";
      lines.push(`${indent}${prefix}${text}`);
    } else {
      lines.push(text);
    }
  }
  return lines;
}

function extractPptxTable(tblNode: XmlNode, rels?: RelationshipMap): string {
  const rows: string[][] = [];
  for (const tr of findChildren(tblNode, "tr")) {
    const cells: string[] = [];
    for (const tc of findChildren(tr, "tc")) {
      const txBody = findChild(tc, "txBody");
      if (!txBody) {
        cells.push("");
        continue;
      }
      const cellParts = findChildren(txBody, "p")
        .map((p) => extractDrawingParagraphText(p, rels))
        .filter(Boolean);
      cells.push(cellParts.join(" "));
    }
    rows.push(cells);
  }
  return renderGfmTable(rows);
}

function getPlaceholderType(spNode: XmlNode): string | undefined {
  const nvSpPr = findChild(spNode, "nvSpPr");
  const nvPr = nvSpPr ? findChild(nvSpPr, "nvPr") : undefined;
  const ph = nvPr ? findChild(nvPr, "ph") : undefined;
  return ph?.attrs["type"];
}

export async function extractPptxToMarkdown(buffer: ArrayBuffer): Promise<string> {
  const ctx = await loadZipArchive(buffer, "PPTX");

  const slideEntries = Object.keys(ctx.zip.files)
    .map((path) => {
      const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { path, num: Number.parseInt(match[1]!, 10) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => entry !== null)
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new DocConversionError(
      "No slides were found in this PPTX file.",
      "CORRUPT_FILE"
    );
  }

  const slideSections: string[] = [];

  for (const entry of slideEntries) {
    const slideXml = await readZipText(ctx, entry.path);
    if (!slideXml) continue;

    const root = parseXml(slideXml);
    if (!root) continue;

    const rels = await readRelationships(
      ctx,
      `ppt/slides/_rels/slide${entry.num}.xml.rels`
    );

    const spTree = findDescendants(root, "spTree")[0];
    let slideTitle = "";
    const bodyBlocks: string[] = [];

    if (spTree) {
      for (const child of spTree.children) {
        const local = stripXmlNamespace(child.name);
        if (local === "sp") {
          const phType = getPlaceholderType(child);
          if ((phType === "title" || phType === "ctrTitle") && !slideTitle) {
            const titleLines = extractPptxShapeLines(child, {
              isBodyPlaceholder: false,
              rels,
            });
            slideTitle = titleLines.join(" ").trim();
            continue;
          }
          if (phType === "sldNum" || phType === "dt" || phType === "ftr") {
            continue;
          }
          const lines = extractPptxShapeLines(child, {
            isBodyPlaceholder: phType === "body" || phType === "subTitle",
            rels,
          });
          if (lines.length > 0) {
            bodyBlocks.push(lines.join("\n"));
          }
        } else if (local === "graphicFrame") {
          for (const tbl of findDescendants(child, "tbl")) {
            const tableMd = extractPptxTable(tbl, rels);
            if (tableMd) bodyBlocks.push(tableMd);
          }
        }
      }
    }

    // Speaker notes via relationship first, then numeric fallback
    let notesPath: string | undefined;
    for (const rel of Object.values(rels.byId)) {
      if (rel.type.toLowerCase().includes("notesslide")) {
        notesPath = resolveZipRelativePath("ppt/slides", rel.target);
        break;
      }
    }
    if (!notesPath) {
      notesPath = `ppt/notesSlides/notesSlide${entry.num}.xml`;
    }

    const notesXml = await readZipText(ctx, notesPath);
    if (notesXml) {
      const notesRoot = parseXml(notesXml);
      if (notesRoot) {
        const notesLines: string[] = [];
        for (const sp of findDescendants(notesRoot, "sp")) {
          const phType = getPlaceholderType(sp);
          if (phType === "sldImg" || phType === "sldNum" || phType === "hdr" || phType === "ftr" || phType === "dt") {
            continue;
          }
          const lines = extractPptxShapeLines(sp, { isBodyPlaceholder: false });
          notesLines.push(...lines);
        }
        if (notesLines.length > 0) {
          bodyBlocks.push(`**Speaker Notes:**\n\n${notesLines.join("\n\n")}`);
        }
      }
    }

    if (slideTitle || bodyBlocks.length > 0) {
      const heading = slideTitle
        ? `## Slide ${entry.num}: ${slideTitle}`
        : `## Slide ${entry.num}`;
      const content = bodyBlocks.join("\n\n");
      slideSections.push(content ? `${heading}\n\n${content}` : heading);
    }
  }

  if (slideSections.length === 0) {
    throw new DocConversionError(
      "No extractable text was found in this PPTX presentation.",
      "NO_TEXT_EXTRACTED"
    );
  }

  return slideSections.join("\n\n");
}

const MONOSPACE_FONT_PATTERN = /(courier|consolas|monaco|menlo|jetbrains|fira\s*code|source\s*code|mono)/i;

type DocxNumberingMap = Record<string, Record<number, "ordered" | "bullet">>;

async function readDocxNumbering(ctx: ZipArchiveContext): Promise<DocxNumberingMap> {
  const xml = await readZipText(ctx, "word/numbering.xml");
  if (!xml) return {};
  const root = parseXml(xml);
  if (!root) return {};

  const abstractFormats: Record<string, Record<number, "ordered" | "bullet">> = {};
  for (const abs of findChildren(root, "abstractNum")) {
    const absId = abs.attrs["w:abstractNumId"];
    if (!absId) continue;
    const levels: Record<number, "ordered" | "bullet"> = {};
    for (const lvl of findChildren(abs, "lvl")) {
      const ilvl = Number.parseInt(lvl.attrs["w:ilvl"] ?? "0", 10);
      const numFmt = findChild(lvl, "numFmt")?.attrs["w:val"]?.toLowerCase() ?? "bullet";
      levels[Number.isFinite(ilvl) ? ilvl : 0] =
        numFmt === "bullet" || numFmt === "none" ? "bullet" : "ordered";
    }
    abstractFormats[absId] = levels;
  }

  const numMap: DocxNumberingMap = {};
  for (const num of findChildren(root, "num")) {
    const numId = num.attrs["w:numId"];
    const absRef = findChild(num, "abstractNumId")?.attrs["w:val"];
    if (numId && absRef && abstractFormats[absRef]) {
      numMap[numId] = abstractFormats[absRef]!;
    }
  }
  return numMap;
}

function isWordFlagEnabled(rPr: XmlNode | undefined, tagName: string): boolean {
  if (!rPr) return false;
  const node = findChild(rPr, tagName);
  if (!node) return false;
  const val = node.attrs["w:val"]?.toLowerCase();
  return val !== "0" && val !== "false" && val !== "off";
}

function isWordCodeRun(rPr: XmlNode | undefined): boolean {
  if (!rPr) return false;
  const rStyle = findChild(rPr, "rStyle")?.attrs["w:val"] ?? "";
  if (/code|verbatim|mono/i.test(rStyle)) return true;
  const rFonts = findChild(rPr, "rFonts");
  if (!rFonts) return false;
  const fontName =
    rFonts.attrs["w:ascii"] ??
    rFonts.attrs["w:hAnsi"] ??
    rFonts.attrs["w:cs"] ??
    "";
  return MONOSPACE_FONT_PATTERN.test(fontName);
}

function extractDocxRunText(rNode: XmlNode): string {
  const rPr = findChild(rNode, "rPr");
  const bold = isWordFlagEnabled(rPr, "b");
  const italic = isWordFlagEnabled(rPr, "i");
  const code = isWordCodeRun(rPr);

  let raw = "";
  for (const child of rNode.children) {
    const local = stripXmlNamespace(child.name);
    if (local === "t" || local === "delText") {
      raw += collectText(child);
    } else if (local === "tab") {
      raw += " ";
    } else if (local === "br" || local === "cr") {
      raw += "\n";
    }
  }

  return wrapInlineFormatting(raw, { bold, italic, code });
}

function extractDocxParagraphInline(
  pNode: XmlNode,
  rels: RelationshipMap
): string {
  let out = "";
  for (const child of pNode.children) {
    const local = stripXmlNamespace(child.name);
    if (local === "r") {
      out += extractDocxRunText(child);
    } else if (local === "hyperlink") {
      let linkText = "";
      for (const rNode of findChildren(child, "r")) {
        linkText += extractDocxRunText(rNode);
      }
      const trimmedLinkText = linkText.trim();
      const rId = child.attrs["r:id"];
      const anchor = child.attrs["w:anchor"];
      const target = (rId && rels.byId[rId]?.target) || (anchor ? `#${anchor}` : "");
      if (trimmedLinkText && target && isSafeMarkdownUrl(target)) {
        const lead = linkText.match(/^\s*/)?.[0] ?? "";
        const trail = linkText.match(/\s*$/)?.[0] ?? "";
        out += `${lead}[${trimmedLinkText}](${target})${trail}`;
      } else {
        out += linkText;
      }
    }
  }
  return out.replace(/[ \t]+/g, " ").trim();
}

function getHeadingPrefix(styleVal: string): string | null {
  const normalized = styleVal.trim().toLowerCase();
  if (normalized === "title") return "# ";
  if (normalized === "subtitle") return "## ";
  const match = normalized.match(/^heading\s*([1-6])$/);
  if (match) {
    const level = Number.parseInt(match[1]!, 10);
    return `${"#".repeat(level)} `;
  }
  return null;
}

interface DocxBlock {
  kind: "list" | "block";
  text: string;
}

function parseDocxParagraph(
  pNode: XmlNode,
  rels: RelationshipMap,
  numbering: DocxNumberingMap
): DocxBlock | null {
  const text = extractDocxParagraphInline(pNode, rels);
  if (!text) return null;

  const pPr = findChild(pNode, "pPr");
  const pStyle = pPr ? findChild(pPr, "pStyle")?.attrs["w:val"] ?? "" : "";

  const headingPrefix = getHeadingPrefix(pStyle);
  if (headingPrefix) {
    return { kind: "block", text: `${headingPrefix}${text}` };
  }

  const numPr = pPr ? findChild(pPr, "numPr") : undefined;
  if (numPr) {
    const ilvlRaw = findChild(numPr, "ilvl")?.attrs["w:val"] ?? "0";
    const ilvl = Number.parseInt(ilvlRaw, 10);
    const numId = findChild(numPr, "numId")?.attrs["w:val"] ?? "";
    const level = Number.isFinite(ilvl) && ilvl > 0 ? ilvl : 0;
    const fmt = numbering[numId]?.[level] ?? (/number/i.test(pStyle) ? "ordered" : "bullet");
    const indent = "  ".repeat(level);
    const marker = fmt === "ordered" ? "1. " : "- ";
    return { kind: "list", text: `${indent}${marker}${text}` };
  }

  if (/^list\s*bullet/i.test(pStyle)) {
    return { kind: "list", text: `- ${text}` };
  }
  if (/^list\s*number/i.test(pStyle)) {
    return { kind: "list", text: `1. ${text}` };
  }

  if (/code|verbatim|preformatted/i.test(pStyle) && !text.startsWith("`")) {
    return { kind: "block", text: `\`\`\`\n${text}\n\`\`\`` };
  }

  return { kind: "block", text };
}

function extractDocxTable(tblNode: XmlNode, rels: RelationshipMap): string {
  const rows: string[][] = [];
  for (const tr of findChildren(tblNode, "tr")) {
    const cells: string[] = [];
    for (const tc of findChildren(tr, "tc")) {
      const cellParts = findChildren(tc, "p")
        .map((p) => extractDocxParagraphInline(p, rels))
        .filter(Boolean);
      cells.push(cellParts.join(" "));
    }
    rows.push(cells);
  }
  return renderGfmTable(rows);
}

export async function extractDocxToMarkdown(buffer: ArrayBuffer): Promise<string> {
  const ctx = await loadZipArchive(buffer, "DOCX");
  const docXml = await readZipText(ctx, "word/document.xml");
  if (!docXml) {
    throw new DocConversionError(
      "Could not find word/document.xml inside this DOCX archive.",
      "CORRUPT_FILE"
    );
  }

  const root = parseXml(docXml);
  const body = root ? findChild(root, "body") : undefined;
  if (!body) {
    throw new DocConversionError(
      "This DOCX file does not contain a readable document body.",
      "CORRUPT_FILE"
    );
  }

  const [rels, numbering] = await Promise.all([
    readRelationships(ctx, "word/_rels/document.xml.rels"),
    readDocxNumbering(ctx),
  ]);

  const blocks: DocxBlock[] = [];
  for (const child of body.children) {
    const local = stripXmlNamespace(child.name);
    if (local === "p") {
      const parsed = parseDocxParagraph(child, rels, numbering);
      if (parsed) blocks.push(parsed);
    } else if (local === "tbl") {
      const tableMd = extractDocxTable(child, rels);
      if (tableMd) blocks.push({ kind: "block", text: tableMd });
    }
  }

  if (blocks.length === 0) {
    throw new DocConversionError(
      "No extractable text was found in this DOCX document.",
      "NO_TEXT_EXTRACTED"
    );
  }

  const parts: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const current = blocks[i]!;
    const prev = blocks[i - 1];
    if (i > 0) {
      parts.push(current.kind === "list" && prev?.kind === "list" ? "\n" : "\n\n");
    }
    parts.push(current.text);
  }

  return parts.join("");
}

export interface DocumentConversionInput extends DocumentInputMetadata {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface DocumentConversionResult {
  markdown: string;
  format: SupportedDocFormat;
  suggestedTitle: string;
  suggestedFilename: string;
}

export async function convertDocumentToMarkdown(
  input: DocumentConversionInput,
  options?: { pdfLoader?: PdfDocumentLoader }
): Promise<DocumentConversionResult> {
  const format = validateDocumentInput(input);
  const buffer = await input.arrayBuffer();

  if (buffer.byteLength <= 0) {
    throw new DocConversionError(
      "The selected file is empty (0 bytes) and cannot be converted.",
      "EMPTY_FILE"
    );
  }

  let rawMarkdown: string;
  switch (format) {
    case "pdf":
      rawMarkdown = await extractPdfToMarkdown(buffer, options?.pdfLoader);
      break;
    case "pptx":
      rawMarkdown = await extractPptxToMarkdown(buffer);
      break;
    case "docx":
      rawMarkdown = await extractDocxToMarkdown(buffer);
      break;
  }

  const markdown = sanitizeMarkdownOutput(rawMarkdown);
  if (!markdown) {
    throw new DocConversionError(
      "No readable content remained after converting this document.",
      "NO_TEXT_EXTRACTED"
    );
  }

  const baseName = input.name.replace(/\.[^/.]+$/, "").trim() || "converted-document";

  return {
    markdown,
    format,
    suggestedTitle: baseName,
    suggestedFilename: `${baseName}.md`,
  };
}
