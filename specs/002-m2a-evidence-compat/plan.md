# Implementation Plan: M2a

Two-phase evidence rollout, phase 1: **read/adopt compatible, still write v1.**

| File | Change |
|---|---|
| `learning-events/application/learning-event-repository.ts` | port gains read-only `findByPublicId` |
| `learning-events/application/learning-event-service.ts` | `findByPublicId` (null for empty/non-string) |
| `learning-events/infrastructure/prisma-learning-event.repository.ts` | `findUnique` by public id, UUID guard |
| `student/application/submission-pipeline.ts` | `isCompatibleSubmissionEvidence`; adopt-on-conflict |
| tests | pipeline unit (adopt / rollback-direction / 6 mismatch cases / predicate), `evidence-compat.int-spec.ts` (PG17: adopt, 10× concurrent, mismatch), fake repo `findByPublicId`+`seed`, two existing doubles gain the new read method |

Constitution check: II ✅ (evidence never rewritten; adoption only links), III ✅ (strict repository and v1
writes unchanged; only a previously-permanent 409 on a compatible core becomes recoverable), IV ✅.

Design decision: `SUPPORTED_SCHEMA_VERSIONS` stays `[1]` because reading never validated the version and
adoption needs no v2 writes; the CP-03 test asserting v2 is rejected stays valid until M2b's approved change.
