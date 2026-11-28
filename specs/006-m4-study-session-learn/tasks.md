# Tasks / contract: M4

**Security**: STUDENT role, CSRF, owner-scoped queries, uniform 404, answer keys never returned before
grading, feature flag default OFF. **Migration**: additive (two nullable columns, one table, two enums).

- [x] T001 schema + migration; gates (models, enums, tables, chain 15)
- [x] T002 pure Learn policy + 10 unit tests
- [x] T003 repository (CAS, atomic issue), service, controller, module, config flag
- [x] T004 legacy-endpoint isolation filter
- [x] T005 PG17 integration (5): full completion + ladder + evidence v2 context, concurrency/idempotency,
      legacy/cross-actor isolation, 24 h expiry, course-access refusal; gate unit tests (2)
- [x] T006 full regression, evidence, commit
