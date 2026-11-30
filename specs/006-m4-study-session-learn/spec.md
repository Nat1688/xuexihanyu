# Feature Specification: M4 — StudySession and Learn orchestration

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope (V2 `independent-review-response/05` Part A and Part C; PO Learn parameters)

## User Scenarios & Testing

### US1 — A student learns a lesson adaptively (P1)
A student with course access starts Learn for a published lesson (Study Set). Questions come one at a time:
recognition first (multiple choice, Chinese → Vietnamese), then typed recall (Vietnamese → Chinese); after a
mistake the item drops back to recognition and is re-queued behind other items. An item is done after two
correct answers including at least one typed recall. The session completes when every item is done.

### US2 — Integrity under retries, concurrency and restarts (P1)
Concurrent or repeated `next` calls return the same unanswered question. A replayed answer (same token)
returns the stored verdict and completes any missing evidence/mastery/state work exactly once; a different
token is refused. All state is in the database (restart-safe). Sessions expire after 24 hours.

### US3 — Isolation (P1)
Learn questions are invisible to the legacy single-question endpoints and to other learners (same 404).

### Edge cases
At most 50 items, 200 questions, 8 attempts per item (exhausted → session ends with LIMIT, not COMPLETED);
items removed from the lesson during a session are dropped; an unpublished lesson ends the session
(UNAVAILABLE); starting while an ACTIVE session exists resumes it.

## Requirements
- FR-001 `study_sessions` (kind LEARN/TEST, status, config, item snapshot, seed, state JSON, optimistic
  version, 24 h expiry); `exercise_sessions.study_session_id/position` + UNIQUE(study_session_id, position).
- FR-002 Pure `learn-policy` (ladder, re-queue, completion, limits, idempotent apply).
- FR-003 `StudySessionService` reuses the content reader, `ExerciseService`, the question/submission
  repository, `evaluateAnswer` and the shared `SubmissionPipeline` (context PRACTICE / activity LEARN /
  studySessionRef).
- FR-004 Legacy endpoints filter `study_session_id IS NULL`.
- FR-005 API under `/student/study` (STUDENT, CSRF) behind `LEARN_ENABLED=true`; disabled → 404.
- FR-006 No new mastery logic (rule v1 unchanged; M5 adds the approved v2 rule and performance work).

## Out of scope
Study Workspace UI and assignment linkage (M6), Test (M7), mastery v2 and derive performance (M5).
