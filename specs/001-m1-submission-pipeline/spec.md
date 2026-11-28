# Feature Specification: M1 — Behaviour-preserving SubmissionPipeline extraction

**Feature Branch**: `claude/quizlet-study-engine`
**Created**: 2026-11-28
**Status**: Approved scope (Product Owner, 2026-11-28)
**Input**: "Extract the existing submission pipeline without changing observable business behaviour" (M1 of the approved V2 roadmap; `independent-review-response/03` Part A).

## User Scenarios & Testing

### User Story 1 — Learner submits an answer exactly as today (Priority: P1)
A student answers a Today/assignment exercise; the result, evidence and mastery are
identical to the pre-refactor system.

**Independent Test**: full existing suite (`student-service.spec.ts`, `student-loop.e2e-spec.ts`,
`classroom-http.e2e-spec.ts`, `classroom.int-spec.ts`, `mcq-order.int-spec.ts`,
`student-integrity.int-spec.ts`) passes unchanged.

**Acceptance Scenarios**:
1. Given an open session, When the student submits with a new token, Then one submission,
   one `ANSWER_SUBMITTED` event (UUIDv5 of the session, `schemaVersion=1`,
   `metadata={outcome}`, `occurredAt=submission.createdAt`) and one link are stored, and
   mastery is derived under the advisory lock.
2. Given a stored submission, When the same token is replayed, Then the stored verdict is
   returned and only missing evidence/link/projection work is completed.
3. Given a stored submission, When a different token is sent, Then `AlreadyAnswered` is returned.

### User Story 2 — Future activities reuse one pipeline (Priority: P2)
Learn/Test (M4/M7) must complete submissions through the same code path instead of copying it.

**Independent Test**: unit tests exercise `SubmissionPipeline` directly with fakes.

### Edge Cases
- Failure after submission insert, after event append, after link, during derive → retry
  converges on one event (existing recovery contract).
- Same UUID with a conflicting payload → `StudentConflictError` (unchanged).

## Requirements

### Functional Requirements
- **FR-001**: Extract the append → link → derive suffix of `StudentService.ensureSubmissionComplete`
  into `SubmissionPipeline.complete(actorPublicId, session, submission, now)` with identical inputs,
  outputs, ordering and error mapping.
- **FR-002**: `answerEvidencePublicId` keeps its algorithm and remains importable from
  `student-service.ts`.
- **FR-003**: `StudentService` constructor signature and `StudentServiceDeps` are unchanged;
  the pipeline is composed from the existing `sessions`, `events` and `mastery` deps, so test
  doubles injected today still intercept the same calls.
- **FR-004**: No change to controllers, DTO projections, Prisma schema, migrations, event
  metadata, schema version, mastery rule, exercise mode/format defaults or completion readers.

### Key Entities
None new. Existing: `exercise_sessions`, `answer_submissions`, `learning_events`, `mastery_projections`.

## Success Criteria
- **SC-001**: API unit 831/831, Web 131/131, integration 74/74 (0 skipped) — identical counts to M0, plus the new pipeline tests.
- **SC-002**: `git diff` touches no file under `prisma/`, `learning-events/domain/`, `mastery/domain/`, controllers or web.
- **SC-003**: format/lint/typecheck/build/secret-scan exit 0.

## Assumptions
- Out of scope: evidence v2, cross-version recovery (M2a), migrations, performance work (M5).
