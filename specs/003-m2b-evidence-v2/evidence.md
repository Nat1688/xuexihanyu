# M2b evidence

Isolated PostgreSQL 17.11, 2026-11-28. Raw logs: `Documents/XueXiHanyu-M0-evidence/m2b/`.

| Check | M2a | M2b |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 850/850 | **870/870** (+19 `evidence-v2.spec.ts`, +1 vocabulary case) |
| Web unit | 131/131 | 131/131 |
| Integration | 77/77 | **79/79 (12 suites), 0 skipped** (+2: v2 write read by completion/mastery; v2 writer adopts v1) |

Approved contract-test changes: `learning-event-vocabulary.spec.ts` (2 now supported; 3 and '2' rejected),
`learning-event-metadata.spec.ts` (allow-list + context/activity/studySessionRef). `scripts/secret-scan.cjs`
allowlists the new synthetic-fixture test. Default configuration writes the byte-identical v1 payload
(golden unit test). Production remains unconfigured (v1).
