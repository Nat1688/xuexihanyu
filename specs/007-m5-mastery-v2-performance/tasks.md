# Tasks / contract: M5

**Security/data**:
- No event is written or modified.
- The projection table schema is unchanged (`rule_version` already exists).
- The migration only adds one index.
- Rule v2 stays off unless configured.
- The shadow tool is read-only and local by default.

- [x] T001 Encode the approved vectors (fixture = research vectors verbatim), then the reducer
- [x] T002 v2 reducer + dispatch + version policy; v1 label guard
- [x] T003 O1 batched refs, O2 scoped read + index migration, O4 batched writes
- [x] T004 Service: rule version, item-scoped derive, replay under lock; pipeline item scope
- [x] T005 Config flag + module wiring + `.env.example`
- [x] T006 Shadow evaluator + read-only operator script
- [x] T007 PG17 integration: O1 equality, O2 = full (v1 and v2, late evidence), constant query count,
      switch + rollback reproduces v1, index present; migration chain 16
- [x] T008 Benchmark repeat (same generator as M0), shadow on synthetic data, full regression
