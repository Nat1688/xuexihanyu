# Feature Specification: M2a — Backward-compatible evidence reading and cross-version recovery

**Branch**: `claude/quizlet-study-engine` | **Created**: 2026-11-28 | **Status**: Approved scope (V2 roadmap M2a; `independent-review-response/03` Part B)

## User Scenarios & Testing

### User Story 1 — A stuck submission recovers across application versions (P1)
A submission was stored and its deterministic answer event appended by one application version, but the
process stopped before linking. After another version is deployed (or rolled back), the learner's retry or
explicit recovery completes the result instead of failing with a permanent 409.

**Acceptance Scenarios**
1. Given an unlinked submission whose deterministic event exists with a different `schemaVersion` and extra
   metadata but the same evidence core, When recovery runs, Then the stored event is adopted unchanged,
   linked, mastery is derived and the result is `COMPLETE`.
2. Given the same but the stored outcome/actor/item/exercise/instant/type differs, Then recovery still fails
   with `StudentConflictError` and nothing is linked.
3. Given 10 concurrent recoveries, Then exactly one event exists and all return `COMPLETE`.

### Edge Cases
Legacy v1 event adopted by a later version (rollback direction); non-UUID lookup returns `null`.

## Requirements
- **FR-001** Read-only `findByPublicId` on the learning-event port/service/Prisma repository (no mutation path).
- **FR-002** `isCompatibleSubmissionEvidence` compares only the evidence core: type `ANSWER_SUBMITTED`, actor,
  lesson, learning item, exercise ref, original `occurredAt`, `metadata.outcome`. Ignores `schemaVersion` and
  extra metadata.
- **FR-003** The pipeline consults it ONLY after a `LearningEventConflictError` on its deterministic id.
- **FR-004** Unchanged: repository `isSameAppend` strictness, `SUPPORTED_SCHEMA_VERSIONS = [1]`,
  `CURRENT_SCHEMA_VERSION = 1`, metadata allow-list, API contracts, mastery rule v1. Writing v2 is M2b.

## Success Criteria
- SC-001 All M1 suites pass; new unit + integration tests pass; integration 0 skipped.
- SC-002 No migration; no change to `prisma/`, controllers, web, mastery domain.
