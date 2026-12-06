# Phase 1 Implementation Report — Document-to-Markdown Converter

## Changed
- `package.json`, `package-lock.json`: added `jszip` for client-side `.pptx` and `.docx` ZIP extraction.
- `lib/ooxml-xml.ts`: lightweight pure-TS XML parser and entity decoder shared by PPTX and DOCX converters.
- `lib/doc-to-md.ts`: validation (≤5MB, non-empty, `.ppt`/`.doc` rejection), `.pdf` (`pdfjs-dist` with `/pdf.worker.min.mjs`), `.pptx` (slides, tables, notes), `.docx` (headings, formatting, links, lists, tables), and HTML/script sanitization.
- `lib/upload-asset.ts`: extracted shared presigned-PUT + `/api/assets/direct-upload` fallback helper.
- `components/files/MarkdownPreviewPane.tsx`: editable raw Markdown tab, `react-markdown` + `remark-gfm` preview, Copy, and Download `.md` actions.
- `components/files/ConvertToMarkdownModal.tsx`: drag-and-drop/file-picker modal, existing asset loading from `/api/assets/[id]/raw`, and Save to Lounge upload flow.
- `components/files/FilesTable.tsx`: added Convert to Markdown row action for `pdf` and `pptx` assets.
- `components/lounges/UploadAssetModal.tsx`: reused `uploadLoungeAsset`, added real drag-and-drop handlers, and added converter modal shortcut.
- `app/lounges/[groupId]/files/page.tsx`: added Convert to Markdown header button, page drag-and-drop trigger, and modal wiring.
- `tests/doc-to-md.test.ts`, `tests/upload-asset.test.ts` (gitignored `/tests/`): 24 unit tests covering validation, sanitization, XML/PDF/PPTX/DOCX conversion, and upload fallback.

## Decisions
- Used `jszip` + `lib/ooxml-xml.ts` instead of `mammoth` so `.pptx` and `.docx` convert directly to GFM Markdown without an HTML intermediate or Node/browser bundler differences.
- Kept `/tests/` untracked per existing `.gitignore` rules while running all tests via `npm test`.
- Re-sanitized edited Markdown in `ConvertToMarkdownModal` before Save to Lounge so saved `.md` assets satisfy `direct-upload` HTML/script checks.

## Tests
- `npm test`: 27 test files passed, 187/187 tests passed (PDF extraction uses injected test loader; PPTX/DOCX use synthetic `JSZip` archives).
- `npm run typecheck`: `tsc --noEmit` exited 0.
- `npm run lint`: `next lint` exited 0 with no ESLint warnings or errors.

## Unresolved
- Live browser UI drag-and-drop, clipboard copy, and authenticated R2/Neon upload against a running dev server were not executed in this environment; `npm run build` was not run (reserved for Phase 2 or manual check).
