# Tasks / contract: M2a

**Objective** cross-version recovery for deterministic answer evidence. **In scope** FR-001..004, tests,
docs, PROJECT_STATE. **Out of scope** v2 writes/metadata (M2b), migrations, mastery changes, UI.
**Allowed files** learning-events application/infrastructure, `student/application/submission-pipeline.ts`,
tests under `apps/api/test/{protected,db,support}`, `specs/002-*`, `PROJECT_STATE.md`.
**Security/migration** none; read-only query by public id; fail-closed on mismatch.

- [x] T001 Port/service/Prisma `findByPublicId`
- [x] T002 Compatibility predicate + adoption in pipeline
- [x] T003 Unit tests (pipeline, fakes; existing doubles extended with the new read method — assertions unchanged)
- [x] T004 Integration `evidence-compat.int-spec.ts` on isolated PG17
- [x] T005 Full regression vs M1; evidence; commit
