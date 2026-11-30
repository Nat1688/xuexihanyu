# Feature Specification: M2c — Historical-retention safeguards

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope (V2 roadmap M2c; `independent-review-response/08` §A)

## User Scenarios & Testing
### US1 — Assessment history cannot be erased by deleting content or accounts (P1)
Deleting a learner, lesson (or its course/unit), learning item, or a question snapshot that has a graded
answer is refused by PostgreSQL; the history stays intact. Unused content can still be removed.

## Requirements
- FR-001 `exercise_sessions.{actor,lesson,learning_item}` and `answer_submissions.exercise_session` become
  `ON DELETE RESTRICT` (schema + migration `20261128100000_m2c_history_retention`).
- FR-002 Non-destructive migration (drop/re-add 4 constraints only).
- FR-003 Ordered after, and compatible with, the DEFERRED `20261126100000_dictionary_internal_sources`
  in both application orders; the deferred migration is not shipped, copied into the repo or modified.
- FR-004 Retention policy: archive (DRAFT/unpublish) instead of hard delete; any future delete feature or
  account anonymisation requires its own approved contract.

## Success Criteria
SC-001 schema gate + PG17 retention tests pass; SC-002 full regression green; SC-003 both migration
orders verified on disposable databases.
