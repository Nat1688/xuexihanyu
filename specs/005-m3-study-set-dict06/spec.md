# Feature Specification: M3 — Study Set (Lesson) and minimal DICT06

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope (V2 `independent-review-response/07`)

## User Scenarios & Testing

### US1 — Teacher builds a study set from the dictionary (P1)
In the lesson editor ("Thêm từ từ điển") a teacher searches the dictionary, ticks Vietnamese senses and adds
them. Each becomes a frozen VOCABULARY learning item of the lesson (Chinese, pinyin, Vietnamese meaning), with
provenance pinned to the entry revision the teacher saw. The lesson is then assigned with the existing Teacher
API (no second assignment system).

### US2 — Reuse and history preservation (P1)
Adding the same sense+revision again reuses the teacher's existing item identity (shared mastery across
lessons); later dictionary edits never change items, answer keys or issued question snapshots; a new entry
revision materializes a new item. Provenance and items cannot be deleted while referenced (RESTRICT).

### Edge cases
Hidden/unpublished/rights-unconfirmed senses → 404; stale entry revision or lesson revision → 409; empty
Vietnamese → 400; more than 50 selections or more than 100 lesson items → 400; non-author teacher → 403; unsaved
local edits → the UI asks to save first.

## Requirements
- FR-001 Lesson remains the Study Set; "thư viện bộ từ" = a teacher's own Course/Unit (no new set entity).
- FR-002 `learning_item_sources` (one row per item; entry, entry revision, sense, creator; all RESTRICT).
- FR-003 `POST /content/lessons/:id/dictionary-items {revision, senses:[{entryId,senseId,entryRevision}]}`
  (TEACHER/ADMIN, CSRF) → lesson document + `added` / `skipped`.
- FR-004 Dictionary data is read only through the dictionary module's existing learner-visibility predicate
  (`DictionarySenseSource` port, `DictionarySenseSourceAdapter`).
- FR-005 Composition + provenance in ONE transaction reusing `saveComposition` (row lock, optimistic revision).
- FR-006 Vietnamese UI; Chinese content unchanged.

## Out of scope
`teacher_vocabulary_sets`, DICT05 notebook, splitting senses into accepted answers (M7), dictionary changes.
