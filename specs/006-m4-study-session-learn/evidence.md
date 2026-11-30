# M4 evidence (2026-11-28, isolated PostgreSQL 17.11)

| Check | M3 | M4 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 883/883 | **895/895** (+10 learn policy, +2 feature gate) |
| Web unit | 133/133 | 133/133 |
| Integration | 85/85 (14 suites) | **90/90 (15 suites), 0 skipped** (+5 `study-learn.int-spec.ts`) |

PG17 integration observed:
- a two-item session issued MCQ, MCQ, TYPING, TYPING and ended COMPLETED;
- four `ANSWER_SUBMITTED` events with schemaVersion 2 and `{context: PRACTICE, activity: LEARN, studySessionRef}`;
- two mastery projections;
- six concurrent `next` calls produced exactly one question row;
- two concurrent same-token answers plus a replay produced one event and one applied position;
- a different token was refused;
- legacy `getExercise`/`submitAnswer`/`getResult` on a Learn question returned 404 with no submission written;
- another learner received 404;
- after 24 h the session became ABANDONED/EXPIRED and a new start created a new session.

Not in scope here: browser harness for Learn UI (M6), mastery inflation rule (M5). Learn remains disabled
by default (`LEARN_ENABLED` unset).
