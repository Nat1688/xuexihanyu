# XueXiHanyu — Current project state

## Study Engine implementation (Quizlet-inspired Study Set / Learn / Test) — local branch `claude/quizlet-study-engine`

Updated 28/11/2026 (Asia/Saigon). Local implementation branch only: **not pushed, not merged, not deployed.**

- **Baseline:** `37a5a4a1a512d6959d59af665614f19852a83faa` (`release/production-baseline-20261127`). M0 (accepted
  28/11/2026) verified it against production read-only: Web assets byte-identical (112/113, `50x.html` is nginx),
  running API frozen source content-identical (184/184 files), 12 migrations applied, 0 unlinked submissions.
- **Deferred:** migration `20261126100000_dictionary_internal_sources` and all DICT-IMPORT work
  (`codex/dict-import-compatibility` worktree, 94 uncommitted changes) and commit `7572b9e` — preserved, not
  applied. Any new migration must be ordered after `20261126100000` and verified compatible with it.
- **Process:** GitHub Spec Kit (`.specify/`, constitution derived from `AGENTS.md`), one `specs/NNN-*` contract per milestone.
- **Roadmap:** M1 ✅ · M2a ✅ · M2b ✅ · M2c ✅ · M3 ✅ · M4 ✅ · M5 ✅ · M6 ✅ · M7 ✅ · M8 ✅ · M9 ✅ (M10 out of scope). Learn and mastery v2
  stay disabled in production until staging/operational acceptance; production mastery rebuild not authorized.
- **M1 (done):** behaviour-preserving `SubmissionPipeline` extraction (`specs/001-m1-submission-pipeline/`).
  API 840/840 (M0 831 + 9 new), Web 131/131, integration 74/74 (0 skipped) on isolated PostgreSQL 17.11,
  format/lint/typecheck/build/secret-scan PASS. No migration, API, evidence or mastery change.
- **M2a (done):** cross-version evidence recovery (`specs/002-m2a-evidence-compat/`): read-only
  `findByPublicId`; the pipeline adopts an existing deterministic answer event whose evidence core matches
  (schemaVersion/extra metadata ignored, never rewritten); core mismatch or lookup failure stays a 409.
  Still writes v1 only (`SUPPORTED_SCHEMA_VERSIONS=[1]`). API 850/850, Web 131/131, integration 77/77 (0 skipped).
- **M2b (done):** evidence v2 behind `EVIDENCE_SCHEMA_VERSION` (optional; unset = v1, production default)
  (`specs/003-m2b-evidence-v2/`): versions `[1,2]`, v2-only keys `context/activity/studySessionRef`, v2 answer
  evidence requires closed-vocabulary `outcome/format/mode/context` derived from the question snapshot.
  Mastery v1/completion/teacher readers still read `outcome` only. API 870/870, Web 131/131, integration 79/79.
- **M2c (done):** first new migration `20261128100000_m2c_history_retention` (`specs/004-m2c-history-retention/`):
  `exercise_sessions` (actor/lesson/item) and `answer_submissions` FKs CASCADE → RESTRICT, non-destructive.
  Verified compatible with the deferred migration13 in both apply orders (disposable DBs); whichever ships
  first, the later release must contain both. API 876/876, Web 131/131, integration 83/83 (13 suites).
- **M3 (done):** Study Set = Lesson; minimal DICT06 (`specs/005-m3-study-set-dict06/`): a teacher adds
  learner-visible dictionary senses to a lesson as frozen VOCABULARY items (`POST /content/lessons/:id/dictionary-items`,
  Vietnamese "Thêm từ từ điển" panel) with provenance in the new `learning_item_sources` table (migration 14,
  RESTRICT, pinned to the entry revision; same sense+revision reuses the item). API 883/883, Web 133/133,
  integration 85/85 (14 suites).
