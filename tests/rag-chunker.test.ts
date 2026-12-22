import { describe, it, expect } from "vitest";
import {
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_OVERLAP_CHARS,
  estimateTokens,
  detectSectionHeading,
  chunkPages,
  chunkMarkdownDocument,
} from "@/lib/rag/chunker";
import type { ChunkSourceMeta, PageTextInput } from "@/lib/rag/types";

const BASE_META: ChunkSourceMeta = {
  assetId: "asset-123",
  groupId: "group-456",
  title: "Algorithms & Systems Notes",
};

describe("RAG Chunker constants and token estimation", () => {
  it("exports expected default chunking constants", () => {
    expect(DEFAULT_MAX_CHUNK_CHARS).toBe(1600);
    expect(DEFAULT_OVERLAP_CHARS).toBe(200);
  });

  it("estimates tokens deterministically with Math.ceil(length / 4)", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a")).toBe(1);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    expect(estimateTokens("x".repeat(1600))).toBe(400);
  });
});

describe("detectSectionHeading", () => {
  it("detects Markdown headings of varying levels", () => {
    expect(detectSectionHeading("# Introduction to Biology")).toBe(
      "Introduction to Biology"
    );
    expect(detectSectionHeading("  ##   Thermodynamics & Entropy  ")).toBe(
      "Thermodynamics & Entropy"
    );
    expect(detectSectionHeading("### 3.1 Graph Traversal")).toBe(
      "3.1 Graph Traversal"
    );
  });

  it("detects numbered units, chapters, sections, and numbered titles", () => {
    expect(detectSectionHeading("Unit-1\nSome body text")).toBe("Unit-1");
    expect(detectSectionHeading("Unit 2: Linear Algebra\nMatrix ops")).toBe(
      "Unit 2: Linear Algebra"
    );
    expect(detectSectionHeading("Chapter 3\nCellular Respiration")).toBe(
      "Chapter 3"
    );
    expect(detectSectionHeading("1.2 Asymptotic Notation\nBig-O rules")).toBe(
      "1.2 Asymptotic Notation"
    );
    expect(detectSectionHeading("Section A\nOverview of contract law")).toBe(
      "Section A"
    );
  });

  it("returns a single-line heading capped at 120 characters", () => {
    const longTitle = "# " + "VeryLongHeadingWord ".repeat(10).trim();
    const detected = detectSectionHeading(longTitle);
    expect(detected).not.toBeNull();
    expect(detected!.length).toBeLessThanOrEqual(120);
    expect(detected).not.toContain("\n");
  });

  it("returns null for empty text or ordinary prose sentences", () => {
    expect(detectSectionHeading("")).toBeNull();
    expect(detectSectionHeading("   \n\t  ")).toBeNull();
    expect(
      detectSectionHeading(
        "This paragraph discusses how chapter 3 relates to earlier experiments in the lab."
      )
    ).toBeNull();
  });
});

