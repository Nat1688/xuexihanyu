# Tasks: M1 — SubmissionPipeline extraction (task contract)

**Task ID**: M1 (Quizlet-inspired Study Engine roadmap, checkpoint after CP-06/REL-01)
**Objective**: behaviour-preserving extraction of the shared submission pipeline.
**In scope**: new `SubmissionPipeline`; `StudentService` delegation; pipeline unit tests; spec/evidence docs; PROJECT_STATE entry.
**Out of scope**: migrations, evidence v2/metadata, cross-version recovery, mastery v2, performance optimisation, API/UI changes, DICT-IMPORT/migration13.
**Governing docs**: `AGENTS.md`, `.specify/memory/constitution.md`, V2 `independent-review-response/03` Part A.
**Allowed files**: `apps/api/src/modules/student/application/{submission-pipeline.ts,student-service.ts}`, `apps/api/test/protected/submission-pipeline.spec.ts`, `specs/001-*`, `PROJECT_STATE.md`, `scripts/secret-scan.cjs` (allowlist entry for the new synthetic-fixture test, following the existing CP-05/CP-06 convention), Spec Kit scaffolding (`.specify/`, `.claude/skills/speckit-*`).
**Security/migration implications**: none (no schema, no auth surface change).

## Phase 1: Setup
- [x] T001 Spec Kit initialised (`specify init --here --integration claude`), constitution derived from AGENTS.md.

## Phase 2: Implementation (US1, US2)
- [x] T002 Create `submission-pipeline.ts` with `answerEvidencePublicId` and `SubmissionPipeline.complete` (verbatim logic).
- [x] T003 Make `StudentService` compose the pipeline from existing deps; re-export `answerEvidencePublicId`; remove private copy.
- [x] T004 [P] Unit tests: golden event payload; link-skip when already linked; conflict mapping; derive always called; failure propagation at append/link/derive.

## Phase 3: Verification
- [x] T005 format:check, lint, typecheck, build, secret-scan.
- [x] T006 Unit API/Web; integration on isolated PG17 (all four disposable targets, 0 skips).
- [x] T007 Diff scope check (SC-002); compare counts to M0.
- [x] T008 evidence.md, PROJECT_STATE.md, local commit.

## Acceptance criteria
SC-001..SC-003 of spec.md; existing tests unchanged; no files outside "Allowed files".
