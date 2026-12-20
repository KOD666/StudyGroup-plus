# Spec: StudyGroup+ Exam-Prep Suite (v2 RAG Pipeline)

## 1. Objective
Build an evidence-measured exam-prep suite on top of the StudyGroup+ v2 workspace (`Next.js 15`, `Neon + Drizzle`, `Clerk`, `Groq`, `R2/.storage`), consisting of:
1. **Eval Harness (`evals/`)**: Reproducible metrics, baselines, dated result artifacts, and automated README accuracy generation.
2. **Chunking, OCR & Retrieval (`lib/rag/`)**: Page/heading/slide chunking, OCR for phone photos/screenshots/scanned PDFs, per-asset access-scoped TypeScript BM25 retrieval, and measured benchmarks on real 355-page notes.
3. **Pass Blueprint (`lib/exam-prep/blueprint/`, `/lounges/[groupId]/exam-prep`)**: PYQ ingestion (including OCR), observed topic/mark aggregation, recency-weighted ranking, "Minimum pass" coverage view, and leave-one-paper-out backtest.
4. **Bullet Game & Rubric Grader (`lib/exam-prep/grader/`, `components/exam-prep/bullet-game/`)**: Timed 3-bullet (2:00) and 5-bullet (5:00) modes with named intensity multipliers, server-enforced deadlines, cosmetic client countdown, tab-switch recording, editable rubrics/university presets, code-verified substring quote matching at `temperature: 0`, and grader correlation/MAE/stability/junk eval.
5. **Acronym Game (`lib/exam-prep/acronyms/`, `components/exam-prep/acronym-game/`)**: Code-verified document-grounded acronym extraction, per-lounge deck with source page, 45s timed rounds, and 100-pair spot-check eval.
6. **Peer Challenges (`lib/exam-prep/challenges/`, `components/exam-prep/challenges/`)**: Contest-pattern timed challenges (members only, 1 attempt, server window, delayed reveal, leaderboard, per-lounge daily AI cap).
7. **Security Pass**: Cross-account isolation verification (2 real accounts, 2 real browsers), prompt injection hardening, rate limits, error masking, `npm audit`, and progress/README sync.

### Non-Negotiable Honesty Rules
- **No model training / fine-tuning**: Quality is measured exclusively on user-provided labeled datasets in `evals/data/` (gitignored).
- **No invented numbers**: Never display an estimated pass probability, "predicted questions", or unmeasured accuracy. Blueprint shows observed facts only (`asked in X of the last Y papers`, `Z marks across papers`).
- **Single source of truth for metrics**: Every reported figure in `README.md` or UI comes directly from the latest `evals/results/<date>-<commit>.json` produced by `npm run eval`.
- **Sample size & baselines**: Every reported result includes sample size `n` and built-in baselines (random topics, plain frequency counting without AI). When `n < 20`, report raw counts and a `"small sample"` flag instead of percentages or bootstrap confidence intervals.
- **Measured capacity only**: Index time, search time, heap memory, Neon stored size, and Groq tokens/call are measured on the user's real 355-page notes.
- **Synthetic data labeling**: Any LLM-generated test data is for stress testing only, labeled `"synthetic"`, and never used for headline numbers.

---

## 2. Tech Stack & Verified Platform Limits

- **Framework**: Next.js 15 (`^15.3.9`), React 19, TypeScript strict (`noUncheckedIndexedAccess`, `noUnusedLocals`), Tailwind CSS v4, Framer Motion.
- **Database**: Neon Serverless PostgreSQL + Drizzle ORM (`^0.39.3`). `pgvector` extension (`CREATE EXTENSION IF NOT EXISTS vector;`) is available on all Neon plans including Free tier; used in Phase 1 **only if** BM25 eval misses and pgvector produces a measured gain.
- **Vercel Serverless Limits** (verified via `vercel.com` docs):
  - **Timeout (`maxDuration`)**: Default 300s on Hobby & Pro (Fluid Compute); Hobby max 300s; Pro max 800s (1,800s beta). Exam-prep API routes set explicit `maxDuration` (e.g., `60`) and keep heavy PDF/OCR parsing client-side or chunked.
  - **Payload Body Limit**: 4.5 MB default request/response limit across functions and Edge Middleware (20 MiB opt-in beta on Pro with 4GB memory + `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`). Keep the existing 5 MB file upload cap + client-side PDF-to-Markdown / chunked upload flow so server payloads stay well under 4.5 MB.
