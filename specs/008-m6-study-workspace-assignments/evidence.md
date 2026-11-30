# M6 evidence (2026-11-28, isolated PostgreSQL 17.11)

Raw logs and screenshots: `XueXiHanyu-M0-evidence/m6/` (outside the repo).

| Check | M5 | M6 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 948/948 | 948/948 |
| Web unit | 133/133 | **137/137** (+4 `learn-session.spec.tsx`) |
| Integration | 96/96 (16 suites) | **102/102 (17 suites), 0 skipped** (+6 `assignment-activity.int-spec.ts`) |
| Real-browser harness `learn-realstack.cjs` | — | **5/5 PASS** |

## Contract checks observed on PG17
- **LESSON completion:** equal to `readLessonCompletions` for the same student and lesson, after Today
  answers.
- **LEARN assignment:**
  - not completed by Today answers or by an unlinked Learn session;
  - completed by its own linked session → `{total: 2, correct: 2, completed: true}`;
  - the student and teacher views agree.
- **Uniqueness:**
  - LESSON + LEARN coexist;
  - a duplicate LEARN → 409;
  - `repeat` → cycle 2;
  - LESSON `repeat` → 400; TEST → 400 (until M7);
  - the DB CHECK refuses LESSON cycle 2.
- **Bulk:** 2 created; a re-run skips 2; `repeat` for a subset → cycle 2; a foreign student or
  another teacher's class → not found.
- **Authorization:** another student, a LESSON assignment, a random id, or an unenrolled student →
  404.
- **Concurrency:** 6 concurrent starts → 1 session (free study and assignment each).

## Browser harness
- **Setup:** Chrome headless, real compiled API with `LEARN_ENABLED=true`, evidence v2, mastery v2;
  Vite; fresh database `clp_learn_m6` on 127.0.0.1:55417.
- **Teacher:** bulk Learn assignment through the CSRF-protected API.
- **Student UI (390×844):**
  - the list shows "Học thích ứng (Learn)";
  - "Bắt đầu Learn" → MCQ, MCQ, typing, typing → "Hoàn thành!";
  - the list shows "Đã hoàn thành · 2/2 mục đã thuộc";
  - no console errors after sign-in.
- **Data:**
  - 4 events with schemaVersion 2 and activity LEARN;
  - 2 projections at rule 2 in state LEARNING (one Learn session = one credit, as approved);
  - teacher completion `{2, 2, true}`.
- Screenshots: `01-assignment-list.png` … `05-assignment-done.png`.

## Defects found and fixed during M6
1. Concurrent `startLearn` created duplicate ACTIVE sessions (StrictMode double effect). Fixed with
   an advisory-locked `resumeOrCreate`; PG17 regression test added.
2. After the final answer the UI jumped to "Hoàn thành!" without showing feedback. It now always
   shows feedback first.
3. The demo seed used the old unique key; it is updated to (…, LESSON, 1).
