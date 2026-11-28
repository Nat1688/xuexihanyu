# M2c evidence
Isolated PostgreSQL 17.11, 2026-11-28 (logs: `Documents/XueXiHanyu-M0-evidence/m2c/`).

| Check | M2b | M2c |
|---|---|---|
| format/lint/typecheck/build/secret-scan, `prisma validate` | PASS | PASS |
| API unit | 870/870 | **876/876** (+6 schema gate) |
| Web unit | 131/131 | 131/131 |
| Integration | 79/79 (12) | **83/83 (13 suites), 0 skipped** (+4 retention) |

Migration ordering vs deferred `20261126100000_dictionary_internal_sources` verified in both orders on
disposable databases (see plan.md). The deferred file and the DICT-IMPORT worktree were not modified.
Contract gate updated: `classroom.int-spec.ts` approved chain 12 → 13 migrations.
