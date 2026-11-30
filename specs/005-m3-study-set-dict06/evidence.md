# M3 evidence (2026-11-28, isolated PostgreSQL 17.11)

| Check | M2c | M3 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 876/876 | **883/883** (+7 `dictionary-study-set.spec.ts`) |
| Web unit | 131/131 | **133/133** (+2 `dictionary-picker.spec.tsx`) |
| Integration | 83/83 (13 suites) | **85/85 (14 suites), 0 skipped** (+2 `dictionary-study-set.int-spec.ts`) |

## Browser harness
12 synthetic-API harnesses (`apps/web/test/*-browser.cjs`), system Chrome via Playwright 1.65.1 installed
outside the repository. Run on a pristine detached worktree of `37a5a4a` and on this branch with the same
runner (`Documents/XueXiHanyu-M0-tools/run-browser-harness.sh`; logs in
`Documents/XueXiHanyu-M0-evidence/browser/`).

| Harness | 37a5a4a | M3 |
|---|---|---|
| credential, cultural, flashcards, mcq-order, typed-recall | PASS | PASS |
| ink-interface, lesson-import, student-dashboard, teacher, teacher-dashboard, vi01 | FAIL | FAIL — identical first failure (pre-existing harness drift vs the current UI, e.g. unexpected `/teacher/overview`, missing navigation label) |
| learning-tools | flaky (AN2 download-event timeout reproduced on the pristine baseline) | flaky (same) |

Conclusion: no browser regression introduced by M3. The 3 `*-realstack.cjs` harnesses (full stack) and a
browser harness for the new picker remain for M9 staging; the picker is covered by static-markup and API tests.
