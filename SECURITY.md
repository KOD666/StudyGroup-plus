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

## 2. Open findings

| ID | Label | Finding | Fix |
|---|---|---|---|
| F1 | `SEC-HIGH` | `POST /api/assets` checks `uploadToken` only if one is sent. A member who knows a storage key (the API returns keys) can register that object in a lounge they control and read it, including after losing access. `chat/` and `transcripts/` keys are accepted too | Require the token, accept only `assets/` keys, reject a key already registered. Add a test for each |
| F2 | `SEC-MEDIUM` | Upload size is checked from what the client claims. The presigned R2 URL does not limit size, and indexing then loads the object | Read the real object size and type after upload; delete and reject if wrong |
| F3 | `SEC-MEDIUM` | Rate limits live in one server instance's memory, so they weaken across serverless instances (join-code guessing, AI cost) | Shared store (database or Redis) |
| F4 | `SEC-MEDIUM` | `npm audit` reports 16 vulnerabilities (11 high, 1 critical) | Run `npm audit fix`; review the Next and Excalidraw upgrades separately, as they are breaking |
| F5 | `SEC-MEDIUM` | CSP allows `'unsafe-inline'` scripts | Move to nonces |
| F6 | `SEC-MEDIUM` | Removing a member does not disconnect them from a live room; their room token lasts up to 1 hour | Remove the participant through LiveKit and shorten the token |
| F7 | `SEC-LOW` | Storage signing falls back to `CLERK_SECRET_KEY` | Set a separate `STORAGE_SIGNING_SECRET` and require it |
| F8 | `SEC-LOW` | Ask AI accepts `assistant` messages written by the client | Keep history on the server, or treat all of it as untrusted |
| F9 | `SEC-MEDIUM` | `tests/`, `scripts/` and `.github/` are in `.gitignore`, so security tests are not versioned or shared | Track them and run them on every pull request |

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

## 8. Not reviewed
Chat, quiz and exam-prep routes individually, the Google Drive flow, LiveKit and TURN server settings, database and R2 account settings, and git history for old secrets.
