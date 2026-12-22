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

interface TextSlice {
  content: string;
  start: number;
  end: number;
}

interface PageSegment {
  pageNumber: number;
  text: string;
}

interface PageSpan {
  pageNumber: number;
  start: number;
  end: number;
}

/** Deterministic token estimator (~4 chars per token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function normalizeHeading(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_HEADING_LEN);
}

function detectHeadingLine(rawLine: string): string | null {
  const line = rawLine.trim();
  if (!line) return null;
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
  return null;
}

function findFirstSectionHeading(text: string): { heading: string; lineIndex: number } | null {
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const heading = detectHeadingLine(lines[i]!);
    if (heading) return { heading, lineIndex: i };
  }
  return null;
}

/** Detect common academic or technical section headings from text. */
export function detectSectionHeading(text: string): string | null {
  return findFirstSectionHeading(text)?.heading ?? null;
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

function splitTextWithSpans(text: string, maxChars: number, overlapChars: number): TextSlice[] {
  const leadingWs = text.search(/\S/);
  if (leadingWs === -1) return [];
  const trailingWs = text.length - text.trimEnd().length;
  const trimmed = text.slice(leadingWs, text.length - trailingWs);
  const limit = Math.max(1, Math.floor(maxChars));
  if (trimmed.length <= limit) {
    return [{ content: trimmed, start: leadingWs, end: leadingWs + trimmed.length }];
  }

  const overlap = Math.min(Math.max(0, Math.floor(overlapChars)), limit - 1);
  const minSplitOffset = Math.max(1, Math.floor(limit * 0.25));
  const parts: TextSlice[] = [];
  let start = 0;

  while (start < trimmed.length) {
    const end = Math.min(start + limit, trimmed.length);
    const splitEnd =
      end >= trimmed.length
        ? trimmed.length
        : findSplitPoint(trimmed, end, start + minSplitOffset);

    let sliceStart = start;
    while (sliceStart < splitEnd && /\s/.test(trimmed[sliceStart] ?? "")) sliceStart++;
    let sliceEnd = splitEnd;
    while (sliceEnd > sliceStart && /\s/.test(trimmed[sliceEnd - 1] ?? "")) sliceEnd--;

    if (sliceEnd > sliceStart) {
      parts.push({
        content: trimmed.slice(sliceStart, sliceEnd),
        start: leadingWs + sliceStart,
        end: leadingWs + sliceEnd,
      });
    }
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
  pageStart: number | null,
  pageEnd: number | null,
  options?: ChunkOptions
): void {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHUNK_CHARS;
  const overlapChars = options?.overlapChars ?? DEFAULT_OVERLAP_CHARS;
  for (const { content } of splitTextWithSpans(text, maxChars, overlapChars)) {
    target.push({
      assetId: meta.assetId,
      groupId: meta.groupId,
      title: meta.title,
      section,
      pageStart,
      pageEnd,
      chunkIndex: target.length,
      content,
      tokenEstimate: estimateTokens(content),
    });
  }
}

function joinPageSeparator(prevText: string, nextText: string): string {
  const lastLine = prevText.slice(prevText.lastIndexOf("\n") + 1).trim();
  const endsSentenceOrBlock =
    /[.!?:]["')\]]*$/.test(prevText) || detectHeadingLine(lastLine) !== null;
  const startsBlock = /^(?:#{1,6}\s|[-*•]\s|\d+[.)]\s)/.test(nextText);
  return endsSentenceOrBlock || startsBlock ? "\n\n" : " ";
}

function flushPageSegments(
  target: DocumentChunkInput[],
  segments: PageSegment[],
  meta: ChunkSourceMeta,
  section: string,
  options?: ChunkOptions
): void {
  if (segments.length === 0) return;

  let combined = "";
  const spans: PageSpan[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (i > 0) {
      combined += joinPageSeparator(segments[i - 1]!.text, seg.text);
    }
    const start = combined.length;
    combined += seg.text;
    spans.push({ pageNumber: seg.pageNumber, start, end: combined.length });
  }

  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHUNK_CHARS;
  const overlapChars = options?.overlapChars ?? DEFAULT_OVERLAP_CHARS;
  const slices = splitTextWithSpans(combined, maxChars, overlapChars);

  let spanCursor = 0;
  for (const slice of slices) {
    while (spanCursor > 0 && spans[spanCursor - 1]!.end > slice.start) spanCursor--;
    while (spanCursor < spans.length && spans[spanCursor]!.end <= slice.start) spanCursor++;

    let pageStart = Infinity;
    let pageEnd = -Infinity;
    for (let j = spanCursor; j < spans.length && spans[j]!.start < slice.end; j++) {
      const span = spans[j]!;
      if (span.end > slice.start) {
        if (span.pageNumber < pageStart) pageStart = span.pageNumber;
        if (span.pageNumber > pageEnd) pageEnd = span.pageNumber;
      }
    }

    const fallbackPage = spans[Math.min(spanCursor, spans.length - 1)]!.pageNumber;
    target.push({
      assetId: meta.assetId,
      groupId: meta.groupId,
      title: meta.title,
      section,
      pageStart: Number.isFinite(pageStart) ? pageStart : fallbackPage,
      pageEnd: Number.isFinite(pageEnd) ? pageEnd : fallbackPage,
      chunkIndex: target.length,
      content: slice.content,
      tokenEstimate: estimateTokens(slice.content),
    });
  }
}

/** Chunk page-indexed document text across page boundaries while preserving page ranges and section metadata. */
export function chunkPages(
  pages: PageTextInput[],
  meta: ChunkSourceMeta,
  options?: ChunkOptions
): DocumentChunkInput[] {
  const ordered = pages.filter((p) => p.pageNumber >= 1).sort((a, b) => a.pageNumber - b.pageNumber);
  const chunks: DocumentChunkInput[] = [];
  let currentSection = "Document Start";
  let sectionSegments: PageSegment[] = [];

  const flushSection = (): void => {
    flushPageSegments(chunks, sectionSegments, meta, currentSection, options);
    sectionSegments = [];
  };

  for (const page of ordered) {
    const text = page.text.trim();
    if (!text) continue;

    const lines = text.split(/\r?\n/);
    let pending: string[] = [];
    let hasBodyInPending = false;
    let inFence = false;

    for (const line of lines) {
      if (/^```/.test(line.trim())) {
        inFence = !inFence;
        pending.push(line);
        hasBodyInPending = true;
        continue;
      }
      const heading = inFence ? null : detectHeadingLine(line);
      if (heading && heading !== currentSection && (pending.length === 0 || hasBodyInPending)) {
        const before = pending.join("\n").trim();
        if (before) {
          sectionSegments.push({ pageNumber: page.pageNumber, text: before });
        }
        flushSection();
        currentSection = heading;
        pending = [line];
        hasBodyInPending = false;
      } else {
        pending.push(line);
        if (!heading && line.trim()) hasBodyInPending = true;
      }
    }

    const tail = pending.join("\n").trim();
    if (tail) {
      sectionSegments.push({ pageNumber: page.pageNumber, text: tail });
    }
  }

  flushSection();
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
    if (block) appendChunks(chunks, block, meta, bufSection, bufPage, bufPage, options);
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
