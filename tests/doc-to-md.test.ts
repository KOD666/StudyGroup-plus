import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import {
  MAX_DOC_SIZE_BYTES,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  DocConversionError,
  getDocumentExtension,
  validateDocumentInput,
  sanitizeMarkdownOutput,
  extractPdfToMarkdown,
  extractPptxToMarkdown,
  extractDocxToMarkdown,
  convertDocumentToMarkdown,
  type PdfDocumentLoader,
} from "@/lib/doc-to-md";
import {
  decodeXmlEntities,
  parseXml,
  findChild,
  findChildren,
  collectText,
  stripXmlNamespace,
} from "@/lib/ooxml-xml";

describe("Document-to-Markdown validation and sanitization", () => {
  it("extracts lowercase extension from filenames", () => {
    expect(getDocumentExtension("Lecture_01.PDF")).toBe(".pdf");
    expect(getDocumentExtension("slides.deck.pptx")).toBe(".pptx");
    expect(getDocumentExtension("notes.docx")).toBe(".docx");
    expect(getDocumentExtension("no-extension")).toBe("");
  });

  it("rejects empty files with a clear error", () => {
    expect(() =>
      validateDocumentInput({ name: "notes.pdf", size: 0 })
    ).toThrowError(DocConversionError);
    expect(() =>
      validateDocumentInput({ name: "notes.pdf", size: 0 })
    ).toThrow(/empty/i);
  });

  it("rejects files larger than 5MB", () => {
    expect(() =>
      validateDocumentInput({
        name: "huge.pdf",
        size: MAX_DOC_SIZE_BYTES + 1,
      })
    ).toThrow(/5MB/i);
  });

  it("explicitly states .pptx/.docx are required when legacy .ppt or .doc are passed", () => {
    expect(() =>
      validateDocumentInput({ name: "legacy.ppt", size: 1024 })
    ).toThrow(/\.pptx/);
    expect(() =>
      validateDocumentInput({ name: "legacy.doc", size: 1024 })
    ).toThrow(/\.docx/);
  });

  it("rejects unsupported extensions", () => {
    expect(() =>
      validateDocumentInput({ name: "image.png", size: 1024 })
    ).toThrow(/unsupported/i);
  });

  it("accepts valid .pdf, .pptx, and .docx files within 5MB", () => {
    expect(validateDocumentInput({ name: "a.pdf", size: 100 })).toBe("pdf");
    expect(validateDocumentInput({ name: "b.pptx", size: 100 })).toBe("pptx");
    expect(
      validateDocumentInput({ name: "c.docx", size: MAX_DOC_SIZE_BYTES })
    ).toBe("docx");
  });

  it("strips or neutralizes unsafe HTML/script sequences in generated Markdown", () => {
    const raw = [
      "<!DOCTYPE html>",
      "<html><body>",
      "<script>alert(1)</script>",
      "<svg onload=alert(1)>",
      "[click](javascript:alert(1))",
      "Safe **content** here.",
    ].join("\n");

    const sanitized = sanitizeMarkdownOutput(raw);
    const lower = sanitized.toLowerCase();

    expect(lower).not.toContain("<script");
    expect(lower).not.toContain("<html");
    expect(lower).not.toContain("<!doctype html");
    expect(lower).not.toContain("<svg");
    expect(lower).not.toContain("javascript:");
    expect(sanitized).toContain("Safe **content** here.");
  });

  it("strips unsafe javascript:, data:, and vbscript: Markdown links while preserving safe links", () => {
    const raw = [
      "[js](javascript:alert(1))",
      "[data](data:text/html,<script>alert(1)</script>)",
      "[vbs](  VbScript:msgbox(1))",
      "[safe](https://example.edu/notes_(v2))",
      "[anchor](#section-1)",
      "Data: 2026 metrics",
    ].join("\n");

    const sanitized = sanitizeMarkdownOutput(raw);
    expect(sanitized).toContain("js\n");
    expect(sanitized).toContain("data\n");
    expect(sanitized).toContain("vbs\n");
    expect(sanitized).not.toContain("javascript:");
    expect(sanitized).not.toContain("data:text/html");
    expect(sanitized.toLowerCase()).not.toContain("vbscript:");
    expect(sanitized).not.toContain("alert(1)");
    expect(sanitized).toContain("[safe](https://example.edu/notes_(v2))");
    expect(sanitized).toContain("[anchor](#section-1)");
    expect(sanitized).toContain("Data: 2026 metrics");
  });
});