- **M4 (done):** StudySession + Learn orchestration (`specs/006-m4-study-session-learn/`): migration 15
  (`study_sessions`, `exercise_sessions.study_session_id/position`), pure Learn policy (MCQ → typing ladder,
  re-queue, done = 2 correct incl. 1 typed, 50 items / 200 questions / 24 h), `/student/study` API behind
  `LEARN_ENABLED` (unset = disabled), shared SubmissionPipeline with LEARN context, legacy endpoints isolated.
  API 895/895, Web 133/133, integration 90/90 (15 suites).
- **M5 (done):** mastery rule v2 + derive performance (`specs/007-m5-mastery-v2-performance/`). Rule v2 is
  behind `MASTERY_RULE_VERSION` (unset = 1) with the approved constants (+07:00 day, demotion off); 15/15
  vectors pass; I1 holds (0 differences on 10,000 legacy pairs in shadow). O1/O2/O4 + migration 16 (index).
  Per-submission derive: 11 queries, constant in N (M0: 3N+7I+5); 30 concurrent learners 30/30 (M0: 15/30
  failed). Replay now runs under the actor lock. API 948/948, Web 133/133, integration 96/96 (16 suites).
- **M6 (done):** Study Workspace + activity assignments (`specs/008-m6-study-workspace-assignments/`).
  Migration 17 (activity_kind/cycle, UNIQUE(class, student, lesson, activity, cycle)); per-assignment
  completion (LESSON unchanged); teacher LEARN + repeat + bulk class assignment; student Learn from the
  assignment; Vietnamese Learn screen. Real-browser harness `learn-realstack.cjs` 5/5. Fixed duplicate
  concurrent starts. API 948/948, Web 137/137, integration 102/102 (17 suites).
- **M7 (done):** configurable Test (`specs/009-m7-configurable-test/`). Migration 18 (answer policy, drafts,
  finalize token); per-question grading policy (tone-sensitive pinyin, numeric input, diacritics, explicit
  traditional, accepted answers); drafts, whole-test submit with one token, recovery, auto-finalize on expiry,
  derived score; blanks = wrong without evidence; teacher TEST assignments with frozen config; Vietnamese Test
  UI. Behind `TEST_ENABLED` (+ evidence v2). API 966/966, Web 141/141, integration 108/108, browser 8/8.
- **M8 (done):** reporting and targeted review (`specs/010-m8-reporting-remediation/`). Class × item lesson
  report (roster-only, constant queries; Learn / Test score / mastery / accuracy separate; weak-item rule);
  targeted Learn/Test from weak items via validated `focusItemIds`; student lesson progress. No migration.
  API 969/969, Web 143/143, integration 112/112 (19 suites), browser 11/11.
- **M9 (done locally):** regression + upgrade rehearsal + handoff (`specs/011-m9-staging-handoff/`,
  `docs/Review/QUIZLET-STUDY-ENGINE-HANDOFF.md`). All suites green; browser harnesses identical to the
  `37a5a4a` baseline (pre-existing failures unchanged), `learn-realstack` 11/11; production-schema upgrade
  rehearsal PASS (31/31 tables unchanged, legacy completion 6/6, flags-off smoke); `mastery-replay.cjs`
  switch/rollback verified. **Awaiting PO:** push/PR, staging deploy, shadow on a staging copy, flag
  enablement.
- **Browser harness baseline:** of 12 synthetic-API harnesses, 5 pass and 6 fail identically on pristine
  `37a5a4a` (pre-existing drift vs the current UI); learning-tools is flaky on both. The 3 realstack harnesses
  were run in M9 and fail identically on pristine `37a5a4a` (pre-existing).
- **Known baseline risk (measured in M0):** mastery derive costs 3N+7I+5 queries; p50 0.4 s @100 → 9.2 s
  @10k events; 15/30 concurrent derives exceeded `maxWait`. **Resolved in M5** (11 queries per submission; 30/30).

---

Updated 27/11/2026 (Asia/Saigon) by REL-01 production source reconciliation.

