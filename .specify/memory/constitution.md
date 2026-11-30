# XueXiHanyu (Chinese Learning Platform) Constitution

Derived from `AGENTS.md` (binding) and the Product Owner–approved V2 architecture
(`artifacts/research/quizlet-integration-20261128/independent-review-response/`, outside the repo).
`AGENTS.md` wins on any conflict.

## Core Principles

### I. Modular monolith, no parallel infrastructure
NestJS modular monolith + PostgreSQL. No microservices, brokers, vector DBs, external AI,
second content system, second assignment system or second mastery engine.

### II. Evidence is immutable; mastery is derived
`learning_events` is append-only evidence (never updated or deleted). `mastery_projections`
is a replaceable, rule-versioned projection rebuilt only from evidence. Every graded answer
flows through one shared SubmissionPipeline (submission → deterministic UUIDv5 event → link →
derive under the per-actor advisory lock).

### III. Behaviour preservation first
Existing API contracts, submission-token semantics, deterministic evidence IDs, original
timestamps, conflict detection, idempotency, recovery, authorization, error semantics,
mastery rule v1 and legacy assignment completion are preserved unless a milestone contract
explicitly and approvedly changes them. Refactors never ship together with behaviour changes.

### IV. Test-first regression safety (non-negotiable)
Every milestone runs format, lint, typecheck, build, unit, integration (isolated PostgreSQL 17,
all disposable targets, zero skips) and is compared with the M0 baseline (API 831, Web 131,
integration 74 tests). Assertions are never weakened to pass.

### V. Server-side authorization and data protection
Ownership is server-derived; teacher access is scoped to owned classes and enrolled students;
answer keys never leave the server before submission/finalization; no secrets or student
data in the repository or logs.

## Constraints
- Baseline `37a5a4a1a512d6959d59af665614f19852a83faa`; branch `claude/quizlet-study-engine`.
- Migration `20261126100000_dictionary_internal_sources` (DICT-IMPORT) is DEFERRED: never
  apply, rename or modify it; new migrations must be ordered after it and compatible with it.
- Schema changes are additive, each with a migration and tests; no destructive migration
  without explicit approval. No production writes, migrations, deployments, activation or
  mastery rebuild.
- All user-facing UI text is Vietnamese; Chinese content stays in its original script.
- Deterministic, lightweight algorithms suitable for a low-resource Debian homelab.

## Development Workflow
Per milestone: Spec Kit spec → plan → tasks (bounded task contract with in/out of scope,
acceptance criteria, tests, migration/security implications) → implement → targeted tests →
full regression → evidence → PROJECT_STATE update → local commit. Stop only for genuine
blockers, destructive operations, out-of-scope changes or production operations.

## Governance
Amendments require Product Owner approval. Milestone contracts live in `specs/NNN-*/`.

**Version**: 1.0.0 | **Ratified**: 2026-11-28 | **Last Amended**: 2026-11-28
