# M7 evidence (2026-11-28, isolated PostgreSQL 17.11)

Raw logs and screenshots: `XueXiHanyu-M0-evidence/m7/` (outside the repo).

| Check | M6 | M7 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 948/948 | **966/966** (+16 answer policy, +2 Test gate) |
| Web unit | 137/137 | **141/141** (+4 `test-session.spec.tsx`) |
| Integration | 102/102 (17 suites) | **108/108 (18 suites), 0 skipped** (+6 `test-session.int-spec.ts`; one M6 assertion now uses an unknown activity instead of TEST) |
| Real-browser harness | 5/5 | **8/8** (Learn 5 + Test 3) |

## PG17 observations
- **Issue:**
  - 5 concurrent starts → 1 Test;
  - 4 questions alternating MCQ / typing;
  - the payload has no `answerKey`/`expected`/`correct`/`answerPolicy`;
  - every row has a frozen policy.
- **Isolation:** legacy get/submit/result, Learn next/answer, and another student's
  get/draft/submit → 404, with 0 submissions and 0 events written.
- **Drafts and submit:**
  - an invalid MCQ draft → 400;
  - drafts are resumed;
  - two concurrent submits with different tokens → exactly one wins and the other gets 409;
  - a replay with the winning token returns the same result;
  - a new token after FINALIZED → 409; a draft after submission → 410.
- **Score:** 2/4 = 50% (3 answered, 1 blank). The blank is `UNANSWERED` with no evidence: 3 events,
  all `{context: ASSESSMENT, activity: TEST, studySessionRef}`. 4 submissions in total.
- **Regrade:** regrading every answered question from its snapshot reproduces the stored verdict.
- **A-8:** after step 1 only, the Test is FINALIZING with no result and drafts closed; a submit with
  the same token completes it, writing exactly 1 event.
- **Expiry:** a draft after 25 h → 410; reading the Test auto-finalizes it with its drafts.
- **TEST assignment:**
  - an invalid teacher config is refused;
  - a completed Learn session does not complete the Test;
  - the student's config is ignored in favor of the teacher's (3 typed questions, ACCEPT_TRADITIONAL);
  - traditional answers are accepted;
  - completion is `{3, 3, true}`;
  - another student → 404.

## Browser (Chrome headless, real API with TEST_ENABLED + evidence v2 + mastery v2)
- The teacher assigns a 2-question Test to the class.
- The student opens "Làm bài kiểm tra". No "Đáp án:" is visible.
- The student selects an option (draft saved), reloads, and the same option is still checked
  (1 Test only).
- The student types a wrong answer and submits; the confirmation reads "Bạn đã trả lời tất cả các
  câu."
- The result shows "Điểm: 1/2 (50%)" with the answers.
- The list shows "Đúng 1/2 câu".
- Data: Test FINALIZED, 2 ASSESSMENT events, teacher completion `{2, 1, true}`, no console errors.
- Screenshots: `06-test-draft.png`, `07-test-result.png`, `08-test-assignment-done.png`.

## Limitations
- Accepted answers are not yet excluded from MCQ distractors.
- Weights are fixed at 1.
- Completion has no score threshold.
- The Test lifetime is 24 h (no shorter timer).
