# StudyGroup+ Exam-Prep Suite Task Checklist

## Phase 0: Spec & Eval Harness
- [x] Audit `BACKEND_PROGRESS.md` and `FRONTEND_PROGRESS.md` for existing inaccuracies
- [x] Check current Vercel, Groq, and Neon docs for real platform limits
- [x] Write `tasks/spec.md`, `tasks/plan.md`, `tasks/todo.md`
- [x] **Commit 1**: `.gitignore` for `evals/data/`, dataset templates (`*.template.json`), `evals/lib/stats.ts`, `evals/lib/baselines.ts`, and `tests/evals-stats.test.ts`
- [x] **Commit 2**: `evals/runners/*`, `evals/run.ts`, `evals/generate-readme.ts`, `package.json` scripts, initial `evals/results/*.json`, `README.md` accuracy section, and `tests/evals-runner.test.ts`
- [x] **STOP GATE**: User approved Dual AI routing (Gemini + Groq + `tesseract.js`), CS subjects (`CC`, `CTI`, `DSS`), and provided `/assets/Notes/` (gitignored)

## Phase 1: Chunking, OCR & Retrieval
- [x] **Commit 3**: `lib/ai/` (Gemini + Groq dual router), `lib/ocr/` (image + scanned PDF OCR), `app/api/ocr/route.ts`, `lib/rag/chunker.ts`, unit tests
- [ ] **Commit 4**: `models/AssetChunk.ts` + migration, `lib/rag/{bm25,indexer,retriever}.ts`, 334-page/299-page/115-page benchmark + retrieval eval, tests

## Phase 2: Pass Blueprint + Backtest
- [ ] **Commit 5**: `models/ExamBlueprint.ts` + migration, `lib/exam-prep/blueprint/*`, blueprint API route, tests
- [ ] **Commit 6**: `components/exam-prep/blueprint/*`, leave-one-paper-out backtest eval, tests

## Phase 3: Bullet Game & Rubric Grader + Grader Eval
- [ ] **Commit 7**: `models/ExamGrader.ts` + migration, `lib/exam-prep/grader/*`, rubrics & bullet-game API routes, tests
- [ ] **Commit 8**: `components/exam-prep/bullet-game/*`, tab-switch tracking, grader eval (Spearman, MAE, 3-rerun stability, junk set), tests

## Phase 4: Acronym Game
- [ ] **Commit 9**: `models/ExamAcronym.ts` + migration, `lib/exam-prep/acronyms/*`, acronym API + 45s game UI + 100-pair eval runner, tests

## Phase 5: Peer Challenges
- [ ] **Commit 10**: `models/ExamChallenge.ts` + migration, `lib/exam-prep/challenges/*`, challenges API + daily AI cap, tests
- [ ] **Commit 11**: `components/exam-prep/challenges/*`, `app/lounges/[groupId]/exam-prep/page.tsx`, `LoungeSubNav.tsx` tab, tests

## Phase 6: Security Pass & Final Verification
- [ ] **Commit 12**: Cross-account security tests, 2-browser live verification, `npm audit`, line-count audit, `npm run eval && npm run eval:readme`, update `BACKEND_PROGRESS.md` & `FRONTEND_PROGRESS.md`
