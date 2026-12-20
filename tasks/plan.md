# Implementation Plan: StudyGroup+ Exam-Prep Suite (12 Commits)

## Overview
We deliver the Exam-Prep Suite in 7 phases (0–6) mapped to exactly **12 atomic local commits**, delegating isolated modules to focused subagents where safe while executing DB migrations and shared nav integrations sequentially.

## Architecture Decisions
1. **Eval-First Gate (Phase 0)**: Build `evals/` with gitignored `evals/data/`, committed `*.template.json` schemas, deterministic stats helpers, and non-AI baselines before touching RAG or feature code. Stop before Phase 1 until the user supplies subjects, PYQs, and the 355-page notes.
2. **Access-Scoped BM25 in TypeScript First (Phase 1)**: Store page/heading/slide chunks in Neon (`asset_chunks`), run `canAccessAsset` filtering before scoring, and benchmark directly on the 355-page notes. Evaluate `pgvector` only if BM25 retrieval eval reveals misses.
3. **Dual-Path OCR (Phase 1)**: Combine local `tesseract.js` + `pdfjs-dist` rasterization (safe from Vercel 4.5MB / Groq 8K TPM limits) with optional rate-limited Groq Vision (`qwen/qwen3.8-27b`) for phone-camera PYQs.
4. **Deterministic Code Accounting (Phases 2–4)**: LLMs may propose topic labels, rubric hits (with mandatory verbatim substring quotes), or choose among code-extracted acronym candidates—never compute counts, marks, scores, or invent expansions.
5. **12-Commit Incremental Delivery**: One feature per folder, <= 200 lines target per file (300 hard cap).

---

## 12-Commit Roadmap

### Phase 0: Eval Harness (STOP after Commit 2 for user data)
- **Commit 1 — `feat(evals): add spec, gitignored eval data templates, stats, and baselines`**
  - `tasks/spec.md`, `tasks/plan.md`, `tasks/todo.md`
  - `.gitignore` (`evals/data/*` except `*.template.json`)
  - `evals/data/{retrieval,papers,grading,acronyms}.template.json`
  - `evals/lib/stats.ts` (`recallAtK`, `mrr`, `spearmanCorrelation`, `meanAbsoluteError`, `bootstrapInterval`, `smallSampleFlag`)
  - `evals/lib/baselines.ts` (`randomTopicsBaseline`, `frequencyCountBaseline`)
  - `tests/evals-stats.test.ts`
- **Commit 2 — `feat(evals): add eval runner, readme accuracy generator, and npm scripts`**
  - `evals/lib/types.ts`, `evals/lib/io.ts`, `evals/lib/readme-gen.ts`
  - `evals/runners/{retrieval,blueprint,grader,acronyms}.ts`
  - `evals/run.ts`, `evals/generate-readme.ts`, `package.json` (`eval`, `eval:readme`)
  - Initial `evals/results/<date>-<sha>.json` + `README.md` (`<!-- EVAL_RESULTS_START/END -->`)
  - `tests/evals-runner.test.ts`

> **GATE**: Stop and ask user for subjects, PYQ files, and 355-page notes + confirm `tesseract.js` / OCR & spec assumptions before starting Phase 1.

### Phase 1: OCR, Chunking & Retrieval
- **Commit 3 — `feat(rag): add OCR extraction for images/scanned PDFs and document chunker`**
  - `lib/ocr/` (`pdf-raster.ts`, `tesseract-ocr.ts`, `groq-vision-ocr.ts`, `index.ts`)
  - `app/api/ocr/route.ts` (rate-limited, <= 3 images, auth + group member gated)
  - `lib/rag/chunker.ts` (heading/page/slide chunking with asset/title/section metadata)
  - `tests/ocr.test.ts`, `tests/rag-chunker.test.ts`
- **Commit 4 — `feat(rag): add Neon chunk storage, access-gated BM25 retrieval, and eval`**
  - `models/AssetChunk.ts`, `drizzle/` migration, re-index hooks on asset upload/update
  - `lib/rag/bm25.ts`, `lib/rag/indexer.ts`, `lib/rag/retriever.ts`
  - `scripts/benchmark-355.ts` + wired `evals/runners/retrieval.ts`
  - `tests/rag-bm25.test.ts`, `tests/rag-access.test.ts`

### Phase 2: Pass Blueprint + Backtest
- **Commit 5 — `feat(blueprint): add PYQ parser, topic grouping, ranker, and API`**
  - `models/ExamBlueprint.ts` + Drizzle migration
  - `lib/exam-prep/blueprint/{constants,pyq-parser,topic-grouper,ranker,min-pass}.ts`
  - `app/api/groups/[groupId]/exam-prep/blueprint/route.ts`
  - `tests/blueprint-logic.test.ts`, `tests/blueprint-api.test.ts`
