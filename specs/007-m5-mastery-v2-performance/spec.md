# Feature Specification: M5 — Mastery rule v2, derive performance, shadow evaluation

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope
(research `review-v2/mastery-v2-evidence/01-rule-specification.md`, `independent-review-response/04`,
`review-v2/performance-baseline-plan/01`; PO parameters)

## User scenarios
- **US1 (P1) Anti-inflation mastery.** A learner can no longer reach MASTERED from four MCQ answers
  or from one Learn session. Mastery needs ≥ 2 typed-recall credits on ≥ 2 learning days
  (Asia/Ho_Chi_Minh). Legacy history is graded exactly as before (I1).
- **US2 (P1) Fast, reliable submission.** Each graded answer re-derives mastery in a constant number of
  queries, independent of how many answers the learner has. A class of 30 submitting together must
  not hit transaction timeouts.
- **US3 (P2) Safe switch and rollback.** The operator can compare v1 and v2 offline (shadow, read-only),
  switch with `MASTERY_RULE_VERSION=2` plus per-actor replay, and roll back the same way.

## Requirements
- FR-001 Pure reducer `mastery-rule-v2.ts`. The approved constants are frozen: familiar 2, mastered 4,
  recall credits 2, distinct days 2, assessment spacing 20 h, demotion OFF, day +07:00. Credit units are
  per `studySessionRef`. LEGACY = schemaVersion 1. The review schedule is unchanged.
- FR-002 `SUPPORTED_RULE_VERSIONS=[1,2]`, default 1, selected by optional `MASTERY_RULE_VERSION`. The v1
  reducer refuses any other version label.
- FR-003 O1: batched reference resolution, one `findMany` per reference kind.
- FR-004 O2: item-scoped refold of the answered item from its complete ordered history, under the actor
  lock. Never a timestamp cursor. Index `learning_events(actor_id, learning_item_id, occurred_at, id)`.
- FR-005 O4: batched key resolution for projection writes.
- FR-006 `replay` runs under the actor advisory lock (rollback path).
- FR-007 The shadow evaluator is pure and in-memory, with a read-only operator script. It refuses
  non-local targets without explicit staging confirmation, and the report contains counts only.

## Out of scope
- Enabling v2 in production.
- Running shadow on production data.
- Demotion.
- Per-competency state.
- The global `rebuild()` lock (it remains an explicit offline command; see the evidence notes).
