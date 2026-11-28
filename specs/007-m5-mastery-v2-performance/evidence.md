# M5 evidence (2026-11-28, isolated PostgreSQL 17.11, same workstation as M0)

Raw logs: `XueXiHanyu-M0-evidence/m5/` (outside the repo).

## Regression
| Check | M4 | M5 |
|---|---|---|
| format/lint/typecheck/build/secret-scan | PASS | PASS |
| API unit | 895/895 | **948/948** (+15×3 vectors, +6 invariants/policy, +1 shadow; 1 call-signature assertion updated for O2) |
| Web unit | 133/133 | 133/133 |
| Integration | 90/90 (15 suites) | **96/96 (16 suites), 0 skipped** (+6 `mastery-m5.int-spec.ts`; the rollback test now injects its failure into `replaceMany`) |

## Rule v2 vectors (V1–V15)
- Under the research harness parameters (UTC day, demotion per vector), all 15 vectors equal the
  verified reference.
- The v1 column is the real CP-04 reducer.
- Under the production constants (+07:00, demotion OFF):
  - V14 → MASTERED (`v2_vn`);
  - V9 → MASTERED, because demotion is off;
  - every other vector is unchanged.
- I1 was also checked on 200 random pure-legacy histories: they are byte-identical to v1 apart from
  `ruleVersion`.

## Benchmark (same generator as M0: 300 items, 70% correct, 180 days, 7 runs)
| N events | M0 queries/derive | M0 p50 | M5 per-submission (O2) queries | p50 v1 / v2 | M5 full refold (O1+O4) queries | p50 v1 / v2 |
|---|---|---|---|---|---|---|
| 100 | 1,005 | 403 ms | **11** | 5.0 / 4.4 ms | 109 | 83 / 71 ms |
| 1,000 | 5,105 | 1,885 ms | **11** | 10.1 / 6.7 ms | 309 | 228 / 283 ms |
| 5,000 | 17,105 | 5,187 ms | **11** | 4.9 / 4.4 ms | 309 | 307 / 274 ms |
| 10,000 | 32,105 | 9,151 ms | **11** | 4.6 / 4.4 ms | 309 | 357 / 336 ms |

- Full refold = I + 9 queries.
- Concurrency, 30 learners × 1,000 events, default pool:
  - M0: **15/30 failed** (`maxWait`).
  - M5 per-submission path: **30/30 OK**; v1 p95 120 ms (wall 121 ms), v2 p95 41 ms.
  - M5 full refold: 30/30 OK, p95 2.3 s.
- v2 versus v1 cost on the same data: within noise, and inside the ≤ 20% acceptance bound.
- Plan §6 targets: queries ≤ 20 and constant in N ✅; p95 well below 300/500 ms ✅; 0 timeouts ✅.
- End-to-end HTTP latency (buildPool) was not measured here; it is part of M9 staging.

## Shadow evaluation (read-only, synthetic only)
| Dataset | Events | Pairs | Pure-LEGACY pairs | LEGACY differences (must be 0) | Changed pairs | v1 MASTERED → lower | …without any recall evidence |
|---|---|---|---|---|---|---|---|
| `clp_bench_m5` (legacy, M0 shape) | 46,100 | 10,000 | 10,000 | **0** | 0 | 0 | 0 |
| `clp_shadow_m5` (60 learners: legacy, v2 Today, Learn sessions + Tests) | 13,600 | 2,367 | 791 | **0** | 655 | 406 | 14 |

- Mixed-data transitions: MASTERED→FAMILIAR 401, MASTERED→LEARNING 5, FAMILIAR→LEARNING 98.
- ΔdueAt in days: 0: 239, −1: 100, −6: 313, −7: 3.
- Runtime 0.34 s / 0.86 s.
- Production data was **not** used.

## Findings / limitations
- `rebuild()` still clears the table outside the actor lock (an explicit offline command). Version
  switches must use per-actor `replay`, which is now locked.
- `prisma migrate diff` against `clp_test` shows drift that predates M5 and was not introduced by it:
  - index ordering on `dictionary_entries` and `dictionary_senses`;
  - the `updated_at` default on `teacher_notes` and `teaching_classes`.
  There is no drift on `learning_events`.
- Thresholds remain pedagogical assumptions (approved by the PO). No teacher validation yet.
