# Plan: M7

| Area | Files |
|---|---|
| Schema | `AnswerSession.answerPolicy/draftAnswer/draftUpdatedAt`, `StudySession.finalizeToken/finalizedAt`; migration `20261128150000_m7_test_sessions` (two CHECK constraints) |
| Grading | `exercise/domain/answer-policy.ts` |
| Test domain | `study/domain/test-policy.ts` |
| Persistence | `study/infrastructure/prisma-test-session.repository.ts` (atomic create, `FOR UPDATE` drafts, CAS finalize, grading sources); `prisma-study-session.repository.ts` exports its select/mapper and returns `activityConfig` |
| Application | `study/application/test-session.service.ts` |
| HTTP | `study/http/test.controller.ts` (`testEnabled` gate); `study.controller.ts` helpers exported |
| Wiring | `study.module.ts`; config `TEST_ENABLED`; `.env.example` |
| Teacher | TEST in `ASSIGNABLE_ACTIVITIES`, `testConfig` validation, `testEnabled` gate, `activityConfig` stored |
| Completion | `assignment-completion.reader.ts` (TEST → correct/issued from submissions) |
| Web | `api/study.ts` (`testApi`), `api/teacher.ts` (`TestSettings`), `study/TestSession.tsx`, `study/learn-errors.ts`, `study/study.css`, `StudentWorkspace.tsx`, `TeacherForms.tsx` |
| Harness | `apps/web/test/learn-realstack.cjs` extended with 4 Test steps |

How the safety guarantees are achieved:
- **One submission per Test.** A row lock plus the CAS on ACTIVE means only one token ever reaches
  FINALIZING. A CHECK constraint guarantees the token is present.
- **Recovery.** Grading is idempotent: the per-question token is derived from the finalize token,
  and each submission is unique per question. A retry with the same token completes any missing
  submissions or evidence.
- **No leakage.** The views are separate projections: the ACTIVE view has no key fields, and the
  result exists only once FINALIZED.
- **Legacy isolation.** Already in place from M4 (`study_session_id IS NULL`), and re-asserted for
  Test questions.
