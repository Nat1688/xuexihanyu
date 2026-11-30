# Feature Specification: M7 — Configurable Test

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope
(research `independent-review-response/05` Parts A–B, `08` Parts B–C; PO Test and grading parameters)

## User scenarios
- **US1 (P1) Teacher assigns a Test.** The teacher picks a lesson and "Bài kiểm tra", then sets:
  - the number of questions (≤ 50);
  - the question formats (multiple choice and/or typed);
  - the typed question kind (Chinese characters from the Vietnamese meaning, or tone-marked pinyin);
  - whether traditional characters are accepted.
  Assigning works for one student or the whole class.
- **US2 (P1) Student takes the Test.**
  - All questions are shown at once and answers are saved as drafts automatically.
  - A reload resumes the same Test with the same drafts.
  - Before submitting, the student is warned how many questions are still blank.
  - After submitting, the student sees the score and each question's answer.
  - The assignment then shows "Đúng x/y câu".
- **US3 (P1) Integrity.**
  - No key, expected answer or verdict is visible before submission.
  - Legacy and Learn endpoints cannot reach Test questions.
  - One submission per Test.
  - A blank answer counts as wrong but never creates mastery evidence.

## Requirements
- FR-001 **Migration 18** (additive):
  - `exercise_sessions.answer_policy`, `draft_answer` and `draft_updated_at`, with a CHECK that drafts
    exist only on study questions;
  - `study_sessions.finalize_token` and `finalized_at`, with a CHECK that FINALIZING/FINALIZED rows
    carry a token.
- FR-002 **Answer policy** (`exercise/domain/answer-policy.ts`), snapshotted per question at issue
  time:
  - tone-sensitive pinyin, with numeric input converted (`ni3 hao3`, `lv4`);
  - Vietnamese diacritics preserved;
  - traditional characters accepted only with ACCEPT_TRADITIONAL and the item's own form;
  - up to 10 accepted answers, validated and deduplicated;
  - punctuation STRICT or NORMALIZE;
  - a question without a policy is graded exactly as in CP-02.
- FR-003 **Test policy** (`study/domain/test-policy.ts`):
  - strict config validation;
  - deterministic seeded plan with formats alternated;
  - derived score `Σ weight·correct / Σ weight` over all issued questions.
- FR-004 **TestSessionService:**
  - start: resume-or-create, all questions in one transaction under an advisory lock;
  - drafts: row-locked, ACTIVE and unexpired only;
  - submit: CAS ACTIVE→FINALIZING with one token → idempotent grading of every question
    (UNANSWERED = no evidence; answered = shared pipeline, context ASSESSMENT, activity TEST) →
    FINALIZED; the same token resumes, any other token gets 409;
  - expiry: auto-finalize with drafts;
  - result shown only once FINALIZED.
- FR-005 **HTTP** `/student/study/tests` (start, get, draft, submit): STUDENT role, CSRF. Enabled
  only when `TEST_ENABLED=true` and `EVIDENCE_SCHEMA_VERSION=2`.
- FR-006 **Teacher TEST assignments** with `testConfig`, frozen in `activity_config`. The
  assignment's config overrides any student request. TEST is refused while the Test switch is off.
  The completion contract is FINALIZED, carrying correct/issued questions.
- FR-007 **Vietnamese UI:**
  - Test screen;
  - assignment list (TEST label, "Làm bài kiểm tra" / "Xem kết quả kiểm tra");
  - teacher Test configuration in the assignment form.

## Out of scope
- Teacher reporting and remediation (M8).
- Score thresholds for completion.
- Timed Tests shorter than the 24 h session.
- Question weights other than 1.
- Excluding accepted answers from MCQ distractors (MCQ uses option membership; noted as a limitation).
