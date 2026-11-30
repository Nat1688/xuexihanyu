# Feature Specification: M8 — Teacher reporting, targeted review, student progress

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope
(research `independent-review-response/09` M8 "class × item report; create review from weak items",
`06` §4.5 separate Learn / Test score / mastery; PO scope item 7)

## User scenarios
- **US1 (P1) Teacher sees how the class is doing on a lesson.** On the class page, "Báo cáo bài học"
  has a lesson picker. Once a lesson is picked, the report shows:
  - per student: mastery counts, answer accuracy, Learn completion, and latest/best Test score;
  - per item: accuracy, accuracy in Tests, how many students know it, and a "Cần ôn" (needs review)
    flag.
- **US2 (P1) Targeted review.** Weak items are pre-selected. "Giao ôn tập Learn" or "Giao kiểm tra
  lại" assigns a new round of Learn or Test for the whole class, restricted to exactly those items.
- **US3 (P2) Student progress.** From an assigned lesson, "Tiến độ bài học" shows the student's own
  mastery per item, completed Learn sessions and submitted Test scores.

## Requirements
- FR-001 `GET /teacher/classes/:classId/lessons/:lessonId/report` (TEACHER/ADMIN):
  - only for a readable class, and covering its roster only;
  - the lesson must be published or assigned in this class;
  - otherwise a uniform 404.
- FR-002 Pure aggregation (`teacher/domain/lesson-report.ts`). The weak rule is: ≥ 3 answers AND
  (accuracy < 70% OR at least half of the students who studied the item still NEW/LEARNING).
  Mastery, Learn, Test and accuracy stay separate.
- FR-003 Constant query count for the report: one GROUP BY over evidence, one projection read, the
  shared completion contract, and one read of finalized Tests.
- FR-004 `focusItemIds` on LEARN/TEST assignments (single and bulk):
  - validated as unique ids, 1–100, all belonging to the lesson;
  - refused for LESSON;
  - stored frozen in `activity_config`;
  - Learn and Test sessions built from the assignment contain only those items;
  - Test config accepts `focusItemIds`.
- FR-005 `GET /student/study/lessons/:lessonId/progress` (STUDENT):
  - own data only, and requires the same course access as studying the lesson (404 otherwise);
  - not feature-gated, because it reads existing evidence only.
- FR-006 Vietnamese UI: `LessonReportPanel` (teacher class page) and `LessonProgressView` (student
  assignments).

No migration and no new table.

## Out of scope
- Exports (CSV/PDF).
- Cross-lesson or course-level dashboards.
- Notifications.
- Teacher-editable weak thresholds.
- Per-competency mastery.
