# Plan: M5

| Area | Files |
|---|---|
| Domain | `mastery/domain/mastery-rule-v2.ts` (port of the verified research reference), `mastery-rules.ts` (single version dispatch), `mastery-projection.ts` (shared `buildDerivedProjection`; v1 refuses other labels), `mastery-rule-version.ts` ([1,2]) |
| Application | `mastery-service.ts` (`ruleVersion` dep, `DeriveOptions.learningItemPublicIds`, batched write, replay under lock), `mastery-event-reader.ts` (optional `listByActorItems`), `mastery-shadow.ts` |
| Infrastructure | `prisma-mastery-event.reader.ts` (O1 batch, O2 scoped read), `prisma-mastery-projection.repository.ts` (O4) |
| Wiring | `mastery.module.ts` (`masteryRuleVersionFrom(config)`), config `MASTERY_RULE_VERSION`, `.env.example` |
| Pipeline | `submission-pipeline.ts` derives only `[session.learningItemPublicId]` |
| Migration | `20261128130000_m5_learning_events_item_index` (additive index) |
| Operator tool | `scripts/mastery/mastery-shadow.cjs` |

Equivalence argument for O2: a projection is a function of ONE (actor, item) group. A submission
appends evidence only for its own item, so re-folding that group from its complete ordered history
writes the same row a full actor refold would. Late (historical) evidence is still folded in order.

Known trade-off: if a request appended an event and then failed before deriving, that item is
repaired by replaying the same answer token (the pipeline already repairs this), by the next answer
on the item, or by `replay`. Other items are not touched by a full refold any more.

Constitution: I ✅ (no new module), II ✅ (one projection table; evidence untouched), III ✅ (default rule
and payloads unchanged), IV ✅ (read-only shadow, local-only guard), V ✅ (tests and benchmarks).
