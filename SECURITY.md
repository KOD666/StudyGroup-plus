# StudyGroup+ security labels and protocols (web and mobile)

Reviewed 2026-12-22 at commit `b9bac1b` by reading selected code. This is not a penetration test, and it does not certify the app as secure.

## 1. Labels

### Data
| Label | Meaning | Examples | Handling |
|---|---|---|---|
| `DATA-PUBLIC` | Safe for anyone | Landing page, logos | No limits |
| `DATA-INTERNAL` | Signed-in users | Lounge names, schedules | Auth required |
| `DATA-CONFIDENTIAL` | One lounge, per permission | Files, chunks, chat, transcripts, answers, scores | Membership and asset-access check on every read and write. Never in logs or URLs |
| `DATA-RESTRICTED` | Secrets and sensitive personal data | API keys, sessions, signing secrets, voice recordings, emails | Server only (user's own session excepted). Never logged, committed or cached on device unencrypted |

### Findings
`SEC-CRITICAL` fix now · `SEC-HIGH` fix before next release · `SEC-MEDIUM` fix this cycle · `SEC-LOW` track

## 2. Findings status

| ID | Label | Finding | Fix / Status |
|---|---|---|---|
| F1 | `SEC-HIGH` | `POST /api/assets` checked `uploadToken` only if sent, and accepted `chat/` and `transcripts/` keys without rejecting duplicate keys | **Fixed on `hardening` (`cb94664`)**: `uploadToken` required, `assets/` prefix enforced, unique registered key enforced, tests added |
| F2 | `SEC-MEDIUM` | Upload size was checked from client claim; presigned R2 URL did not enforce size before indexing | **Fixed on `hardening` (`cb94664`)**: Post-upload object size and content verification implemented with cleanup on mismatch |
| F3 | `SEC-MEDIUM` | Rate limits lived in one server instance's memory | **Fixed on `hardening` (`61b6f1f`)**: Shared PostgreSQL `rate_limits` store via `lib/ratelimit.ts`. Note: `drizzle/0011_add_rate_limits.sql` still awaits `npm run db:migrate` on the live DB |
| F4 | `SEC-MEDIUM` | `npm audit` originally reported 31 vulnerabilities (11 high, 4 critical) | **Fixed on `rag-accuracy` (S8)**: `npm audit` now reports **0 vulnerabilities** across all severities via `vitest@5.1.2`, `@types/node@^24`, and targeted `overrides` — see **Section 10** |
| F5 | `SEC-MEDIUM` | CSP allowed `'unsafe-inline'` scripts | **Fixed on `hardening` (`61a8fa1`)**: Per-request nonce CSP in `middleware.ts`, `lib/csp.ts`, and `app/layout.tsx` |
| F6 | `SEC-MEDIUM` | Removing a member did not disconnect them from a live room; room token lasted up to 1 hour | **Fixed on `hardening` (`e270d9c`)**: Removed members disconnected from LiveKit and token TTL shortened |
| F7 | `SEC-LOW` | Storage signing fell back to `CLERK_SECRET_KEY` | **Fixed on `hardening`**: `lib/storage-security.ts` now requires dedicated `STORAGE_SIGNING_SECRET` outside `development`/`test` (documented in `.env.example`) |
| F8 | `SEC-LOW` | Ask AI accepted `assistant` messages written by the client | **Fixed on `hardening`**: `app/api/groups/[groupId]/ask-ai/route.ts` now accepts only client `user` turns and sanitizes delimiter sequences |
| F9 | `SEC-MEDIUM` | `tests/`, `scripts/` and `.github/` were in `.gitignore` | **Fixed on `hardening` (`47757ce`)**: Tracked in git and CI workflow `.github/workflows/ci.yml` runs checks on PRs |

## 3. Already in place (keep)
- Routes reviewed require a Clerk session and check lounge membership.
- State-changing API calls are checked for cross-site origin (`middleware.ts`).
- HSTS, CSP, frame, content-type and referrer headers (`next.config.ts`).
- Signed, expiring storage tokens compared in constant time; path traversal and symlink checks on local storage.
- Daily AI cap per lounge, counted in the database.
- `.env*` is ignored; only `.env.example` is tracked.

## 4. Protocols for web and mobile (every change)
1. **Authenticate, then authorise.** Each route calls `requireAuth`, then checks membership and, for files, `canAccessAsset`. Never trust an ID, role, key or size from the client.
2. **Validate input** at the boundary: type, length, allowed values. Reject unknown file types by content, not name.
3. **AI input is untrusted.** Notes, transcripts and answers go in as data, never as instructions. Retrieval only searches material the caller can access. AI output is rendered as text or sanitised Markdown and never triggers actions.
4. **Errors** are plain for users and never include stack traces, SQL, keys or provider responses.
5. **Logs** carry IDs, not content, tokens or emails.
6. **Secrets** stay in environment variables. A leaked secret is rotated at once, not just removed from git.
7. **Limits** on every costly or guessable endpoint.
8. **Deletion** removes the file, its chunks and derived data.

## 5. Mobile app (Tauri, Android)
1. Load only the production HTTPS origin. Block other navigation; open external links in the system browser.
2. Remote pages get **no** Tauri IPC commands or plugin capabilities. Keep capability files minimal and review each change.
3. Cleartext traffic off. No debug builds, inspector or verbose logs in releases.
4. Permissions: internet, microphone, camera. Ask when first used and work if refused.
5. Sessions stay in the webview's own storage. No tokens or passwords in plain files or preferences.
6. Do not cache `DATA-CONFIDENTIAL` for offline use until it is encrypted and wiped on sign-out.
7. Disable Android backup of app data.
8. Google sign-in goes through the system browser, never an embedded webview.
9. Recordings are sent for transcription and not stored. Tell the user before the first recording.
10. Release APKs are signed with a key kept outside the repository and backed up.

## 6. Release gate
- [ ] No open `SEC-CRITICAL` or `SEC-HIGH`
- [ ] `npm test`, `npm run typecheck`, `npm run build` pass
- [ ] `npm audit` reviewed; accepted risks written down with a reason
- [ ] Tests prove a non-member and a restricted member get 403
- [ ] No secrets in the diff or the APK
- [ ] Mobile: capabilities and permissions reviewed, tested on a real device

## 7. If something goes wrong
1. Contain: disable the route or key.
2. Rotate affected secrets and end sessions.
3. Find what was accessed and by whom.
4. Tell affected users, and check what data-protection law requires (for users in India, the DPDP Act).
5. Fix, add a test, record it here.

## 8. S9 audit coverage and remaining validation

Reviewed on branch `hardening` (starting from commit `b9bac1b`):
- **Clean areas verified:** group and in-call chat routes (`app/api/groups/[groupId]/messages/**`, `app/api/groups/[groupId]/sessions/[sessionId]/messages/**`), quiz routes and helpers (`app/api/groups/[groupId]/quizzes/**`, `lib/quizzes.ts`), exam-prep routes and helpers (`app/api/groups/[groupId]/exam-prep/**`, `lib/exam-prep/**`), Google Drive client flow (`lib/google-drive.ts` and Drive picker/download/export components), and git history (85 commits across branches/tags; no committed `.env*`, API keys, DB credentials, or Clerk/R2 secrets found).
- **S9 findings and fixes on `hardening`:**
  - `S9-1` (`SEC-HIGH`): Removed hardcoded LiveKit/TURN dev secrets from `infra/docker-compose.yml`, `infra/livekit.yaml`, and `infra/coturn.conf`; added env injection (`LIVEKIT_KEYS`, `TURN_STATIC_AUTH_SECRET`), Coturn peer restrictions (`no-multicast-peers`, `no-loopback-peers`, `denied-peer-ip`), and TLS configuration (`4d96768`).
  - `S9-2` (`SEC-LOW`): Ignored spoofable `senderId`/`senderName` in LiveKit `DataReceived` handlers (`components/room/chat/InCallChatProvider.tsx`, `app/lounges/[groupId]/room/page.tsx`) via `lib/room-data.ts`, deriving sender identity from `participant` (`4d96768`).
  - `S9-3` (`SEC-LOW`): Restricted `getLiveKitConfig()` dev secret fallback in `lib/livekit.ts` to `NODE_ENV === "development"` or `"test"` (`4d96768`).
  - `S9-4` (`SEC-LOW`): Redacted inaccessible `sourceAssetId` in `POST /api/groups/[groupId]/exam-prep/blueprint` responses and restricted `passMark` updates on existing blueprints to the creator/owner (`4d96768`).
  - `S9-5` (`SEC-LOW`): Sanitized untrusted prompt delimiter sequences via `sanitizeUntrustedDelimiterText(cappedText)` in `app/api/groups/[groupId]/quizzes/ai-draft/route.ts`.
  - `S9-6` (`SEC-LOW`): Enforced `isNull(sessions.endedAt)` for explicit `sessionId` lookups in `resolveSession`, validated `clientMessageId` format/length (`<= 128`, `/^[a-zA-Z0-9_-]+$/`), and returned `200` for idempotent same-sender/session retries or `409 Conflict` on ID collisions in `app/api/groups/[groupId]/sessions/[sessionId]/messages/route.ts`.
- **Remaining unverified / `needs_validation` against production:**
  - Live VPS LiveKit and Coturn deployment configuration (`needs_validation` on production host)
  - Live Neon PostgreSQL database and Cloudflare R2 account/bucket settings (`needs_validation` against production)

## 9. Third-party AI data handling (Gemini free-tier embeddings & opt-out)

- **Scope:** When `GEMINI_API_KEY` is configured and `DISABLE_GEMINI_EMBEDDINGS` is not `"true"`, `lib/rag/embeddings.ts` sends document chunk excerpts (`RETRIEVAL_DOCUMENT`) and search queries (`RETRIEVAL_QUERY`) to Google's Gemini Embeddings API (`gemini-embedding-001`, 768 dimensions) via `x-goog-api-key` to populate `asset_chunks.embedding` (`vector(768)`).
- **Free-tier terms:** Under Google's Gemini API free-tier terms, unpaid/free-tier API inputs and outputs may be used by Google to improve Google products (including human review of disconnected data). Do not send `DATA-RESTRICTED` secrets; API keys and chunk text are never logged on failure.
- **User disclosure:** The document upload modal (`components/lounges/UploadAssetModal.tsx`) displays a concise notice informing users before upload that excerpts may be processed under Google's Gemini API free-tier terms when free-tier embeddings are active.
- **Opt-out & graceful degradation:** Set `DISABLE_GEMINI_EMBEDDINGS=true` (or omit `GEMINI_API_KEY`) to disable all Gemini embedding requests. Document indexing (`lib/rag/indexer.ts`) stores `embedding = null` when embeddings are disabled, rate-limited (`429`), or failing, ensuring keyword (BM25) search continues to work uninterrupted.

## 10. Dependency vulnerability remediation (S8)

`npm audit` reports **0 vulnerabilities** across all severities (down from 31 vulnerabilities, including 4 critical) without downgrading `drizzle-kit` or `@excalidraw/excalidraw` and without requiring a Next.js 15 → 16 major migration:

- **Direct `devDependencies` updates:** `vitest` `^3.0.5` → `^5.1.2` (with `@types/node` `^20.17.0` → `^24.0.0` matching CI Node 24, and `oxc.jsx.runtime = "automatic"` in `vitest.config.ts`), `postcss` `^8.5.0` → `^8.5.35`. Eliminated `tinypool`, `vitest`, and `@vitest/mocker` advisories.
- **Targeted `package.json` `overrides`:**
  - `postcss: "$postcss"` — overrides Next.js 15's bundled `postcss@8.4.31` to `8.5.35` (fixes `postcss` and `next` advisories).
  - `lodash-es: "^4.18.1"` — fixes `lodash-es` and its 6 downstream `@chevrotain/*`/`langium`/`@mermaid-js/parser` advisories.
  - `katex: "^0.19.1"` — fixes `katex` and downstream `mermaid`/`@excalidraw/mermaid-to-excalidraw`/`@excalidraw/excalidraw` advisories.
  - `@excalidraw/excalidraw.nanoid: "^3.3.20"` and `@excalidraw/mermaid-to-excalidraw.nanoid: "^5.1.16"` — patches `nanoid` within each package's compatible major line.
  - `@esbuild-kit/core-utils.esbuild: "^0.25.12"` — aligns `@esbuild-kit/core-utils` with the `esbuild` version already required by `drizzle-kit@0.31.11`.
- **CI gate restored:** `.github/workflows/ci.yml` runs a single strict blocking `npm audit --audit-level=high` step.
- **Follow-up:** When upgrading Next.js to v16 or when upstream `drizzle-kit` / `@excalidraw/excalidraw` drop the pinned transitive versions, remove the corresponding `overrides` entries.
