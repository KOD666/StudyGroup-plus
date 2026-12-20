import { DEFAULT_QUESTION_MARKS } from "./constants";
import type { ParsedExamPaper, ParsedPaperQuestion } from "./types";

const YEAR_REGEX = /(?:^|[^0-9])(199\d|20[0-2]\d|203[0-5])(?![0-9])/g;
const QUESTION_PREFIX_REGEX =
  /^(?:q\.?\s*\d+\s*[.):\-]?|\d{1,3}\s*[.)]|\([a-z0-9]{1,2}\)|[a-z]\))\s+(.+)$/i;

const METADATA_LINE_REGEX =
  /^(?:time|duration|max(?:imum)?\s*marks|total\s*marks|pass\s*marks|instructions?|note|course(?:\s*code)?|subject|semester|date|roll\s*no|answer\s+any|attempt\s+any)\b\s*[:\-]?/i;

const SECTION_HEADER_REGEX = /^(?:section|part|group)\s+[a-z0-9]+\b/i;

function findYearInText(text: string): number | null {
  YEAR_REGEX.lastIndex = 0;
  const match = YEAR_REGEX.exec(text);
  if (!match || !match[1]) return null;
  const year = Number(match[1]);
  return year >= 1990 && year <= 2035 ? year : null;
}

/**
 * Extracts a plausible exam year (1990..2035) from paper headers or title,
 * falling back to the current calendar year when none is found.
 */
export function detectPaperYear(text: string, fallbackTitle?: string): number {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const headerLines: string[] = [];
  for (const line of lines.slice(0, 10)) {
    if (QUESTION_PREFIX_REGEX.test(line)) break;
    headerLines.push(line);
  }

  return (
    findYearInText(headerLines.join(" ")) ??
    (fallbackTitle ? findYearInText(fallbackTitle) : null) ??
    findYearInText(text) ??
    new Date().getFullYear()
  );
}

/**
 * Detects section-level marks headers such as "Section A (5 Marks each)" or
 * "10 Marks Questions" and returns the per-question marks value, or null.
 */
export function detectSectionMarksHeader(line: string): number | null {
  const trimmed = line.trim();
  if (!trimmed || QUESTION_PREFIX_REGEX.test(trimmed)) return null;

  const isSectionOrBulk =
    SECTION_HEADER_REGEX.test(trimmed) ||
    /\b(?:each|questions|carrying)\b/i.test(trimmed);
  if (!isSectionOrBulk) return null;

  const match =
    trimmed.match(/\(?\s*(\d{1,3})\s*(?:marks?|m)\s*(?:each)?\s*\)?/i) ??
    trimmed.match(/\b(\d{1,3})\s*marks?\b/i);
  if (!match || !match[1]) return null;

  const marks = Number(match[1]);
  return marks > 0 && marks <= 200 ? marks : null;
}

/**
 * Extracts inline marks patterns (e.g. [10], [10 Marks], (5M), (5 Marks),
 * Marks: 8, - 10 marks) and strips the matched tag cleanly.
 */
export function extractMarksFromLine(
  line: string,
  defaultMarks = DEFAULT_QUESTION_MARKS
): { marks: number; cleaned: string } {
  let working = line.trim();
  const patterns: RegExp[] = [
    /(?:^|\s)\[\s*(\d{1,3})\s*(?:marks?|m)?\s*\](?=\s|$)/i,
    /(?:^|\s)\(\s*(\d{1,3})\s*(?:marks?|m)\s*\)(?=\s|$)/i,
    /\(\s*(\d{1,3})\s*\)\s*$/,
    /^marks?\s*[:=-]\s*(\d{1,3})\b[\s,:\-–—]*/i,
    /[\s,:\-–—]+\bmarks?\s*[:=-]\s*(\d{1,3})\s*$/i,
    /[\s,:\-–—]+\b(\d{1,3})\s*(?:marks?|m)\s*$/i,
  ];

  for (const pattern of patterns) {
    const match = working.match(pattern);
    if (match && match[1]) {
      const parsed = Number(match[1]);
      if (parsed > 0 && parsed <= 500) {
        working = working
          .replace(pattern, " ")
          .replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, "")
          .replace(/\s+/g, " ")
          .trim();
        return { marks: parsed, cleaned: working };
      }
    }
  }

  return { marks: defaultMarks, cleaned: working.replace(/\s+/g, " ").trim() };
}

function isMetadataLine(line: string): boolean {
  if (METADATA_LINE_REGEX.test(line)) return true;
  if (SECTION_HEADER_REGEX.test(line) && line.length < 60) return true;
  if (/^(?:university|midterm|mid-term|end\s*sem|final\s*exam)/i.test(line) && line.length < 60) {
    return true;
  }
  return false;
}

/**
 * Parses raw PYQ text into structured questions, tracking section-level marks
 * headers and computing totalMarks strictly as the sum of parsed question marks.
 */
export function parsePyqText(
  rawText: string,
  options?: { paperTitle?: string; year?: number; defaultMarks?: number }
): ParsedExamPaper {
  const baseDefault = options?.defaultMarks ?? DEFAULT_QUESTION_MARKS;
  const year = options?.year ?? detectPaperYear(rawText, options?.paperTitle);
  const paperTitle = options?.paperTitle?.trim() || "Untitled Paper";

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hasPrefixedQuestions = lines.some((l) => QUESTION_PREFIX_REGEX.test(l));
  const rawQuestions: Array<{ text: string; fallbackMarks: number }> = [];
  let activeMarks = baseDefault;

  if (hasPrefixedQuestions) {
    for (const line of lines) {
      const sectionMarks = detectSectionMarksHeader(line);
      if (sectionMarks !== null) {
        activeMarks = sectionMarks;
        continue;
      }
      if (isMetadataLine(line)) continue;

      const prefixed = line.match(QUESTION_PREFIX_REGEX);
      if (prefixed && prefixed[1]) {
        rawQuestions.push({ text: prefixed[1].trim(), fallbackMarks: activeMarks });
      } else if (rawQuestions.length > 0) {
        const current = rawQuestions[rawQuestions.length - 1]!;
        current.text = `${current.text} ${line}`.trim();
      }
    }
  } else {
    for (const line of lines) {
      const sectionMarks = detectSectionMarksHeader(line);
      if (sectionMarks !== null) {
        activeMarks = sectionMarks;
        continue;
      }
      if (isMetadataLine(line)) continue;
      rawQuestions.push({ text: line, fallbackMarks: activeMarks });
    }
  }

  const questions: ParsedPaperQuestion[] = [];
  for (const item of rawQuestions) {
    const { marks, cleaned } = extractMarksFromLine(item.text, item.fallbackMarks);
    if (!cleaned) continue;
    questions.push({
      orderNum: questions.length + 1,
      questionText: cleaned,
      marks,
    });
  }

  const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);
  return { paperTitle, year, totalMarks, questions };
}