describe("chunkPages", () => {
  it("skips empty/whitespace pages and defaults section to Document Start before first heading", () => {
    const pages: PageTextInput[] = [
      { pageNumber: 1, text: "   \n\t  " },
      { pageNumber: 2, text: "Preface material before any formal heading." },
      { pageNumber: 3, text: "" },
      { pageNumber: 4, text: "Chapter 1\nFoundational concepts and axioms." },
      { pageNumber: 5, text: "Continuation of foundational examples." },
    ];

    const chunks = chunkPages(pages, BASE_META);

    expect(chunks).toHaveLength(2);
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1]);
    expect(chunks[0]).toMatchObject({
      assetId: BASE_META.assetId,
      groupId: BASE_META.groupId,
      title: BASE_META.title,
      section: "Document Start",
      pageStart: 2,
      pageEnd: 2,
      chunkIndex: 0,
      content: "Preface material before any formal heading.",
      tokenEstimate: estimateTokens("Preface material before any formal heading."),
    });
    expect(chunks[1]).toMatchObject({
      section: "Chapter 1",
      pageStart: 4,
      pageEnd: 5,
      chunkIndex: 1,
    });
    expect(chunks[1]!.content).toContain("Foundational concepts and axioms.");
    expect(chunks[1]!.content).toContain("Continuation of foundational examples.");
  });

  it("preserves pageStart === pageEnd === 1 for a single-page short document", () => {
    const chunks = chunkPages(
      [{ pageNumber: 1, text: "Short single-page summary of paging." }],
      BASE_META
    );

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      section: "Document Start",
      pageStart: 1,
      pageEnd: 1,
      chunkIndex: 0,
      content: "Short single-page summary of paging.",
    });
  });

  it("flows chunks continuously across pages 1 -> 2 -> 3 with accurate page ranges and overlap", () => {
    const p1 = "Page one alpha sentence. ".repeat(18).trim(); // ~450 chars
    const p2 = "Page two beta sentence. ".repeat(18).trim(); // ~432 chars
    const p3 = "Page three gamma sentence. ".repeat(18).trim(); // ~486 chars
    const pages: PageTextInput[] = [
      { pageNumber: 1, text: p1 },
      { pageNumber: 2, text: p2 },
      { pageNumber: 3, text: p3 },
    ];

    const chunks = chunkPages(pages, BASE_META, {
      maxChars: 1000,
      overlapChars: 150,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]).toMatchObject({
      pageStart: 1,
      pageEnd: 2,
      chunkIndex: 0,
    });
    expect(chunks[1]).toMatchObject({
      pageStart: 2,
      pageEnd: 3,
      chunkIndex: 1,
    });

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i]!;
      expect(chunk.chunkIndex).toBe(i);
      expect(chunk.content.length).toBeLessThanOrEqual(1000);
      expect(chunk.pageStart).not.toBeNull();
      expect(chunk.pageEnd).not.toBeNull();
      expect(chunk.pageStart!).toBeLessThanOrEqual(chunk.pageEnd!);
      expect(chunk.tokenEstimate).toBe(estimateTokens(chunk.content));
    }

    // Trailing context from chunk 0 (ending on page 2) overlaps into chunk 1
    const tail0 = chunks[0]!.content.slice(-80);
    expect(chunks[1]!.content).toContain(tail0);
  });

  it("carries overlap from the tail of a full page into the next page chunk", () => {
    const p1 = "Page one alpha sentence. ".repeat(28).trim(); // ~699 chars
    const p2 = "Page two beta sentence. ".repeat(28).trim(); // ~671 chars
    const p3 = "Page three gamma sentence. ".repeat(28).trim(); // ~755 chars

    const chunks = chunkPages(
      [
        { pageNumber: 1, text: p1 },
        { pageNumber: 2, text: p2 },
        { pageNumber: 3, text: p3 },
      ],
      BASE_META,
      { maxChars: 1000, overlapChars: 150 }
    );

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toMatchObject({ pageStart: 1, pageEnd: 1, chunkIndex: 0 });
    expect(chunks[1]).toMatchObject({ pageStart: 1, pageEnd: 2, chunkIndex: 1 });
    expect(chunks[2]).toMatchObject({ pageStart: 2, pageEnd: 3, chunkIndex: 2 });
    expect(chunks[1]!.content).toContain(chunks[0]!.content.slice(-80));
    expect(chunks[2]!.content).toContain(chunks[1]!.content.slice(-80));
  });

  it("joins mid-sentence page breaks without splitting sentences and preserves overlap across page transitions", () => {
    const pages: PageTextInput[] = [
      {
        pageNumber: 1,
        text: "First paragraph ends cleanly.\n\nThis critical sentence starts on page one and",
      },
      {
        pageNumber: 2,
        text: "finishes smoothly on page two without breaking.",
      },
    ];

    const chunks = chunkPages(pages, BASE_META, {
      maxChars: 500,
      overlapChars: 50,
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.pageStart).toBe(1);
    expect(chunks[0]!.pageEnd).toBe(2);
    expect(chunks[0]!.content).toContain(
      "This critical sentence starts on page one and finishes smoothly on page two without breaking."
    );
  });

  it("updates section headings mid-document without mislabeling earlier pages", () => {
    const pages: PageTextInput[] = [
      { pageNumber: 1, text: "Introductory notes on page one." },
      { pageNumber: 2, text: "More introductory notes on page two." },
      { pageNumber: 3, text: "# Chapter 2: Deadlocks\nCoffman conditions start here." },
      { pageNumber: 4, text: "Deadlock prevention strategies continue here." },
    ];

    const chunks = chunkPages(pages, BASE_META);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      section: "Document Start",
      pageStart: 1,
      pageEnd: 2,
      chunkIndex: 0,
    });
    expect(chunks[1]).toMatchObject({
      section: "Chapter 2: Deadlocks",
      pageStart: 3,
      pageEnd: 4,
      chunkIndex: 1,
    });
  });

  it("handles a section heading appearing mid-page without mislabeling preceding text on that page", () => {
    const pages: PageTextInput[] = [
      { pageNumber: 1, text: "# Chapter 1: Paging\nPage tables map virtual to physical." },
      {
        pageNumber: 2,
        text: "TLB hits avoid extra memory lookups.\n\n# Chapter 2: Segmentation\nSegments have base and limit.",
      },
      { pageNumber: 3, text: "Segment faults trap to the OS." },
    ];

    const chunks = chunkPages(pages, BASE_META);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({
      section: "Chapter 1: Paging",
      pageStart: 1,
      pageEnd: 2,
      chunkIndex: 0,
    });
    expect(chunks[0]!.content).toContain("TLB hits avoid extra memory lookups.");
    expect(chunks[0]!.content).not.toContain("Segments have base and limit.");
    expect(chunks[1]).toMatchObject({
      section: "Chapter 2: Segmentation",
      pageStart: 2,
      pageEnd: 3,
      chunkIndex: 1,
    });
    expect(chunks[1]!.content).toContain("Segments have base and limit.");
    expect(chunks[1]!.content).toContain("Segment faults trap to the OS.");
  });

  it("splits oversized page text on paragraph boundaries with overlap and respects maxChars", () => {
    const para1 = "Alpha sentence one. ".repeat(35).trim(); // ~700 chars
    const para2 = "Beta sentence two. ".repeat(35).trim(); // ~665 chars
    const para3 = "Gamma sentence three. ".repeat(35).trim(); // ~770 chars
    const text = `${para1}\n\n${para2}\n\n${para3}`;

    const chunks = chunkPages([{ pageNumber: 7, text }], BASE_META, {
      maxChars: 1000,
      overlapChars: 150,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(1000);
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.pageStart).toBe(7);
      expect(chunk.pageEnd).toBe(7);
      expect(chunk.tokenEstimate).toBe(estimateTokens(chunk.content));
    }

    // Verify overlap between consecutive sub-chunks
    const tail0 = chunks[0]!.content.slice(-80);
    expect(chunks[1]!.content).toContain(tail0);
  });

  it("splits oversized text without paragraph breaks on sentence or space boundaries", () => {
    const longSinglePara = Array.from(
      { length: 80 },
      (_, i) => `Sentence number ${i + 1} explains an important concept.`
    ).join(" ");

    const chunks = chunkPages([{ pageNumber: 1, text: longSinglePara }], BASE_META, {
      maxChars: 500,
      overlapChars: 100,
    });

    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(500);
      expect(chunk.content.length).toBeGreaterThan(0);
    }
    const tail0 = chunks[0]!.content.slice(-50);
    expect(chunks[1]!.content).toContain(tail0);
  });
});

