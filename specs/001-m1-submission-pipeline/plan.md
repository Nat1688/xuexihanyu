# Implementation Plan: M1 — SubmissionPipeline extraction

**Branch**: `claude/quizlet-study-engine` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

## Summary
Move the durable submission suffix (event append with deterministic UUIDv5 → link → per-actor
mastery derive) out of the private `StudentService.ensureSubmissionComplete` into a reusable
`SubmissionPipeline` class, composed by `StudentService` from its existing dependencies.
Pure refactor; zero observable change.

## Technical Context
- **Language**: TypeScript 5 / Node ≥ 20, NestJS, Prisma 5, PostgreSQL 17, Jest.
- **Touched**: `apps/api/src/modules/student/application/student-service.ts`,
  new `apps/api/src/modules/student/application/submission-pipeline.ts`,
  new `apps/api/test/protected/submission-pipeline.spec.ts`.
- **Not touched**: Prisma schema/migrations, controllers, web, learning-events/mastery domain.
- **Performance**: identical call sequence (no extra queries).

## Constitution Check
| Principle | Status |
|---|---|
| I. No parallel infrastructure | ✅ one pipeline, same services |
| II. Evidence immutable / mastery derived | ✅ unchanged append-only path, same lock |
| III. Behaviour preservation | ✅ refactor only; same deps, same order, same error mapping |
| IV. Regression safety | ✅ M0 suites must pass unchanged |
| V. Authorization | ✅ ownership checks stay in StudentService before the pipeline |

## Design
```ts
export interface SubmissionPipelineDeps {
  readonly sessions: Pick<AnswerSessionRepository, 'linkEvent'>;
  readonly events: LearningEventService;
  readonly mastery: MasteryService;
}
export class SubmissionPipeline {
  complete(actorPublicId, session, submission, now): Promise<AnswerSubmissionRecord>;
}
```
- `answerEvidencePublicId` moves to `submission-pipeline.ts` and is re-exported from
  `student-service.ts` (existing import sites keep working).
- `StudentService` builds `new SubmissionPipeline({ sessions, events, mastery })` from its
  deps in the constructor; test doubles passed through `StudentServiceDeps` therefore still
  intercept append/link/derive.
- Error mapping (`LearningEventConflictError` → `StudentConflictError`) moves verbatim.

## Project Structure
```text
specs/001-m1-submission-pipeline/{spec.md, plan.md, tasks.md, checklists/requirements.md, evidence.md}
apps/api/src/modules/student/application/submission-pipeline.ts   (new)
apps/api/src/modules/student/application/student-service.ts       (delegate)
apps/api/test/protected/submission-pipeline.spec.ts               (new)
```

## Complexity Tracking
None.
