# M1 evidence — SubmissionPipeline extraction

Date: 2026-11-28. Baseline `37a5a4a`. Environment: isolated PostgreSQL 17.11 clusters on
127.0.0.1 (`:55417` clp_test/clp_demo_ds01, `:55437` clp_mcq_order_test, `:55440` clp_cl01_test),
Node v24.18.0. Raw logs: outside the repo (`Documents/XueXiHanyu-M0-evidence/m1/`).

## Change
| File | Change |
|---|---|
| `apps/api/src/modules/student/application/submission-pipeline.ts` | NEW: `answerEvidencePublicId` (moved verbatim) + `SubmissionPipeline.complete` (verbatim body of the former `ensureSubmissionComplete`) |
| `apps/api/src/modules/student/application/student-service.ts` | Composes `new SubmissionPipeline(deps)` (same deps object, late-bound like before); `ensureSubmissionComplete` delegates; `answerEvidencePublicId` re-exported; unused imports removed |
| `apps/api/test/protected/submission-pipeline.spec.ts` | NEW: 9 tests — golden UUIDv5, exact payload/order, incorrect verdict, already-linked skip, retry idempotency, conflict mapping, append/link/derive failure propagation |
| `scripts/secret-scan.cjs` | Allowlist entry for the new synthetic-fixture test (existing CP-05/CP-06 convention) |
| `.specify/`, `.claude/skills/speckit-*`, `specs/001-*` | Spec Kit scaffolding, constitution, milestone contract |

Not touched: `prisma/`, migrations, controllers, web, `learning-events/domain`, `mastery/domain`, completion readers.

## Results vs M0 baseline
| Check | M0 | M1 |
|---|---|---|
| format:check / lint / typecheck / build / secret-scan | PASS | PASS |
| API unit | 831/831 (59 suites) | **840/840 (60 suites)** = 831 + 9 new |
| Web unit | 131/131 | 131/131 |
| Integration (4 disposable targets) | 74/74, 0 skipped | **74/74, 0 skipped** |

Note: the first M1 integration run failed only `demo-seed.int-spec.ts`, which requires an EMPTY
`clp_demo_ds01` (`expect(counts all 0)`, line 46) and had been seeded by the M0 run. After
recreating that disposable database the suite passed 11/11. Not a code regression.

## Acceptance
- SC-001 ✅ SC-002 ✅ (diff limited to allowed files) SC-003 ✅
- Existing tests unchanged (no assertion edits).
