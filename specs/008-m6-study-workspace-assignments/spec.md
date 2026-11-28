# Feature Specification: M6 — Study Workspace UI and activity-specific assignments

**Branch** `claude/quizlet-study-engine` · **Created** 2026-11-28 · **Status** approved scope
(research `independent-review-response/06`; PO: activity- and cycle-aware uniqueness = option (b);
legacy completion semantics preserved; all UI in Vietnamese)

## User scenarios
- **US1 (P1) Teacher assigns Learn.** A teacher assigns a lesson as "Học thích ứng (Learn)" to one
  student or to the whole class. They can also re-assign it as a new round (cycle 2, 3, …).
- **US2 (P1) Student learns from the assignment.** The student opens "Bài được giao" and presses
  "Bắt đầu Learn". They then answer recognition questions (multiple choice) and typed-recall questions
  until every item is learned. The assignment then shows "Đã hoàn thành · 2/2 mục đã thuộc".
- **US3 (P1) Legacy unchanged.** Existing lesson assignments complete exactly as before.

## Requirements
- FR-001 Migration 17: enum `AssignmentActivityKind` (LESSON/LEARN/TEST), columns `activity_kind`
  (default LESSON), `cycle` (default 1) and `activity_config`. The CHECK constraint enforces cycle ≥ 1
  and LESSON ⇒ cycle 1. UNIQUE becomes (class, student, lesson, activity_kind, cycle); the old
  unique index is dropped. No data is changed.
- FR-002 Completion per assignment (`study/infrastructure/assignment-completion.reader.ts`):
  - LESSON = `readLessonCompletions` (unchanged).
  - LEARN = a COMPLETED LEARN session linked to the assignment.
  - TEST = a FINALIZED TEST session (score added in M7).
  The reader is used by the student list, the teacher list and the teacher overview.
- FR-003 Teacher API:
  - `activity` (LESSON default | LEARN) and `repeat` on create.
  - `POST /teacher/classes/:id/assignments/bulk` (roster or enrolled subset; already-assigned
    students are skipped).
  - TEST is refused until M7. LEARN is refused while `LEARN_ENABLED` is off.
- FR-004 Student API: `POST /student/study/learn {lessonId, assignmentId?}` accepts only the student's
  own LEARN assignment for that lesson, while still enrolled and the lesson is published. Anything
  else is a uniform 404. Free study and each assignment resume separate sessions.
- FR-005 Concurrent starts converge on ONE active session (transaction advisory lock). This is a
  regression found by the browser harness: React StrictMode double-starts.
- FR-006 Web (Vietnamese):
  - `LearnSession` screen with progress, MCQ / typing, feedback (always shown for the last answer
    too) and end states;
  - assignment list with activity, cycle and completion;
  - teacher form "Hoạt động" select plus "Giao lại thành lần mới".

## Out of scope
- Test (M7).
- Reporting and remediation (M8).
- A free-study Learn entry outside assignments.
