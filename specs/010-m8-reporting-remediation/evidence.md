# M8 evidence (2026-11-28, isolated PostgreSQL 17.11)

Raw logs and screenshots: `XueXiHanyu-M0-evidence/m8/` (outside the repo).

| Check | M7 | M8 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 966/966 | **969/969** (+3 `lesson-report.spec.ts`) |
| Web unit | 141/141 | **143/143** (+2 `lesson-report.spec.tsx`) |
| Integration | 108/108 (18 suites) | **112/112 (19 suites), 0 skipped** (+4 `lesson-report.int-spec.ts`) |
| Real-browser harness | 8/8 | **11/11** (+3 M8) |

## PG17 observations
- **Roster scoping:** a student of another class who studied the same lesson is absent from students
  and from the matrix. Another teacher, an unpublished unassigned lesson, or a random id → 404.
- **Report content:**
  - Learn: `1/1` completed;
  - mastery: one Learn session puts all 3 items in LEARNING under rule v2;
  - the Test student's latest score is `0/3` with accuracy 0;
  - per item: 3 attempts / 2 correct / Test 0% (1), flagged weak by the struggling rule.
- **Query count:** the same for a roster of 2 and of 8, and ≤ 15.
- **Targeted review:**
  - a focus id outside the lesson → 400; focus on LESSON → 400;
  - a bulk LEARN with 1 focus item gives a Learn session of 1 item, COMPLETED;
  - a TEST with focus and questionCount 10 gives exactly 1 question, on the focus item.
- **Student progress:** 3 items, Learn completed 1, Test `1/2 = 50%`. Another student sees none of
  it. A student without course access → 404.

## Browser (Chrome headless, real API)
- **Teacher (1280 px):** Giao bài → Lớp M6 → Báo cáo bài học → course/unit/lesson.
  - The student row shows "1/1 hoàn thành" and "Gần nhất 1/2 · Cao nhất 50%".
  - The item answered wrongly in the Test is flagged "Cần ôn" and pre-checked.
  - "Giao ôn tập Learn (1 mục) cho cả lớp" → "Đã giao ôn tập Learn 1 mục cho 1 học viên." The
    assignment is stored with cycle 2 and `focusItemIds`.
- **Student (390 px):**
  - "Lần giao 2" → Learn on 1 item → "Đã thuộc 1/1 mục" (session snapshot = 1 item);
  - "Tiến độ bài học" shows the mastery labels, "Đã hoàn thành 2 phiên Learn" and "Đúng 1/2 (50%)".
- No console errors for either page.
- Screenshots: `09-teacher-report.png`, `10-student-progress.png`.
- One UI fix was made during verification: row headers inherited the uppercase table-header style,
  which made pinyin and Vietnamese hard to read. They are now regular bold cells.

## Limitations
- The weak thresholds are fixed constants (documented in the UI).
- The roster is capped at 200 (existing bound).
- No export.
