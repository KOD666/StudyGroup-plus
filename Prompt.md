# StudyGroup+ Feature Prompts

Execute these two phases sequentially. Finish and verify **Phase 1** before starting **Phase 2** (Phase 2 reuses Phase 1's converter and `ThemeProvider` integration).

---

## Phase 1 — In-Website Document-to-Markdown Converter (`.pdf`, `.pptx`, `.docx` → `.md`)

```markdown
Add an in-website document-to-Markdown converter to StudyGroup+ for `.pdf`, `.pptx`, and `.docx` files, allowing users to convert local files (or existing lounge `.pdf`/`.pptx` assets) into `.md`, preview/copy/download the result, and save it to a lounge as an `.md` asset.

Scope
- In:
  - A pure TypeScript conversion module (e.g., `lib/doc-to-md.ts`) and unit tests in `tests/`.
  - A "Convert to Markdown" modal/panel wired into `app/lounges/[groupId]/files/page.tsx` (and a row action in `components/files/FilesTable.tsx` for existing `pdf`/`pptx` assets, plus an optional shortcut from `components/lounges/UploadAssetModal.tsx`).
- Out (do NOT modify):
  - Database schema (`models/Asset.ts`) and Drizzle migrations.
  - Existing asset, auth, or permission API routes (`app/api/assets/**`, `lib/auth.ts`, `lib/permissions.ts`).
  - Existing viewers and room logic (`components/room/viewer/PdfViewer.tsx`, `MarkdownViewer.tsx`, `CustomDocViewer.tsx`, `app/lounges/[groupId]/folios/[assetId]/page.tsx`, LiveKit room, `ask-ai`, `quizzes`).
  - Legacy binary `.ppt`/`.doc` formats and OCR for scanned/image-only PDFs.

Relevant context
- `package.json`: Next.js 15, React 19, `pdfjs-dist` (`^6.3.289`), `react-markdown` (`^10.1.0`), `remark-gfm` (`^4.0.1`), Vitest (`npm test`), `npm run typecheck`, `npm run lint`.
- `components/room/viewer/PdfViewer.tsx`: configures `pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"`. Reuse this worker for client-side PDF text extraction.
- `components/room/viewer/MarkdownViewer.tsx`: renders Markdown using `react-markdown` + `remark-gfm` and CSS variables (`--bg-elevated`, `--bg-inset`, `--border-hairline`, `--text-primary`, `--text-secondary`).
- `components/lounges/UploadAssetModal.tsx`: uploads `.pdf`/`.md`/`.pptx` (max 5MB) using `/api/assets/upload-url` + PUT + `/api/assets`, with fallback to `/api/assets/direct-upload`.
- `app/api/assets/direct-upload/route.ts`: rejects `.md` payloads whose first 512 bytes contain `<script`, `<html`, `<!doctype html`, `<svg`, or `javascript:`. Strip/escape unsafe HTML tags from generated Markdown so saved `.md` assets pass validation.
- `app/api/assets/[assetId]/raw/route.ts`: streams existing lounge asset bytes for authorized members.

Behavior
- Supported input formats: `.pdf`, `.pptx`, `.docx` up to 5MB (matching existing asset upload limit).
- Rejection paths (clear inline error, no crash, no upload):
  - Unsupported extensions, including legacy binary `.ppt`/`.doc` (state explicitly that `.pptx`/`.docx` are required).
  - Empty (`0` bytes) or oversized (`> 5MB`) files.
  - Corrupt/invalid archives, password-protected/encrypted PDFs, or scanned/image-only PDFs yielding no extractable text.
- Conversion output (GFM Markdown):
  - `.pdf`: extract text page-by-page using `pdfjs-dist`, grouping items into readable lines/paragraphs under `## Page N` headings (omit empty pages; fail clearly if total extracted text is empty).
  - `.pptx`: parse slide XML in slide order (`ppt/slides/slide*.xml`, plus speaker notes `ppt/notesSlides/notesSlide*.xml` if present), outputting `## Slide N` (using slide title when available), bullet lists, and GFM tables.
  - `.docx`: parse document XML into headings, paragraphs, emphasis/code, links, lists, and GFM tables.
  - Strip/escape unsafe HTML/script sequences (`<script`, `<html`, `<svg`, `javascript:`) in generated Markdown.
- UI workflow in Lounge Files (`app/lounges/[groupId]/files/page.tsx`):
  - Button to open the converter modal; accepts local `.pdf`/`.pptx`/`.docx` via drag-and-drop or file picker, and supports converting an existing lounge `.pdf`/`.pptx` row from `components/files/FilesTable.tsx` (fetched from `/api/assets/${file.id}/raw`).
  - Shows loading/progress state, editable raw Markdown tab/textarea, rendered preview (`react-markdown` + `remark-gfm`), and actions: **Copy**, **Download `.md`**, and **Save to Lounge** (uploads generated `.md` File using the same upload flow as `UploadAssetModal` and calls `reload()`).
  - Match Editorial Academic Workspace tokens (`var(--bg-elevated)`, `var(--border-hairline)`, `Button`, `lucide-react`, `useReducedMotion()`).

Method
1. Orient: read `app/lounges/[groupId]/files/page.tsx`, `components/files/FilesTable.tsx`, `components/lounges/UploadAssetModal.tsx`, `components/room/viewer/MarkdownViewer.tsx`, and `tests/` conventions before editing.
2. Plan: state files to create/touch and any required npm packages (e.g., `jszip`, `mammoth`) in ≤5 lines. STOP and ask for explicit approval with package names and purpose before installing new dependencies.
3. Implement incrementally: build and unit-test `lib/doc-to-md.ts` first (synthetic minimal `.pptx`/`.docx` ZIP buffers and mocked/fixture PDF extraction), then build the modal UI and wire it into Lounge Files.
4. Verify: run `npm test`, `npm run typecheck`, and `npm run lint`. Add tests covering every acceptance criterion.

Change control
- Minimal diff: no refactors, renames, or formatting changes to unrelated files.
- No schema, auth, or API route changes.
- STOP and ask before installing any new npm dependency (`package.json` / `package-lock.json`).
- Don't fabricate results; report only commands and tests actually run after the final edit.

Acceptance
- Valid `.pdf`, `.pptx`, and `.docx` inputs convert to structured GFM Markdown and render in preview.
- Download saves a `.md` file; Copy copies raw Markdown; Save to Lounge creates an `.md` asset in the lounge and refreshes the file list.
- Legacy `.ppt`/`.doc`, `>5MB`, empty, corrupt, or image-only PDF inputs show an actionable inline error with no upload.
- Existing tests, typecheck, and lint pass with out-of-scope files untouched.

When done, write `IMPLEMENTATION_REPORT.md` (≤40 lines, no padding): **Changed** (file: what, why) · **Decisions** (key choices, why) · **Tests** (what ran, result) · **Unresolved** (issues, risks, follow-ups, or "none"). Report only what actually happened.
```

---

## Phase 2 — Excalidraw Whiteboard, Google Drive Import/Export & Light Mode Polish

```markdown
Add three integrated enhancements to StudyGroup+: (1) a theme-aware Excalidraw whiteboard in lounges/rooms, (2) Google Drive file import (feeding into Lounge Files and Phase 1's `.md` converter) and optional export-to-Drive, and (3) a light-mode contrast/token audit building on the existing `ThemeProvider` and `ThemeToggle`.

Scope
- In:
  - Excalidraw wrapper component (e.g., `components/whiteboard/ExcalidrawBoard.tsx`) lazy-loaded with `next/dynamic(..., { ssr: false })`, wired into `app/lounges/[groupId]/room/page.tsx` and/or `app/lounges/[groupId]/files/page.tsx`.
  - Google Drive client/picker integration (e.g., `lib/google-drive.ts` + UI trigger in `components/lounges/UploadAssetModal.tsx` and/or `app/lounges/[groupId]/files/page.tsx` and Phase 1's converter modal) plus `.env.example` documentation for public Google OAuth/Picker keys.
  - Light-mode audit/fixes across lounge, room, folio, and modal surfaces that hardcode dark backgrounds/text instead of CSS variables (`--bg-*`, `--text-*`, `--border-*`).
  - Unit tests in `tests/` for Drive export/import helpers, file validation, and Excalidraw scene serialization/theme mapping.
- Out (do NOT modify):
  - Do NOT replace `lib/r2.ts` object storage or `lib/permissions.ts` (`canAccessAsset`) with Google Drive; Drive is import/export only.
  - Do NOT rebuild `components/theme/ThemeProvider.tsx` or `components/theme/ThemeToggle.tsx` from scratch (both already exist and are mounted in `AppHeader.tsx`, `LandingHeader.tsx`, and `room/page.tsx`).
  - Do NOT alter LiveKit WebRTC room media logic, `ask-ai`, `quizzes`, Clerk auth middleware, or database schema (`models/Asset.ts`) unless explicitly approved.

Relevant context
- Existing theme system:
  - `components/theme/ThemeProvider.tsx`: exports `ThemeProvider` and `useTheme()` (`{ theme, resolvedTheme, setTheme, toggleTheme }`, persisted under `localStorage` key `studygroup_theme`).
  - `components/theme/ThemeToggle.tsx`: already rendered in `components/layout/AppHeader.tsx`, `components/landing/LandingHeader.tsx`, and `app/lounges/[groupId]/room/page.tsx`.
  - `app/globals.css`: defines `:root` (dark), `html:not(.dark), [data-theme="light"], .light` (editorial paper light tokens), and `html.dark, [data-theme="dark"], .dark`.
  - `app/layout.tsx`: injects `themeInitScript` before hydration.
- Existing files, storage, and CSP:
  - `next.config.ts`: `cspHeader` restricts `script-src`, `worker-src`, `style-src`, `font-src`, `connect-src`, and `frame-src`. Update CSP minimally ONLY if Excalidraw or Google Picker/GIS origins require it, and document every added origin.
  - `.env.example`: documents all required env vars; currently has no Google Drive variables.
  - `lib/doc-to-md.ts` (from Phase 1): converts `.pdf`, `.pptx`, `.docx` `ArrayBuffer`/`File` to Markdown.
  - `components/lounges/UploadAssetModal.tsx` and `app/api/assets/direct-upload/route.ts`: enforce 5MB limit and supported asset types (`pdf`, `md`, `pptx`).

Behavior
1. Excalidraw Whiteboard:
   - Lazy-loads `@excalidraw/excalidraw` strictly client-side (`ssr: false`) with a clean loading fallback.
   - Syncs `theme={resolvedTheme}` from `useTheme()` so toggling light/dark mode updates the canvas immediately.
   - Supports per-lounge local draft autosave (`localStorage` keyed by `groupId`), import/export of `.excalidraw` JSON, and one-click export to `.png` / `.svg` (and optional "Save PNG preview to Drive" if Drive is configured).
   - Opening/closing the whiteboard in `room/page.tsx` must not disconnect or interrupt the active LiveKit audio/video session or floating camera view.
2. Google Drive Import & Export:
   - Uses minimal scope (`https://www.googleapis.com/auth/drive.file` or `drive.readonly` for Picker import) configured via `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_API_KEY` (and `NEXT_PUBLIC_GOOGLE_APP_ID` if needed).
   - If Google env vars are absent, render a disabled/setup-required state with clear message (never crash or break local uploads).
   - **Import**: Google Picker lets users choose `.pdf`, `.pptx`, `.docx`, or Google Docs / Google Slides (exported via Drive API to `.docx`/`.pptx`/`.pdf`). Reject files `> 5MB` or unsupported formats before upload. Users can either upload imported `.pdf`/`.pptx` directly to the lounge OR send imported `.pdf`/`.pptx`/`.docx` straight into Phase 1's `.md` converter.
   - **Export**: Allow saving a converted `.md` document (from Phase 1) or exported `.png`/`.excalidraw` whiteboard file to the user's Google Drive when signed in with `drive.file`.
   - Handle popup cancel, OAuth token expiry, network failure, and oversized Drive files gracefully with inline errors.
3. Light Mode Audit & Polish:
   - Inspect `app/lounges/[groupId]/files/page.tsx`, `app/lounges/[groupId]/folios/[assetId]/page.tsx`, `app/lounges/[groupId]/room/page.tsx`, `components/files/FilesTable.tsx`, `components/lounges/UploadAssetModal.tsx`, and any new Phase 1/2 components for hardcoded dark hex colors or unreadable text in light mode; replace with existing `globals.css` CSS variables (`var(--bg-*)`, `var(--text-*)`, `var(--border-*)`).
   - Verify `ThemeToggle` remains accessible in headers/room and preserves preference across reloads.

Method
1. Orient: read `components/theme/ThemeProvider.tsx`, `components/theme/ThemeToggle.tsx`, `app/globals.css`, `next.config.ts`, `app/lounges/[groupId]/room/page.tsx` (stage + header), `app/lounges/[groupId]/files/page.tsx`, and Phase 1's `lib/doc-to-md.ts`.
2. Plan: list files to create/touch, any CSP header additions, and npm packages (e.g., `@excalidraw/excalidraw`) in ≤5 lines. STOP and ask for explicit approval before installing `@excalidraw/excalidraw`, changing `next.config.ts` CSP, or adding env vars/DB changes.
3. Implement incrementally:
   - Step A: Light-mode token audit & fixes.
   - Step B: Excalidraw lazy-loaded component + theme sync + autosave/export.
   - Step C: Google Drive helper (`lib/google-drive.ts`) + Picker import + export-to-Drive + `.env.example` updates.
4. Verify: run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` (ensuring Excalidraw SSR/dynamic bundling succeeds). Add unit tests for pure helpers.

Change control
- Minimal diff: do not refactor unrelated room, quiz, or API code.
- Never commit real Google OAuth credentials or secrets; update `.env.example` with placeholders only.
- STOP and ask before installing `@excalidraw/excalidraw`, modifying `next.config.ts` CSP, or altering `models/Asset.ts`.
- Do not claim browser/OAuth E2E flows passed unless actually executed; report mocked vs. live checks explicitly.

Acceptance
- Light/dark toggle switches UI surfaces and Excalidraw canvas theme cleanly with readable contrast and persisted `studygroup_theme` preference.
- Excalidraw loads dynamically without SSR errors, autosaves per lounge, exports `.excalidraw`/`.png`/`.svg`, and does not disrupt LiveKit room state.
- With Google Drive env vars missing, Drive UI degrades gracefully without breaking uploads; with valid config/mocked Drive API, Picker imports `.pdf`/`.pptx`/`.docx`/Docs/Slides (≤5MB) into Lounge Files or the `.md` converter, and exports `.md`/board files to Drive.
- Existing tests, typecheck, lint, and build pass with out-of-scope modules intact.

When done, write `IMPLEMENTATION_REPORT.md` (≤40 lines, no padding): **Changed** (file: what, why) · **Decisions** (key choices, why) · **Tests** (what ran, result) · **Unresolved** (issues, risks, follow-ups, or "none"). Report only what actually happened.
```
