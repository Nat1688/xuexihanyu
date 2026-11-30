# Checklist — M9

- [x] Full automated suite green on fresh databases (incl. test:integration)
- [x] All browser harnesses run; differences vs production baseline = none (pre-existing failures identical)
- [x] Upgrade rehearsal from the production schema with production-shaped data: no data change, legacy completion parity
- [x] Release boots with default flags; Learn/Test unreachable; evidence v1 and mastery v1 unchanged
- [x] Per-actor replay tool for the mastery switch/rollback, verified both directions
- [x] Handoff with enablement sequence, rollback per step, limitations and PO decisions
- [ ] Push / PR / staging deploy / production — awaiting PO authorization
