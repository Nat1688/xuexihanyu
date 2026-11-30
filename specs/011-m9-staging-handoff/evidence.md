# M9 evidence (2026-11-28, isolated PostgreSQL 17.11 on the workstation)

Raw logs: `XueXiHanyu-M0-evidence/m9/` (outside the repo).

## Automated suites (HEAD `61e746d` + M9 script)
| Check | Result |
|---|---|
| format:check / lint / typecheck / build / secret-scan | PASS |
| API unit | 969/969 |
| Web unit | 143/143 |
| Integration (fresh DBs, 4 targets) | 112/112, 19 suites, 0 skipped |

## Browser harnesses
| Harness | `37a5a4a` pristine | HEAD |
|---|---|---|
| 12 synthetic-API harnesses | 5–6 pass, 6 fail (`learning-tools` flaky) | 6 pass, the same 6 fail |
| `core-realstack` (CORE-01) | FAIL at "teacher creates course… through GUI" | identical failure |
| `lc03b-realstack` (LC-03C, fresh cluster :55438) | FAIL waiting for `/availability` | identical failure |
| `pr01-realstack` (fresh cluster) | FAIL: 2 suites need targets the harness does not provide (44 tests pass) | identical (82 tests pass) |
| `pr01-realstack` with `PR01_REPRO_CONTENT=1` | FAIL at "content units contract HTTP 200" after 4 PASS | identical |
| `learn-realstack` (new, M6–M8) | — | **11/11 PASS** |

Pre-existing failures fail identically on the production baseline. No new failure was introduced.

## Upgrade rehearsal (`upgrade-rehearsal.cjs`, disposable `clp_demo_ds01`)
1. **Production schema:** 12 migrations applied from the pristine `37a5a4a` worktree.
2. **Production-shaped data**, written by the `37a5a4a` code itself: DS-01 seed, approved course
   admission, 16 Today submissions from 4 students (exercise sessions, submissions, v1 evidence, v1
   mastery).
3. **Snapshot:** 31 tables, 126 rows; completion of 6 legacy assignments.
4. **Upgrade:** `prisma migrate deploy` from HEAD applied the 6 new migrations in **1,188 ms** (18 in
   total).
5. **After the upgrade:**
   - 31/31 tables have identical checksums over their original columns;
   - every assignment is `LESSON`/1 with no config;
   - legacy exercise rows have no policy, draft or study link;
   - legacy completion through the M6 reader equals the 37a5a4a reader (6/6).
6. **Release boot with DEFAULT flags, HTTP smoke:**
   - Today 200, submit 200;
   - Learn 404, Test 404;
   - lesson progress 200, teacher report 200;
   - LEARN assignment while off → 400;
   - the new evidence is schemaVersion 1 `{outcome}` and mastery stays at rule 1.

## Mastery replay tool (on the upgraded DB)
- The dry run touches nothing (2 actors).
- `--apply` without confirmation exits 2.
- `--rule=2 --apply` gives 14 projections at rule 2 (0 failures, 28 ms).
- `--rule=1 --apply` reproduces the original v1 projection checksum exactly
  (`e7f43077156188c819dd41881eee8735`).

## Environment state after M9
- Only the three M0 clusters (55417/55437/55440) are listening.
- The LC-03C cluster (:55438) was stopped.
- Temporary harness directories remain for inspection; they are listed in the handoff (§5).
