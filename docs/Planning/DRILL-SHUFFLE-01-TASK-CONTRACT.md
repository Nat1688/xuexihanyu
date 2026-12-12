# DRILL-SHUFFLE-01 — Spread listen/choice answer positions in Quyển 1–5

Checkpoint: HANNGU-01 static textbook page (`/han-ngu/`).

## Objective
The LESSON-RICH-07 review found that listen/choice drills nearly always put the correct option first, so learners can guess without reading (Quyển 5: 70 of 78 at index 0). Quyển 6 was fixed in LESSON-RICH-07. Apply the same deterministic rotation to Quyển 1–5.

## In scope
- `apps/web/public/han-ngu/index.html`, the `<script id="books" type="application/json">` data, books[0..4] only.
- For each lesson, k counts its `listen`/`choice` drills from 0 in drill order. The correct option moves to position `(lesson.n + k) % len(o)`; the other options keep their relative order; `a` is set to the new position.
- A regression test in `apps/web/test/home-hub.spec.tsx`: in every book, no single position holds more than 60% of listen/choice answers.

## Out of scope
- Option text, drill order, drill count, any other drill type or lesson field, Quyển 6 (books[5]).
- Renderer/JS changes (no runtime shuffling), backend, schema, API, media, production DB.
- Deploy: needs separate Owner approval.

## Acceptance
- Every listen/choice drill keeps the same option set and the same correct option text; all other JSON is identical; JSON stays compact (`separators=(',', ':')`, `ensure_ascii=False`).
- Answer-position share per book ≤ 60% (result: max 49%).
- `npm test -w @clp/web` passes; independent read-only review finds no CRITICAL/HIGH issue.

## Security / data / migration
None. Static content only; no student data, no schema or migration.
