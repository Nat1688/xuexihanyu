# Plan: M4

| Area | Files |
|---|---|
| Schema | `StudySession`, enums `StudySessionKind` / `StudySessionStatus`; `exercise_sessions.study_session_id`, `position`; migration `20261128120000_m4_study_sessions` (generated with `prisma migrate diff`; additive; nullable columns; RESTRICT) |
| Domain | `study/domain/learn-policy.ts` (pure) |
| Application | `study/application/study-session.service.ts` |
| Infrastructure | `study/infrastructure/prisma-study-session.repository.ts` (optimistic version CAS; question + state in one transaction) |
| HTTP | `study/http/study.controller.ts` (`POST learn`, `GET sessions/:id`, `POST sessions/:id/next`, `POST sessions/:id/questions/:qid/answers`) |
| Wiring | `study/study.module.ts`, `app.module.ts`; `StudentModule` exports its content reader and question repository |
| Legacy isolation | `prisma-answer-session.repository.ts` `findByPublicId` / `findWithSubmission` add `studySessionId: null`; mappers exported for reuse |
| Config | optional `LEARN_ENABLED` (schema, loader, `.env.example`) |
| Gates | approved model/enums/table, chain 14 → 15 |

Concurrency design: no long row locks; `next` computes a plan, generates the question outside the
transaction, then atomically (a) compare-and-sets the state version and (b) inserts the question with its
unique position; a lost race retries and returns the winner's question. `answer` persists the submission
idempotently, completes the shared pipeline, then applies the position to the state with CAS (duplicates
ignored), so a crash at any step is repaired by replaying the same token.

Constitution: I ✅ (thin orchestration over existing modules), II ✅ (no evidence/mastery store; shared
pipeline), III ✅ (legacy contracts unchanged except the documented isolation filter), IV ✅, V ✅.
