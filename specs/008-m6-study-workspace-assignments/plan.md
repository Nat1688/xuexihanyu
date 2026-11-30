# Plan: M6

| Area | Files |
|---|---|
| Schema | `LessonAssignment.activityKind/cycle/activityConfig`, enum, migration `20261128140000_m6_assignment_activity` |
| Completion | `study/infrastructure/assignment-completion.reader.ts`; consumers: `classrooms/classroom.repository.ts`, `teacher/infrastructure/teacher-assignment.repository.ts`, `teacher/infrastructure/teacher-class.repository.ts` |
| Teacher | `teacher-ports.ts` (optional activity/cycle, `maxCycle`), `teacher-service.ts` (`assignOne`, `bulkAssign`, validation, LEARN gate), `teacher.controller.ts` (bulk route, projection), `teacher.module.ts` (flag) |
| Study | `prisma-study-session.repository.ts` (assignment link, `findAssignmentForStudent`, `resumeOrCreate` with advisory lock), `study-session.service.ts`, `study.controller.ts` |
| Seed | `scripts/seed/db-seed-demo.cjs` (new compound unique key; LESSON, cycle 1) |
| Web | `api/study.ts`, `api/teacher.ts`, `api/classrooms.ts`, `study/LearnSession.tsx`, `study/learn-errors.ts`, `study/study.css`, `classrooms/StudentWorkspace.tsx`, `teacher/TeacherForms.tsx` |
| Harness | `apps/web/test/learn-realstack.cjs` (real API + Vite + Chrome, fresh DB on the isolated cluster) |

Compatibility:
- A LESSON assignment is always cycle 1, and its exists check is unchanged. So the CP-06
  "already assigned" (409) semantics and completion are byte-for-byte the same.
- The old web body for LESSON is unchanged (unit-tested).
