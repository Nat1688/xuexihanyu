# Tasks / contract: M2c
**In scope** FR-001..004. **Out of scope** archive UI, delete endpoints, anonymisation, lesson_assignments FK.
**Migration** additive constraint change; rollback = migration re-adding CASCADE (not shipped unless needed).
- [x] T001 schema + generated migration
- [x] T002 ordering/compatibility with deferred migration13 (both orders, disposable DBs)
- [x] T003 schema gate + PG17 retention tests; chain gate 12→13
- [x] T004 full regression, evidence, commit