describe("OOXML lightweight XML parser", () => {
  it("decodes standard and numeric XML entities", () => {
    expect(decodeXmlEntities("A &amp; B &lt;tag&gt; &quot;hi&quot; &apos;x&apos;")).toBe(
      'A & B <tag> "hi" \'x\''
    );
    expect(decodeXmlEntities("&#65;&#x42;")).toBe("AB");
  });

  it("parses nested elements, attributes, self-closing tags, and text", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <!-- comment -->
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p w:rsidR="001">
            <w:r><w:t xml:space="preserve">Hello &amp; </w:t></w:r>
            <w:r><w:t>World</w:t><w:br/></w:r>
          </w:p>
        </w:body>
      </w:document>`;

    const root = parseXml(xml);
    expect(root).not.toBeNull();
    expect(stripXmlNamespace(root!.name)).toBe("document");
    const body = findChild(root!, "body");
    expect(body).toBeDefined();
    const paragraphs = findChildren(body!, "p");
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]!.attrs["w:rsidR"]).toBe("001");
    expect(collectText(paragraphs[0]!)).toBe("Hello & World");
  });
});

function makePdfMagicBuffer(body = "1.4\n%%EOF"): ArrayBuffer {
  return new TextEncoder().encode(`%PDF-${body}`).buffer;
}

describe("PDF-to-Markdown extraction", () => {
  it("groups items into lines and paragraphs under ## Page N and omits empty pages", async () => {
    const loader: PdfDocumentLoader = async () => ({
      numPages: 3,
      async getPage(pageNumber: number) {
        if (pageNumber === 1) {
          return {
            async getTextContent() {
              return {
                items: [
                  { str: "First", transform: [1, 0, 0, 12, 50, 700], height: 12 },
                  { str: "line", transform: [1, 0, 0, 12, 85, 700], height: 12 },
                  { str: "Second line", transform: [1, 0, 0, 12, 50, 686], height: 12 },
                  { str: "New paragraph", transform: [1, 0, 0, 12, 50, 650], height: 12 },
                ],
              };
            },
          };
        }
        if (pageNumber === 2) {
          return {
            async getTextContent() {
              return { items: [{ str: "   ", transform: [1, 0, 0, 12, 50, 700], height: 12 }] };
            },
          };
        }
        return {
          async getTextContent() {
            return {
              items: [{ str: "Page three text", transform: [1, 0, 0, 12, 50, 700], height: 12 }],
            };
          },
        };
      },
    });

    const md = await extractPdfToMarkdown(makePdfMagicBuffer(), loader);
    expect(md).toContain("## Page 1");
    expect(md).toContain("First line\nSecond line\n\nNew paragraph");
    expect(md).not.toContain("## Page 2");
    expect(md).toContain("## Page 3\n\nPage three text");
  });

  it("rejects non-PDF bytes as corrupt", async () => {
    const badBuffer = new TextEncoder().encode("not a pdf").buffer;
    await expect(extractPdfToMarkdown(badBuffer)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
    });
  });

  it("rejects password-protected PDFs clearly", async () => {
    const loader: PdfDocumentLoader = async () => {
      const err = new Error("No password given");
      err.name = "PasswordException";
      throw err;
    };
    await expect(
      extractPdfToMarkdown(makePdfMagicBuffer(), loader)
    ).rejects.toMatchObject({
      code: "ENCRYPTED_PDF",
    });
  });

  it("rejects image-only PDFs yielding no extractable text", async () => {
    const loader: PdfDocumentLoader = async () => ({
      numPages: 1,
      async getPage() {
        return {
          async getTextContent() {
            return { items: [] };
          },
        };
      },
    });
    await expect(
      extractPdfToMarkdown(makePdfMagicBuffer(), loader)
    ).rejects.toMatchObject({
      code: "NO_TEXT_EXTRACTED",
    });
  });
});

describe("PPTX-to-Markdown extraction", () => {
  it("extracts slides in numeric order with titles, bullets, tables, and speaker notes", async () => {
    const zip = new JSZip();

    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="1" name="Title 1"/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Algorithms Overview</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Content 2"/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
            <p:txBody>
              <a:p><a:pPr lvl="0"><a:buChar char="•"/></a:pPr><a:r><a:t>Time complexity</a:t></a:r></a:p>
              <a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr><a:r><a:rPr b="1"/><a:t>Big-O</a:t></a:r><a:r><a:t> notation</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
        </p:spTree></p:cSld>
      </p:sld>`
    );

    zip.file(
      "ppt/slides/slide2.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="1" name="Title 2"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Complexity Table</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:graphicFrame>
            <a:graphic><a:graphicData>
              <a:tbl>
                <a:tr>
                  <a:tc><a:txBody><a:p><a:r><a:t>Algorithm</a:t></a:r></a:p></a:txBody></a:tc>
                  <a:tc><a:txBody><a:p><a:r><a:t>Average</a:t></a:r></a:p></a:txBody></a:tc>
                </a:tr>
                <a:tr>
                  <a:tc><a:txBody><a:p><a:r><a:t>Merge Sort</a:t></a:r></a:p></a:txBody></a:tc>
                  <a:tc><a:txBody><a:p><a:r><a:t>O(n log n)</a:t></a:r></a:p></a:txBody></a:tc>
                </a:tr>
              </a:tbl>
            </a:graphicData></a:graphic>
          </p:graphicFrame>
        </p:spTree></p:cSld>
      </p:sld>`
    );

    zip.file(
      "ppt/slides/slide10.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="1" name="Body"/><p:nvPr/></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Final summary slide</a:t></a:r></a:p></p:txBody>
          </p:sp>
        </p:spTree></p:cSld>
      </p:sld>`
    );

    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`
    );

    zip.file(
      "ppt/notesSlides/notesSlide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="1" name="Slide Number"/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
            <p:txBody><a:p><a:r><a:t>Remember to explain asymptotic bounds.</a:t></a:r></a:p></p:txBody>
          </p:sp>
        </p:spTree></p:cSld>
      </p:notes>`
    );

    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const md = await extractPptxToMarkdown(buffer);

    expect(md).toContain("## Slide 1: Algorithms Overview");
    expect(md).toContain("- Time complexity");
    expect(md).toContain("  - **Big-O** notation");
    expect(md).toContain("Remember to explain asymptotic bounds.");
    expect(md).toContain("## Slide 2: Complexity Table");
    expect(md).toContain("| Algorithm | Average |\n| --- | --- |\n| Merge Sort | O(n log n) |");
    expect(md).toContain("## Slide 10\n\nFinal summary slide");

    // Verify numeric ordering (slide 2 before slide 10)
    expect(md.indexOf("## Slide 2")).toBeLessThan(md.indexOf("## Slide 10"));
  });

  it("rejects corrupt PPTX archives", async () => {
    const badBuffer = new TextEncoder().encode("not a zip archive").buffer;
    await expect(extractPptxToMarkdown(badBuffer)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
    });
  });

  it("rejects PPTX archives containing no slides", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(extractPptxToMarkdown(buffer)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
    });
  });
});