- **Canonical branch:** `release/production-baseline-20261127` on GitHub. It contains the exact source of
  the release running on https://xuexihanyu.online (API `sha256:a7e4f662…`, Web `sha256:2cc76bed…`),
  12 migrations (all applied in production), and reproducible homelab deploy tooling in `deploy/homelab/`.
- **Deploying agents start here:**
  [REL-01 handoff](docs/Review/REL-01-PRODUCTION-RECONCILIATION-HANDOFF.md) and
  [homelab runbook](deploy/homelab/README.md).
- Live product: Teacher/Student workflows, course admissions (ENROLL-01), class enrollment (CL-01),
  progress/mastery evidence, learning tools, Dictionary (DICT-01/02–04/07 publication), Flashcards
  (FC-01/FC-02), UI-V5 cultural interface, lesson import with Vietnamese CSV/JSON templates (IMPORT-01/FIX-01).
- Verified 27/11/2026 on a fresh clone: lint, typecheck, API 831/831, Web 131/131, packaging 82/82,
  integration 74/74 (11 suites, 0 skipped) on disposable PostgreSQL 17.11, secret scan PASS; Web rebuild
  112/112 identical to production assets. `format:check` still fails on 15 pre-existing files.
- Not merged into `main`; Owner decides integration. Owner authenticated production UAT remains manual.
- Unreleased work kept outside this branch: importer v2 / migration13 (`codex/dict-import-compatibility`
  worktree, uncommitted; archived in the REL-01 backup).

Everything below this line is the previous state record, kept unchanged as history.

---

# XueXiHanyu project state — TW-01 independent review

Current baseline: local Main `0964b33b6771166b972209effda95e0c80e44ab0`.
CP-05 and DS-01 are integrated locally; no push/deployment is implied.
TW-01 is uncommitted on `codex/tw01-teacher-web-mvp` in a separate worktree.
Main, preservation branch and Legacy Sandbox are outside this task's writes.

TW-01 adds a React Teacher workspace using the existing CP-06 Teacher and
CP-01 read-only Content APIs: owned classes, create class, roster, per-student
assignments/progress/evidence, and published lesson assignment. No backend,
schema, migration, dependency, demo seed or AI changes. Existing session/CSRF
client is reused; dual-role accounts may switch workspaces. Teacher data is
memory-only. See `docs/Review/TW-01-REVIEW.md` for mapping, tests and API gaps.

Teacher enrollment search, class-wide assignment lists/completion status,
mastery rule/version and weak-item labels are absent from the current API.
TW-01 does not invent those fields. Notes/enrollment APIs exist but their UI
is deferred; no backend expansion is authorized. Owner review is required
before any commit, merge, push or next checkpoint.

## Historical DS-01 review snapshot (unchanged below)

Baseline: local Main `0501f9cd97ba139cb5c7feb18d04000398003cc9`.
DS-01 branch: `codex/ds01-demo-seed-recovery`, separate worktree, uncommitted.
This current-state document does not rewrite historical checkpoint evidence.
The earlier Phase 2A state remains at preservation commit
`7572b9e491641848eb2f8feba00fb1221fdeba3d`.

## Accepted implementation baseline

CP-01 content, CP-02 exercises, CP-03 append-oriented evidence, CP-04 derived
mastery, CP-05 Student API/SPA and CP-06 Teacher API are implemented. Teacher Web
is not implemented. AI production work remains closed until separately approved.

CP-05 integrity fixes are locally integrated in Main through commits `8f3520a`
and `0501f9c`: one answer per exercise session, semantic event conflict handling,
CSRF-protected POST result recovery, read-only GET, browser session resume,
late-evidence refold and actor advisory-lock transaction for mastery. Prior
verified evidence: 635 API tests, 2 frontend tests, 44 PostgreSQL tests; lint,
typecheck, build and secret scan passed on the accepted baseline.

