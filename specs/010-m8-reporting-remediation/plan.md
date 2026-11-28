# Plan: M8

| Area | Files |
|---|---|
| Domain | `teacher/domain/lesson-report.ts` (pure aggregation, weak rule) |
| Data | `teacher/infrastructure/teacher-report.reader.ts` (GROUP BY evidence, projections, completion, finalized Tests; lesson item ids) |
| Service | `teacher-service.ts` (`lessonReport`, `withFocusItems`, `reports` dep), `teacher-ports.ts` (`LessonReportRepository`) |
| HTTP | `teacher.controller.ts` (report route; `focusItemIds` body) |
| Wiring | `teacher.module.ts`, `infrastructure/index.ts` |
| Focus items | `study/domain/test-policy.ts` (`parseFocusItemIds`, config key), `test-session.service.ts` and `study-session.service.ts` (filter eligible items) |
| Student progress | `study/application/lesson-progress.service.ts`, `prisma-study-session.repository.ts` (`lessonProgressData`), `study.controller.ts` route, `study.module.ts` |
| Web | `api/teacher.ts` (`LessonReport`, `lessonReport`, `focusItemIds`), `api/study.ts` (`progressApi`), `teacher/LessonReport.tsx`, `teacher/TeacherWorkspace.tsx`, `teacher/teacher.css`, `study/LessonProgress.tsx`, `classrooms/StudentWorkspace.tsx` |
| Harness | `learn-realstack.cjs` (+3 M8 steps) |

Privacy:
- The report shows logins and aggregates only for students on the caller's roster.
- Evidence from students of other classes is excluded by construction: the roster filter is applied
  in SQL.