describe("DOCX-to-Markdown extraction", () => {
  it("extracts headings, emphasis, inline code, links, lists, and GFM tables", async () => {
    const zip = new JSZip();

    zip.file(
      "word/_rels/document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.edu/notes"/>
      </Relationships>`
    );

    zip.file(
      "word/numbering.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:abstractNum w:abstractNumId="1">
          <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
          <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
        </w:abstractNum>
        <w:abstractNum w:abstractNumId="2">
          <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl>
        </w:abstractNum>
        <w:num w:numId="10"><w:abstractNumId w:val="1"/></w:num>
        <w:num w:numId="20"><w:abstractNumId w:val="2"/></w:num>
      </w:numbering>`
    );

    zip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p>
            <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
            <w:r><w:t>Study Guide</w:t></w:r>
          </w:p>
          <w:p>
            <w:r><w:t xml:space="preserve">Read </w:t></w:r>
            <w:r><w:rPr><w:b/></w:rPr><w:t>carefully</w:t></w:r>
            <w:r><w:t xml:space="preserve"> and check </w:t></w:r>
            <w:r><w:rPr><w:i/></w:rPr><w:t>proofs</w:t></w:r>
            <w:r><w:t xml:space="preserve"> using </w:t></w:r>
            <w:r><w:rPr><w:rFonts w:ascii="Consolas"/></w:rPr><w:t>mergeSort()</w:t></w:r>
            <w:r><w:t xml:space="preserve"> at </w:t></w:r>
            <w:hyperlink r:id="rId5"><w:r><w:t>Course Portal</w:t></w:r></w:hyperlink>
            <w:r><w:t>.</w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr>
            <w:r><w:t>Bullet item</w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="10"/></w:numPr></w:pPr>
            <w:r><w:t>Nested bullet</w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="20"/></w:numPr></w:pPr>
            <w:r><w:t>First ordered step</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Topic</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Status</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Graphs</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Reviewed</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`
    );

    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const md = await extractDocxToMarkdown(buffer);

    expect(md).toContain("# Study Guide");
    expect(md).toContain(
      "Read **carefully** and check *proofs* using `mergeSort()` at [Course Portal](https://example.edu/notes)."
    );
    expect(md).toContain("- Bullet item\n  - Nested bullet\n1. First ordered step");
    expect(md).toContain("| Topic | Status |\n| --- | --- |\n| Graphs | Reviewed |");
  });

  it("rejects DOCX archives missing word/document.xml", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    await expect(extractDocxToMarkdown(buffer)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
    });
  });

  it("rejects corrupt non-ZIP DOCX payloads", async () => {
    const badBuffer = new TextEncoder().encode("corrupt docx").buffer;
    await expect(extractDocxToMarkdown(badBuffer)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
    });
  });

  it("strips javascript:, data:, and vbscript: hyperlinks during DOCX and PPTX extraction", async () => {
    const docxZip = new JSZip();
    docxZip.file(
      "word/_rels/document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="data:text/html,xss"/>
        <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="vbscript:msgbox(1)"/>
        <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.edu/safe"/>
      </Relationships>`
    );
    docxZip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p>
            <w:hyperlink r:id="rId1"><w:r><w:t>BadJS</w:t></w:r></w:hyperlink>
            <w:r><w:t xml:space="preserve"> </w:t></w:r>
            <w:hyperlink r:id="rId2"><w:r><w:t>BadData</w:t></w:r></w:hyperlink>
            <w:r><w:t xml:space="preserve"> </w:t></w:r>
            <w:hyperlink r:id="rId3"><w:r><w:t>BadVBS</w:t></w:r></w:hyperlink>
            <w:r><w:t xml:space="preserve"> </w:t></w:r>
            <w:hyperlink r:id="rId4"><w:r><w:t>GoodLink</w:t></w:r></w:hyperlink>
          </w:p>
        </w:body>
      </w:document>`
    );
    const docxMd = await extractDocxToMarkdown(
      await docxZip.generateAsync({ type: "arraybuffer" })
    );
    expect(docxMd).toBe("BadJS BadData BadVBS [GoodLink](https://example.edu/safe)");

    const pptxZip = new JSZip();
    pptxZip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.edu/slides"/>
      </Relationships>`
    );
    pptxZip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="1" name="Body"/><p:nvPr/></p:nvSpPr>
            <p:txBody><a:p>
              <a:r><a:rPr><a:hlinkClick r:id="rId1"/></a:rPr><a:t>Unsafe</a:t></a:r>
              <a:r><a:t> and </a:t></a:r>
              <a:r><a:rPr><a:hlinkClick r:id="rId2"/></a:rPr><a:t>Safe</a:t></a:r>
            </a:p></p:txBody>
          </p:sp>
        </p:spTree></p:cSld>
      </p:sld>`
    );
    const pptxMd = await extractPptxToMarkdown(
      await pptxZip.generateAsync({ type: "arraybuffer" })
    );
    expect(pptxMd).toContain("Unsafe and [Safe](https://example.edu/slides)");
    expect(pptxMd).not.toContain("javascript:");
  });

  it("rejects ZIP archives exceeding entry count or cumulative uncompressed size limits", async () => {
    const manyEntriesZip = new JSZip();
    for (let i = 0; i <= MAX_ZIP_ENTRIES; i++) {
      manyEntriesZip.file(`extra/f${i}.txt`, "x");
    }
    const manyEntriesBuf = await manyEntriesZip.generateAsync({
      type: "arraybuffer",
    });
    await expect(extractDocxToMarkdown(manyEntriesBuf)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
      message: "Archive exceeds safe uncompressed size limits.",
    });

    const bombZip = new JSZip();
    // Highly compressible zero bytes exceeding MAX_ZIP_UNCOMPRESSED_BYTES (25MB)
    const largeChunk = new Uint8Array(MAX_ZIP_UNCOMPRESSED_BYTES + 1024);
    bombZip.file("word/document.xml", largeChunk);
    const bombBuf = await bombZip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });
    await expect(extractDocxToMarkdown(bombBuf)).rejects.toMatchObject({
      code: "CORRUPT_FILE",
      message: "Archive exceeds safe uncompressed size limits.",
    });
  });
});

describe("Unified convertDocumentToMarkdown entrypoint", () => {
  it("converts a DOCX input, derives .md filename/title, and sanitizes unsafe content", async () => {
    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt;Clean summary</w:t></w:r></w:p>
        </w:body>
      </w:document>`
    );

    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const result = await convertDocumentToMarkdown({
      name: "Midterm Review.docx",
      size: buffer.byteLength,
      arrayBuffer: async () => buffer,
    });

    expect(result.format).toBe("docx");
    expect(result.suggestedFilename).toBe("Midterm Review.md");
    expect(result.suggestedTitle).toBe("Midterm Review");
    expect(result.markdown.toLowerCase()).not.toContain("<script");
    expect(result.markdown).toContain("Clean summary");
  });

  it("propagates validation errors for legacy .doc/.ppt before reading bytes", async () => {
    let readCalled = false;
    await expect(
      convertDocumentToMarkdown({
        name: "old-notes.doc",
        size: 512,
        arrayBuffer: async () => {
          readCalled = true;
          return new ArrayBuffer(0);
        },
      })
    ).rejects.toMatchObject({ code: "LEGACY_FORMAT" });
    expect(readCalled).toBe(false);
  });
});
