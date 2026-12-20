import type { ChunkSourceMeta, DocumentChunkInput, PageTextInput } from "./types";

export const DEFAULT_MAX_CHUNK_CHARS = 1600;
export const DEFAULT_OVERLAP_CHARS = 200;

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

const MAX_HEADING_LEN = 120;
const MD_HEADING_RE = /^#{1,6}\s+(.+)$/;
const MD_SECTION_RE = /^#{1,3}\s+(.+?)\s*$/;
const KEYWORD_HEADING_RE =
  /^(?:unit|chapter|section|module|part|topic|lecture|lesson|appendix)\b[\s\-:.]*[a-z0-9]+(?:\.[0-9]+)*(?:[\s\-:]+.+)?$/i;
const NUMBERED_HEADING_RE = /^\d+(?:\.\d+)+\.?\s+[A-Za-z].*$/;
const COMMENT_PAGE_RE = /^<!--\s*Page\s+(\d+)\s*-->$/i;
const RULE_PAGE_RE = /^---\s*Page\s+(\d+)\s*---$/i;
const HEADING_PAGE_RE = /^#{1,3}\s+(?:Page|Slide)\s+(\d+)(?:\s*[:\-–—]\s*(.+))?$/i;

/** Deterministic token estimator (~4 chars per token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function normalizeHeading(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_HEADING_LEN);
}

/** Detect common academic or technical section headings from text. */
export function detectSectionHeading(text: string): string | null {
  if (!text) return null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const mdMatch = MD_HEADING_RE.exec(line);
    if (mdMatch?.[1]) {
      const cleaned = normalizeHeading(mdMatch[1].replace(/\s+#+$/, ""));
      return cleaned || null;
    }
    if (
      line.length <= 140 &&
      !/[.;!?]$/.test(line) &&
      (KEYWORD_HEADING_RE.test(line) || NUMBERED_HEADING_RE.test(line))
    ) {
      return normalizeHeading(line);
    }
  }
  return null;
}

function findSplitPoint(str: string, end: number, minSplit: number): number {
  const para = str.lastIndexOf("\n\n", end);
  if (para >= minSplit) return para;
  for (let i = end - 1; i >= minSplit; i--) {
    const ch = str[i];
    const next = str[i + 1];
    if ((ch === "." || ch === "!" || ch === "?") && (!next || /\s/.test(next))) return i + 1;
  }
  for (let i = end; i >= minSplit; i--) {
    if (/\s/.test(str[i] ?? "")) return i;
  }
  return end;
}

function splitTextWithOverlap(text: string, maxChars: number, overlapChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const limit = Math.max(1, Math.floor(maxChars));
  if (trimmed.length <= limit) return [trimmed];

  const overlap = Math.min(Math.max(0, Math.floor(overlapChars)), limit - 1);
  const minSplitOffset = Math.max(1, Math.floor(limit * 0.25));
  const parts: string[] = [];
  let start = 0;

  while (start < trimmed.length) {
    const end = Math.min(start + limit, trimmed.length);
    const splitEnd =
      end >= trimmed.length
        ? trimmed.length
        : findSplitPoint(trimmed, end, start + minSplitOffset);
    const slice = trimmed.slice(start, splitEnd).trim();
    if (slice.length > 0) parts.push(slice);
    if (splitEnd >= trimmed.length) break;

    let nextStart = overlap > 0 ? Math.max(start + 1, splitEnd - overlap) : splitEnd;
    if (overlap > 0 && nextStart > start + 1) {
      const space = trimmed.indexOf(" ", nextStart);
      if (space !== -1 && space < splitEnd - 1) nextStart = space + 1;
    }
    while (nextStart < trimmed.length && /\s/.test(trimmed[nextStart] ?? "")) nextStart++;
    start = nextStart > start ? nextStart : splitEnd;
  }
  return parts;
}

function appendChunks(
  target: DocumentChunkInput[],
  text: string,
  meta: ChunkSourceMeta,
  section: string,
  page: number | null,
  options?: ChunkOptions
): void {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHUNK_CHARS;
  const overlapChars = options?.overlapChars ?? DEFAULT_OVERLAP_CHARS;
  for (const content of splitTextWithOverlap(text, maxChars, overlapChars)) {
    target.push({
      assetId: meta.assetId,
      groupId: meta.groupId,
      title: meta.title,
      section,
      pageStart: page,
      pageEnd: page,
      chunkIndex: target.length,
      content,
      tokenEstimate: estimateTokens(content),
    });
  }
}

/** Chunk page-indexed document text while preserving page and section metadata. */
export function chunkPages(
  pages: PageTextInput[],
  meta: ChunkSourceMeta,
  options?: ChunkOptions
): DocumentChunkInput[] {
  const ordered = pages.filter((p) => p.pageNumber >= 1).sort((a, b) => a.pageNumber - b.pageNumber);
  const chunks: DocumentChunkInput[] = [];
  let currentSection = "Document Start";

  for (const page of ordered) {
    const text = page.text.trim();
    if (!text) continue;
    const heading = detectSectionHeading(text);
    if (heading) currentSection = heading;
    appendChunks(chunks, text, meta, currentSection, page.pageNumber, options);
  }
  return chunks;
}

/** Chunk Markdown documents, extracting page/slide markers and heading sections. */
export function chunkMarkdownDocument(
  markdown: string,
  meta: ChunkSourceMeta,
  options?: ChunkOptions
): DocumentChunkInput[] {
  if (!markdown.trim()) return [];
  const chunks: DocumentChunkInput[] = [];
  let section = "Document Start";
  let page: number | null = null;
  let bufSection = section;
  let bufPage: number | null = page;
  let buffer: string[] = [];
  let inFence = false;

  const flush = (): void => {
    const block = buffer.join("\n").trim();
    buffer = [];
    if (block) appendChunks(chunks, block, meta, bufSection, bufPage, options);
  };
  const pushLine = (line: string): void => {
    if (buffer.length === 0) {
      bufSection = section;
      bufPage = page;
    }
    buffer.push(line);
  };

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      pushLine(line);
      continue;
    }
    if (!inFence) {
      const pageMatch =
        COMMENT_PAGE_RE.exec(trimmed) ?? RULE_PAGE_RE.exec(trimmed) ?? HEADING_PAGE_RE.exec(trimmed);
      if (pageMatch?.[1]) {
        flush();
        page = Number(pageMatch[1]);
        if (pageMatch[2]?.trim()) section = normalizeHeading(pageMatch[2]);
        continue;
      }
      const headingMatch = MD_SECTION_RE.exec(trimmed);
      if (headingMatch?.[1]) {
        flush();
        section = normalizeHeading(headingMatch[1].replace(/\s+#+$/, ""));
        pushLine(line);
        continue;
      }
    }
    pushLine(line);
  }
  flush();
  return chunks;
}