- **Groq & Gemini Dual AI Router (`lib/ai/router.ts`)**:
  - **Groq (`GROQ_API_KEY`)**: Text reasoning (`llama-3.3-70b-versatile`, 131,072 ctx, ~280 tok/s; Free plan ~30 RPM / 1,000 RPD / 8,000 TPM / 200,000 TPD) and Vision (`qwen/qwen3.8-27b`, 131,072 ctx, max 3 images/req, 2,048 input tokens/image).
  - **Gemini (`GEMINI_API_KEY`)**: Multimodal PDF/image OCR & fallback JSON reasoning (`gemini-3.5-flash-lite`, 1,048,576-token ctx; note `gemini-2.5-flash` is deprecated and auto-routes to `gemini-3.5-flash-lite`).
  - **Eval transparency**: Every `evals/results/*.json` run records the exact `provider` + `model` used, and fallback shares the same per-lounge daily AI cap.
- **OCR Strategy (Phone Photos, Screenshots, Scanned PDFs)**:
  - Image uploads (`.png`, `.jpg`, `.jpeg`, `.webp`) and image-only PDFs (pages yielding `< 50` selectable characters in `pdfjs-dist`) pass through `lib/ocr/` before chunking/PYQ parsing.
  - Cascade: **Gemini multimodal (`GEMINI_API_KEY`) → Groq Vision (`qwen/qwen3.8-27b`, max 3 images/req) → Local `tesseract.js`** (`eng`, zero API cost, offline/CI testable).
- **Domain-Agnostic Subject Scope**:
  - Per-lounge isolation (`groupId`), structural chunking, dynamic corpus BM25, and editable presets avoid hardcoded subject rules; initial evaluation starts with Computer Science subjects (`CC`, `CTI`, `DSS`) using gitignored `/assets/Notes/`.

---

## 3. Commands

```bash
# Eval & README Generation
npm run eval               # Run all evals against evals/data/, write evals/results/<date>-<commit>.json
npm run eval:readme        # Regenerate README accuracy section from latest evals/results/*.json

# Development & Database
npm run dev                # DB schema check + Next.js dev server
npm run db:generate        # Generate Drizzle SQL migrations
npm run db:migrate         # Apply migrations to Neon PostgreSQL
npm run db:check           # Verify schema tables

# Quality Gates
npm test                   # Run full Vitest unit & integration suite
npm run typecheck          # tsc --noEmit
npm run lint               # next lint
npm run format             # prettier --check .
npm run build              # next build
```

---

## 4. Project Structure & File Size Rules

**Rule**: One feature, one folder. Target **< 200 lines** per file; **300 lines is a hard limit** (any touched file > 300 lines must be split or explicitly listed at completion).

```text
evals/
  data/                    # Gitignored gold data + committed *.template.json files
  results/                 # Dated JSON outputs (<YYYY-MM-DD>-<sha>.json)
  lib/                     # stats.ts, baselines.ts, io.ts, readme-gen.ts
  runners/                 # retrieval.ts, blueprint.ts, grader.ts, acronyms.ts
  run.ts                   # CLI entrypoint for npm run eval
  generate-readme.ts       # CLI entrypoint for npm run eval:readme
lib/
  ocr/                     # OCR extraction (image + scanned PDF), <= 200 lines/file
  rag/                     # chunker.ts, bm25.ts, indexer.ts, retriever.ts (access-gated)
  exam-prep/
    blueprint/             # pyq-parser.ts, topic-grouper.ts, ranker.ts, min-pass.ts
    grader/                # constants.ts, rubric.ts, strict-grader.ts, schema.ts
    acronyms/              # extractor.ts, verifier.ts, deck.ts
    challenges/            # window.ts, scoring.ts, daily-cap.ts
models/
  AssetChunk.ts            # Chunk & index metadata schema
  ExamBlueprint.ts         # PYQ papers, topics, blueprint snapshots
  ExamGrader.ts            # Rubrics, presets, bullet game attempts
  ExamAcronym.ts           # Grounded acronym decks per lounge
  ExamChallenge.ts         # Timed peer challenges + attempts
app/
  api/groups/[groupId]/exam-prep/  # One subfolder per feature (blueprint, bullet-game, acronyms, challenges)
  lounges/[groupId]/exam-prep/     # Exam Prep workspace route
components/
  exam-prep/               # blueprint/, bullet-game/, acronym-game/, challenges/, shared/
tasks/
  spec.md, plan.md, todo.md
```