Residual CP-05 limitations: client-triggered recovery; conservative GET result
status; full actor evidence refold cost; migration preflight required before any
real-data deployment. No migration was applied to a user database during DS-01.

## DS-01 scope and recovery

Restore only six demo WIP files and three package scripts from preservation;
compare with CP-05 instead of merging the preservation branch. Main and Legacy
remain unchanged. Preserve takeover documentation and old incomplete memory
harness in their historical locations. Owner approved using real PostgreSQL
verification instead of importing the memory harness.

DS-01 changes are limited to demo scripts, fixtures, tests, declarations, package
commands and current demo/state documentation. Owner additionally approved a
minimal Student selection fix after real HTTP verification exposed an existing
404: the queue-selected item may not be first in lesson order, but CP-02 was
asked to generate only one item. The batch now covers the lesson, preserving
queue order and selecting the requested item. Two pure regression tests cover
due-item priority and advancing to the second item. No schema, migration,
application architecture, Teacher Web or AI changes. Seed uses explicit disposable target,
one transaction, scoped internal IDs, random public IDs, collision refusal and
runtime-only passwords. See `docs/Operations/LOCAL-DEMO-SEED.md` for operation.

## Review status

DS-01 implementation and verification completed on 2026-10-21; awaiting Owner
review before any commit or merge. Current working-tree evidence: 654 API tests,
2 frontend tests, 11 DS-01 PostgreSQL/HTTP tests, 44 existing PostgreSQL tests;
lint, typecheck, build, secret scan and Prisma validation passed. Changed-file
Prettier passed. Full repository formatting has a known Windows CRLF baseline
and was not normalized or certified by DS-01. See
`docs/Operations/DS-01-RECOVERY-REPORT.md` for commands, scope and limitations.
Preservation branch and private recovery artifacts must be retained.

## DICT02–04 isolated implementation — 26/11/2026

This worktree is codex/dict01-discovery-architecture at b191d162 plus the exact deployed484-file UI06 overlay and dictionary implementation. Original checkout/Main/WIP are preserved. Schema source now has31models/12migrations; this is not a claim that homelab has migrated.

Native Vietnamese dictionary/specialty UI, ADMIN inert import/provenance/review receipts, guarded publication/search/counts and additive migration12 are implemented. Actual disposable import32573rows produced23266headwords/32563senses/33497source associations. Full source verification810API/90Web;17real-stack steps;70packaging/context tests PASS. No learning writes, source rights remainUNKNOWN and contentUNVERIFIED/INTERNAL. See docs/Review/DICT-02-04-HANDOFF.md for exact rerun/inherited evidence and limits.

No commit/push/merge/deploy, no live DB migration/import. Independent Review pending. Homelab release remainsHOLD until native runtime adapter/image/proxy/backup/rollback compatibility gates and separate Owner approval. DICT05–08 are not automatically opened; no corpus publication or specialist sign-off has occurred.

## DICT07-P — group publication implementation, 26/11/2026

The preceding DICT02–04 paragraph is historical source-review state. Subsequent Owner-authorized homelab deployment and internal import completed separately: runtime schema12,23266headwords/32563senses, all INTERNAL/UNVERIFIED and source rights UNKNOWN. Encrypted backup and restore evidence is retained in artifacts/dict-deployment-20261126 in the original workspace. No corpus publication has been authorized or performed.

Owner now requested publication controls and selected whole specialty groups. Separate worktree codex/dict07-publication reuses the frozen517-file source. Implements ADMIN category/subtree preview, explicit reviewed publication/unpublication, source rights evidence/confirmation, revisions and audit using existing tables. No schema/migration/dependency changes; no learning evidence writes. Source and test scope: docs/Planning/DICT-07-PUBLICATION-TASK.md. Current verification and residual risks: docs/Review/DICT07-PUBLICATION.md. New code awaits Independent Review and is not deployed; no staging/commit/push/merge or changes to existing WIP/live data.
