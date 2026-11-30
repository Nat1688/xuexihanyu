# M2a evidence

Date 2026-11-28, isolated PostgreSQL 17.11 (same four disposable targets as M0/M1). Raw logs outside the repo
(`Documents/XueXiHanyu-M0-evidence/m2a/`).

| Check | M1 | M2a |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 840/840 | **850/850** (+10: 1 adopt, 1 rollback-direction, 6 mismatch cases, 1 predicate, 1 lookup-failure) |
| Web unit | 131/131 | 131/131 |
| Integration | 74/74 (11 suites) | **77/77 (12 suites), 0 skipped** (+3 `evidence-compat.int-spec.ts`) |

Regression found and fixed inside the milestone: `student-loop.e2e-spec.ts` "safe HTTP 409 for semantic
evidence collision" returned 500 because its event double has no `findByPublicId`. Fix (production code, not
the test): a failed lookup keeps the pre-M2a outcome — `StudentConflictError` → 409. Covered by a new unit test.

Existing-test edits (assertions unchanged): `student-service.spec.ts` event double and
`learning-event-service.spec.ts` port probe gained the new read-only method; the M1 conflict test now also
expects the `find` call before conflicting.

Behaviour change (intended, approved R3): a deterministic-event collision whose evidence core matches is now
adopted instead of returning a permanent 409. Production currently has 0 unlinked submissions (M0 aggregate).
