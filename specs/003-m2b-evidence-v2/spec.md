# Feature Specification: M2b — Evidence v2 metadata behind configuration

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope (V2 roadmap M2b; `independent-review-response/03` B3.5–B3.6)

## User Scenarios & Testing
### US1 — Operators can enable richer evidence without changing behaviour (P1)
With `EVIDENCE_SCHEMA_VERSION` unset (production default) every answer still writes the exact CP-05 v1
payload. With `EVIDENCE_SCHEMA_VERSION=2` answers write schemaVersion 2 with `format`, `mode` and `context`
taken deterministically from the immutable question snapshot, so retries reproduce the same payload.
### US2 — Later activities attach their context (P2)
Learn/Test pass `{context, activity, studySessionRef}` to the shared pipeline (consumed in M4/M7).
### Edge cases
v1 event carrying a v2-only key → refused; v2 answer missing/invalid key → refused; mixed-version
deployment: a v2 writer adopts an existing v1 event unchanged (M2a policy).

## Requirements
- FR-001 `SUPPORTED_SCHEMA_VERSIONS=[1,2]`, `CURRENT_SCHEMA_VERSION=1` (default write stays v1).
- FR-002 Allow-list adds v2-only keys `context`, `activity`, `studySessionRef`; v1 refuses them.
- FR-003 v2 `ANSWER_SUBMITTED` requires `outcome∈{correct,incorrect}`, `format∈{MULTIPLE_CHOICE,TYPING}`,
  `mode∈{ZH_TO_VI,VI_TO_ZH,ZH_TO_PINYIN,PINYIN_TO_ZH}`, `context∈{PRACTICE,ASSESSMENT}`; optional
  `activity∈{TODAY,ASSIGNMENT,LEARN,TEST}`, `studySessionRef` UUID.
- FR-004 Optional config `EVIDENCE_SCHEMA_VERSION ∈ {'1','2'}`; StudentModule maps it to the pipeline.
- FR-005 Mastery rule v1, completion and teacher readers keep reading only `metadata.outcome`.
- FR-006 No migration (metadata is JSONB; schema_version is an existing column).

## Success Criteria
SC-001 all prior suites pass with only the two approved contract tests updated; SC-002 new unit + PG17
integration tests pass; SC-003 default configuration produces byte-identical v1 events (golden test).

## Assumptions
`activity` is not derivable for existing exercise sessions (Today vs assignment share one session type),
so v2 Today/assignment evidence omits it; study sessions will set it.
