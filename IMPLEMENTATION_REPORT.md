# StudyGroup+ Implementation Report (Phase 1 & Phase 2)

## Changed
- `package.json`, `package-lock.json`: added `jszip` (Phase 1) and `@excalidraw/excalidraw` (Phase 2).
- `lib/doc-to-md.ts`, `lib/ooxml-xml.ts`, `lib/upload-asset.ts`: pure-TS `.pdf`/`.pptx`/`.docx` → `.md` converter, XML parser, and shared asset upload helper.
- `lib/whiteboard.ts`: Excalidraw theme mapping, `.excalidraw` JSON serialization/validation, and per-lounge `localStorage` autosave helpers.
- `lib/google-drive.ts`, `.env.example`, `next.config.ts`: Google Drive config/MIME validation, GIS/Picker client, multipart export upload, Drive/Excalidraw CSP origins, and env placeholders.
- `components/whiteboard/ExcalidrawBoard.tsx`, `components/whiteboard/WhiteboardModal.tsx`: dynamic `ssr: false` Excalidraw canvas synced to `useTheme().resolvedTheme`, `.excalidraw`/`.png`/`.svg` export, `.excalidraw` import, and optional Drive PNG export.
- `components/files/*`, `components/lounges/UploadAssetModal.tsx`, `app/lounges/[groupId]/files/page.tsx`: `.md` converter modal, drag-and-drop, Drive import/export, and setup-required fallback.
- `app/lounges/[groupId]/room/page.tsx`, `app/lounges/[groupId]/folios/[assetId]/page.tsx`: room whiteboard toggle (preserving LiveKit state) and light-mode contrast fixes (`hover:opacity-90`, CSS vars for transcript/PiP/blur/focus).
- `tests/doc-to-md.test.ts`, `tests/upload-asset.test.ts`, `tests/whiteboard.test.ts`, `tests/google-drive.test.ts` (gitignored `/tests/`): 39 unit tests across Phases 1–2.

## Decisions
- Loaded `@excalidraw/excalidraw` solely inside `ExcalidrawBoard` imported via `next/dynamic(..., { ssr: false })` so SSR/build succeeds cleanly.
- Cached Google OAuth tokens in memory per scope (`drive.readonly` for import, `drive.file` for export) rather than `localStorage`, clearing tokens on `401`/`403`.
- Replaced `hover:bg-white` on `--invert-bg` buttons and dark `rgba(10,10,10,0.92)`/`#0a0a0a` surfaces with CSS variables so light mode stays high-contrast.

## Tests
- `npm test`: 29 test files, 202/202 tests passed (PDF loader, Drive OAuth/Picker/fetch, and asset upload fetch mocked/synthetic).
- `npm run typecheck`: `tsc --noEmit` exited 0.
- `npm run lint`: `next lint` exited 0 with no ESLint warnings or errors.
- `npm run build`: `next build` exited 0 across all static/dynamic routes.

## Unresolved
- Live browser OAuth/Picker popup and interactive Excalidraw canvas clicks were not run against live Google credentials in this offline test environment.
