# Feature Specification: M9 — Staging regression, upgrade rehearsal, handoff

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope (roadmap M9:
"Staging, full regression including test:integration, operational acceptance, deploy approval request")

## Scope
- **Full automated regression** on fresh isolated PostgreSQL 17 databases.
- **Every browser harness**, compared against the production baseline `37a5a4a`.
- **Upgrade rehearsal** from the production schema with production-shaped data written by production
  code, then a flags-off boot and HTTP smoke of the release.
- **Operator tool** `scripts/mastery/mastery-replay.cjs`: per-actor replay under the advisory lock;
  dry run by default; double confirmation to write. This is the switch and rollback path required by
  the M5 specification, which had no operator command yet.
- **Handoff** (`docs/Review/QUIZLET-STUDY-ENGINE-HANDOFF.md`, Vietnamese):
  - milestones and migrations;
  - enablement sequence with rollback per step;
  - evidence and known limitations;
  - the decisions the PO must take.

## Out of scope (requires PO authorization)
- Pushing or opening a PR.
- Deploying to staging (homelab) or production.
- Shadow evaluation on a staging copy.
- Enabling any flag.
- Fixing the pre-existing failing harnesses.
