# Plan: M2b
| File | Change |
|---|---|
| `learning-events/domain/evidence-version-policy.ts` (new) | per-version metadata contract |
| `learning-events/domain/{event-metadata,schema-version,learning-event,index}.ts` | 3 keys, `[1,2]`, enforce policy in `makeLearningEvent` |
| `student/application/submission-pipeline.ts` | `evidenceSchemaVersion` dep, `submissionEvidenceMetadata`, optional evidence context |
| `student/application/student-service.ts` | optional `evidenceSchemaVersion` dep (passed through the shared deps object) |
| `student/student.module.ts` | inject optional `SERVER_CONFIG`; `evidenceSchemaVersionFrom` |
| `config/config.{schema,loader}.ts`, `.env.example` | optional `EVIDENCE_SCHEMA_VERSION` (pattern of `LC03B_PREVIEW_ENABLED`) |
| tests | `evidence-v2.spec.ts` (19), `evidence-compat.int-spec.ts` (+2 PG17), two CP-03 contract tests updated deliberately |

Constitution: II ✅ (append-only; v2 never rewrites v1), III ✅ (default unchanged; behaviour change only
under explicit configuration), IV ✅. Two-phase rollout satisfied: M2a (adopt) shipped before M2b (write).
Rollback: unset the variable → v1 writes resume; existing v2 events stay readable (`[1,2]` kept).