---

## 5. Code Style

Follow existing StudyGroup+ conventions: strict TypeScript, Drizzle parameterized queries, `requireAuth()` + `isGroupMember()` / `canAccessAsset()` on every API route, plain language in UI, monochrome editorial design tokens (`DESIGN.md` — never edit `DESIGN.md`), and named constants for formulas/multipliers:

```typescript
export const INTENSITY_MULTIPLIERS = {
  relaxed: 1.5,
  standard: 1.0,
  crunch: 0.65,
} as const;
```

---

## 6. Testing Strategy

- **Unit tests (`tests/`)**: Pure logic (stats, baselines, chunker, BM25, PYQ parser, ranking formula, substring quote verifier, acronym grounding verifier, intensity timers) written TDD-first before implementation.
- **API integration tests (`tests/`)**: Auth, membership, `canAccessAsset` scoping, cross-account 403/404 isolation, rate limiting, daily AI cap, prompt-injection resilience, malformed LLM JSON retry/drop.
- **Eval harness (`npm run eval`)**: Quantitative checks against user-labeled gold datasets + synthetic stress tests (labeled `"synthetic"`).
- **Live E2E Verification**: Two real Clerk accounts (`Account A`, `Account B`) in two real browsers against live Neon PostgreSQL with applied migrations.

---

## 7. Boundaries

- **Always**:
  - Run `npm test`, `npm run typecheck`, `npm run lint` before every commit.
  - Enforce `canAccessAsset(userId, assetId)` in every retrieval/blueprint/rubric/acronym/challenge path.
  - Treat uploaded docs, student answers, and OCR text as untrusted input.
  - Keep `evals/data/` (except `*.template.json`) gitignored; never commit past papers.
- **Ask First**:
  - Before Phase 1: ask user for target subjects, PYQ files, and 355-page notes file.
  - Before adding any new npm dependency (e.g., `tesseract.js` for local OCR) or enabling `pgvector` if BM25 eval misses.
  - Before running live DB migrations if `DATABASE_URL` points to production vs dev.
- **Never**:
  - Edit `DESIGN.md`.
  - Fine-tune or train any model.
  - Invent or hand-type evaluation metrics, pass probabilities, or "predicted questions".
  - Leak raw stack traces or provider errors to the browser.
  - Commit `.env*` secrets or copyrighted PYQs.

---

## 8. Success Criteria & 12-Commit Milestone Map

1. `npm run eval` outputs `evals/results/<date>-<commit>.json` and `npm run eval:readme` updates `README.md` with sample sizes & baselines.
2. Phase 1 benchmarks (index time, search time, memory, Neon bytes, Groq tokens/call) measured on real 355-page notes; retrieval eval reports recall@3, recall@5, MRR.
3. Pass Blueprint outputs only observed counts/marks, min-pass arithmetic labeled `"based on past papers, not a guarantee"`, and leave-one-paper-out backtest vs both baselines.
4. Bullet grader scores in code exclusively from verified substring-quoted hits (`temperature: 0`), junk set scores low, and 3-rerun stability + MAE + Spearman correlation are measured.
5. Acronym pairs are 100% code-verified substrings of source pages; 100-pair spot check reported.
6. Peer challenges enforce server windows, 1 attempt, delayed reveal, and per-lounge daily AI caps.
7. Two-account browser verification + `npm audit` clean of unresolved high/critical issues + 12 clean local commits.
