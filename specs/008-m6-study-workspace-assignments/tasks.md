# Tasks / contract: M6

**Security**:
- Teacher class visibility and enrollment checks are unchanged.
- Bulk targets must be enrolled (uniform not-found otherwise).
- Students reach only their own LEARN assignment (uniform 404).
- CSRF on every mutation.
- LEARN is gated by `LEARN_ENABLED` on both teacher and student paths.

**Migration**: additive columns plus a unique-index swap; no data change; existing rows become LESSON/1.

- [x] T001 Schema + migration 17 + CHECK; gates (enum, chain 17)
- [x] T002 Per-assignment completion reader; three consumers switched
- [x] T003 Teacher activity/repeat/bulk + LEARN gate
- [x] T004 Student Learn from assignment; separate resume; advisory-lock start
- [x] T005 Web Learn screen, assignment list, teacher form (Vietnamese)
- [x] T006 Tests:
  - PG17 contract suite (6 tests: uniqueness, completion incl. legacy equality, separate resume,
    concurrent start, authorization, bulk);
  - web unit tests (4);
  - real-browser harness (5 steps)
- [x] T007 Full regression, evidence, commit