- **Commit 6 — `feat(blueprint): add Pass Blueprint UI, min-pass view, and backtest eval`**
  - `components/exam-prep/blueprint/` (`BlueprintPanel.tsx`, `TopicRankTable.tsx`, `MinPassCalculator.tsx`, `PyqUploadModal.tsx`)
  - Wired `evals/runners/blueprint.ts` (leave-one-paper-out vs random & frequency baselines)
  - `tests/blueprint-backtest.test.ts`

### Phase 3: Bullet Game & Rubric Grader + Grader Eval
- **Commit 7 — `feat(grader): add rubric models, university presets, and strict quote-verified grader`**
  - `models/ExamGrader.ts` + Drizzle migration
  - `lib/exam-prep/grader/{constants,schema,rubric,strict-grader}.ts`
  - `app/api/groups/[groupId]/exam-prep/rubrics/` & `bullet-game/` routes
  - `tests/strict-grader.test.ts`, `tests/bullet-game-api.test.ts`
- **Commit 8 — `feat(grader): add timed bullet game UI, tab-switch badge, and grader eval`**
  - `components/exam-prep/bullet-game/` (`BulletGamePlayer.tsx`, `RubricEditorModal.tsx`, `UniversityPresetModal.tsx`, `BulletResultView.tsx`)
  - Wired `evals/runners/grader.ts` (Spearman, MAE, 3-rerun variance, junk set)
  - `tests/grader-eval.test.ts`

### Phase 4: Acronym Game
- **Commit 9 — `feat(acronyms): add document-grounded acronym extractor, deck API, and 45s game UI`**
  - `models/ExamAcronym.ts` + Drizzle migration
  - `lib/exam-prep/acronyms/{extractor,verifier,deck}.ts`
  - `app/api/groups/[groupId]/exam-prep/acronyms/route.ts`
  - `components/exam-prep/acronym-game/AcronymGamePanel.tsx` + wired `evals/runners/acronyms.ts`
  - `tests/acronyms.test.ts`

### Phase 5: Peer Challenges & Exam Prep Navigation
- **Commit 10 — `feat(challenges): add timed peer challenge API, daily AI caps, and grading pipeline`**
  - `models/ExamChallenge.ts` + Drizzle migration
  - `lib/exam-prep/challenges/{window,daily-cap,scoring}.ts`
  - `app/api/groups/[groupId]/exam-prep/challenges/` routes
  - `tests/challenges-api.test.ts`
- **Commit 11 — `feat(challenges): add peer challenges UI, Exam Prep page, and LoungeSubNav tab`**
  - `components/lounge/LoungeSubNav.tsx` (add Exam Prep tab)
  - `app/lounges/[groupId]/exam-prep/page.tsx`
  - `components/exam-prep/challenges/` (`ChallengesPanel.tsx`, `ChallengePlayModal.tsx`, `ChallengeLeaderboard.tsx`)
  - `tests/exam-prep-nav.test.ts`

### Phase 6: Security Pass, Verification & Progress Sync
- **Commit 12 — `chore(security): harden exam-prep isolation, audit deps, and sync progress/evals`**
  - `tests/exam-prep-security.test.ts` (IDOR, `canAccessAsset`, prompt injection, daily cap, raw error masking)
  - Run `npm audit`, `npm run eval`, `npm run eval:readme`
  - Two-account two-browser verification & file line-count audit (<= 300 lines; split `files/page.tsx` if touched or list any > 300)
  - Update `BACKEND_PROGRESS.md` & `FRONTEND_PROGRESS.md` (including correcting earlier inaccuracies)

---

## Subagent Delegation Strategy
- **Parallelizable**: Independent pure-logic libraries & tests (e.g., stats vs baselines; blueprint parser vs grader schema; UI panels once API contracts are frozen).
- **Sequential**: Drizzle schema edits (`models/index.ts` + `npm run db:generate` + `npm run db:migrate`), `LoungeSubNav.tsx`, `evals/results/` + `README.md`, and commits.

## Risks & Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Scanned/phone-photo PYQs lack selectable text | High | Dual-path OCR (`tesseract.js` + optional Groq Vision `qwen/qwen3.8-27b`) |
| Groq Free TPM (8K TPM) throttles grading/OCR | High | Chunked context caps, local Tesseract default for bulk PDFs, friendly 429 retry/error messages |
| Vercel 4.5 MB body limit on large PDFs | Medium | Keep 5 MB cap + client-side `pdfjs-dist` extraction + presigned R2 uploads |
| Prompt injection via uploaded notes/answers | High | Delimited untrusted blocks, strict JSON schema validation + 1 retry, code-verified substring quotes |