describe("chunkMarkdownDocument", () => {
  it("returns empty array for blank markdown", () => {
    expect(chunkMarkdownDocument("   \n\n  ", BASE_META)).toEqual([]);
  });

  it("tracks markdown headings as section metadata with null pages when no page markers exist", () => {
    const md = [
      "Introductory overview before headings.",
      "",
      "# Module 1: Kinematics",
      "Velocity is the derivative of position.",
      "",
      "## 1.1 Acceleration",
      "Acceleration is the derivative of velocity.",
      "",
      "### Edge Cases",
      "Constant velocity implies zero acceleration.",
    ].join("\n");

    const chunks = chunkMarkdownDocument(md, BASE_META);

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks.map((c) => c.section)).toEqual([
      "Document Start",
      "Module 1: Kinematics",
      "1.1 Acceleration",
      "Edge Cases",
    ]);
    for (let i = 0; i < chunks.length; i++) {
      expect(chunks[i]!.chunkIndex).toBe(i);
      expect(chunks[i]!.pageStart).toBeNull();
      expect(chunks[i]!.pageEnd).toBeNull();
    }
  });

  it("detects <!-- Page N -->, --- Page N ---, ## Page N, and ## Slide N markers", () => {
    const md = [
      "<!-- Page 1 -->",
      "# Unit 1: Foundations",
      "First page body.",
      "",
      "--- Page 2 ---",
      "Second page continues Unit 1.",
      "",
      "## Page 3",
      "## 1.2 Details",
      "Third page introduces details.",
      "",
      "## Slide 4",
      "Slide four summary points.",
    ].join("\n");

    const chunks = chunkMarkdownDocument(md, BASE_META);

    expect(chunks).toHaveLength(4);
    expect(chunks[0]).toMatchObject({
      pageStart: 1,
      pageEnd: 1,
      section: "Unit 1: Foundations",
    });
    expect(chunks[1]).toMatchObject({
      pageStart: 2,
      pageEnd: 2,
      section: "Unit 1: Foundations",
    });
    expect(chunks[2]).toMatchObject({
      pageStart: 3,
      pageEnd: 3,
      section: "1.2 Details",
    });
    expect(chunks[3]).toMatchObject({
      pageStart: 4,
      pageEnd: 4,
      section: "1.2 Details",
    });
  });

  it("does not treat # comments inside fenced code blocks as section headings", () => {
    const md = [
      "# Code Example",
      "```python",
      "# Not a markdown heading",
      "print('hello')",
      "```",
      "After code block.",
    ].join("\n");

    const chunks = chunkMarkdownDocument(md, BASE_META);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.section).toBe("Code Example");
    expect(chunks[0]!.content).toContain("# Not a markdown heading");
  });

  it("splits long markdown sections into bounded chunks with overlap", () => {
    const body = Array.from(
      { length: 60 },
      (_, i) => `Paragraph ${i + 1}: Detailed proof step and technical explanation.`
    ).join("\n\n");
    const md = `# Chapter 5: Proofs\n\n${body}`;

    const chunks = chunkMarkdownDocument(md, BASE_META, {
      maxChars: 900,
      overlapChars: 120,
    });

    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.section).toBe("Chapter 5: Proofs");
      expect(chunk.content.length).toBeLessThanOrEqual(900);
      expect(chunk.pageStart).toBeNull();
      expect(chunk.pageEnd).toBeNull();
    }
    const tail0 = chunks[0]!.content.slice(-60);
    expect(chunks[1]!.content).toContain(tail0);
  });

  it("chunks a simulated 355-page document in under 500ms preserving pages and sections", () => {
    const pages: PageTextInput[] = Array.from({ length: 355 }, (_, idx) => {
      const pageNumber = idx + 1;
      const chapter = Math.floor(idx / 30) + 1;
      const isChapterStart = idx % 30 === 0;
      const heading = isChapterStart ? `Chapter ${chapter}: Topic ${chapter}\n` : "";
      const body = `Page ${pageNumber} content covering domain-agnostic concepts. `.repeat(18);
      return { pageNumber, text: `${heading}${body}` };
    });

    const start = performance.now();
    const chunks = chunkPages(pages, BASE_META);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(500);
    expect(chunks.length).toBeGreaterThanOrEqual(200);
    expect(chunks.some((c) => c.pageStart !== null && c.pageEnd !== null && c.pageEnd > c.pageStart)).toBe(true);
    expect(chunks[0]!.pageStart).toBe(1);
    expect(chunks[0]!.section).toBe("Chapter 1: Topic 1");
    expect(chunks[chunks.length - 1]!.pageEnd).toBe(355);
    expect(chunks[chunks.length - 1]!.section).toBe("Chapter 12: Topic 12");
    chunks.forEach((chunk, idx) => {
      expect(chunk.chunkIndex).toBe(idx);
      expect(chunk.content.length).toBeLessThanOrEqual(DEFAULT_MAX_CHUNK_CHARS);
    });
  });
});
