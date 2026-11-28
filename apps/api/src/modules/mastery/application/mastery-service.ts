/**
 * MasteryService (CP-04).
 *
 * The application entry point for deriving mastery/review state from immutable
 * CP-03 event evidence. It is DERIVE-ONLY: the service never writes or alters
 * learning events (it reads them through the read-only {@link MasteryEventReader}
 * port) and never reads the wall clock — the caller supplies `recomputedAt`.
 *
 * Three use-cases, all PURE-FUNCTION driven by the domain reducer:
 *
 *   - `deriveForActor(actorPublicId, recomputedAt)` — SAFE REFOLD: serialize
 *     derivation per actor, then fold every ordered event for each item and
 *     replace the row. Re-folding is required because delayed evidence retains
 *     its historical occurredAt and can arrive behind the stored cursor.
 *   - `replay(actorPublicId, recomputedAt)` — full re-derivation for one actor
 *     from ALL their ordered events, IGNORING the stored cursor (a rebuild
 *     scoped to one actor). Produces the same rows as an incremental pass.
 *   - `rebuild(recomputedAt)` — clear every derived row and re-derive from ALL
 *     events across all actors. The contract's replaceable/rebuildable path.
 *
 * All three produce identical projections for identical ordered evidence — the
 * "rebuild equals incremental" invariant, asserted by tests.
 *
 * There is NO: LLM/AI decision, random scheduling, manual direct state-update
 * endpoint, or event mutation. State is a deterministic function of evidence.
 */
import { orderEvents } from '../../learning-events/domain';
import { type StoredLearningEvent } from '../../learning-events/domain';
import {
  CURRENT_RULE_VERSION,
  deriveProjectionForRule,
  groupKeyedEvents,
  validateRuleVersion,
  type MasteryEvidenceEvent,
  type MasteryProjection,
} from '../domain';
import { type MasteryEventReader } from './mastery-event-reader';
import { type MasteryDerivationLock } from './mastery-derivation-lock';
import { type MasteryProjectionRepository } from './mastery-projection-repository';

export interface MasteryServiceDeps {
  readonly events: MasteryEventReader;
  readonly projections: MasteryProjectionRepository;
  /** Production supplies a PostgreSQL-backed cross-process actor lock. */
  readonly lock: MasteryDerivationLock;
  /**
   * M5: rule version projections are derived and written at. Absent = the
   * default ({@link CURRENT_RULE_VERSION}, i.e. 1). Selected by configuration.
   */
  readonly ruleVersion?: number;
}

/** M5 options for {@link MasteryService.deriveForActor}. */
export interface DeriveOptions {
  /**
   * Item-scoped refold (O2): re-fold ONLY these items, each from its complete
   * ordered evidence (never a timestamp cursor, so delayed evidence stays
   * correct). Absent = every item of the actor (the CP-04 behavior).
   */
  readonly learningItemPublicIds?: readonly string[];
}

export class MasteryService {
  private readonly ruleVersion: number;

  constructor(private readonly deps: MasteryServiceDeps) {
    this.ruleVersion = validateRuleVersion(deps.ruleVersion ?? CURRENT_RULE_VERSION);
  }

  /** The rule version this service derives at (exposed for audit/tests). */
  get activeRuleVersion(): number {
    return this.ruleVersion;
  }

  /**
   * Derive one actor under the configured cross-process lock. Each item is
   * re-folded from all ordered evidence so delayed historical events cannot be
   * skipped. Idempotent and deterministic. Read-only over events.
   */
  async deriveForActor(
    actorPublicId: string,
    recomputedAt: Date,
    options: DeriveOptions = {},
  ): Promise<MasteryProjection[]> {
    return this.deps.lock.runExclusive(actorPublicId, (resources) =>
      this.deriveForActorUnlocked(
        actorPublicId,
        recomputedAt,
        resources.events,
        resources.projections,
        options.learningItemPublicIds,
      ),
    );
  }

  private async deriveForActorUnlocked(
    actorPublicId: string,
    recomputedAt: Date,
    eventsReader: MasteryEventReader,
    projectionRepository: MasteryProjectionRepository,
    itemPublicIds?: readonly string[],
  ): Promise<MasteryProjection[]> {
    let raw: StoredLearningEvent[];
    if (itemPublicIds === undefined) {
      raw = await eventsReader.listByActor(actorPublicId);
    } else if (eventsReader.listByActorItems) {
      raw = await eventsReader.listByActorItems(actorPublicId, itemPublicIds);
    } else {
      const wanted = new Set(itemPublicIds);
      raw = (await eventsReader.listByActor(actorPublicId)).filter(
        (e) => !!e.refs.learningItemPublicId && wanted.has(e.refs.learningItemPublicId),
      );
    }
    const events = orderEvents(raw);
    const groups = groupKeyedEvents(asEvidence(events));

    const results: MasteryProjection[] = [];
    for (const group of groups.values()) {
      if (group.actorPublicId !== actorPublicId) continue;
      // Re-fold the complete ordered group. An event may be appended late with
      // its original historical occurredAt, so a timestamp cursor alone cannot
      // distinguish it from evidence already folded on an earlier pass.
      results.push(
        deriveProjectionForRule(
          this.ruleVersion,
          actorPublicId,
          group.learningItemPublicId,
          group.events,
          recomputedAt,
        ),
      );
    }
    // O4: one batched write (keys resolved once) instead of a round-trip set per item.
    await projectionRepository.replaceMany(results);
    return results;
  }

  /**
   * FULL re-derivation for one actor from ALL their ordered events, ignoring any
   * stored cursor. Replaces every projection for the actor. Used to prove
   * "rebuild scoped to an actor equals incremental".
   */
  async replay(actorPublicId: string, recomputedAt: Date): Promise<MasteryProjection[]> {
    // M5: replay runs under the same actor lock as deriveForActor, so a rule
    // version switch / rollback can never interleave with a live submission.
    return this.deps.lock.runExclusive(actorPublicId, async (resources) => {
      const events = orderEvents(await resources.events.listByActor(actorPublicId));
      const projections = this.deriveAll(asEvidence(events), recomputedAt);
      await resources.projections.replaceMany(projections);
      return projections;
    });
  }

  /**
   * REBUILD every derived projection: clear the projection store, re-derive
   * from ALL events across all actors, and replace. This is the explicit,
   * bounded reprocessing command the contract permits; it NEVER runs
   * implicitly and NEVER mutates events.
   */
  async rebuild(recomputedAt: Date): Promise<{ cleared: number; written: number }> {
    const cleared = await this.deps.projections.clear();
    const events = orderEvents(await this.deps.events.listAll());
    const projections = this.deriveAll(asEvidence(events), recomputedAt);
    const written = await this.deps.projections.replaceMany(projections);
    return { cleared, written };
  }

  /** Read one actor's derived projections (ordered by item). Read-only. */
  async listByActor(actorPublicId: string): Promise<MasteryProjection[]> {
    return this.deps.projections.listByActor(actorPublicId);
  }

  /** Read all derived projections (ordered by actor, item). Read-only. */
  async listAll(): Promise<MasteryProjection[]> {
    return this.deps.projections.listAll();
  }

  /**
   * Pure: derive projections for EVERY (actor, item) group from a fully ordered
   * event list. Shared by `replay` and `rebuild` so both are guaranteed to use
   * the identical reduction.
   */
  private deriveAll(
    events: readonly MasteryEvidenceEvent[],
    recomputedAt: Date,
  ): MasteryProjection[] {
    const groups = groupKeyedEvents(events);
    const out: MasteryProjection[] = [];
    for (const group of groups.values()) {
      out.push(
        deriveProjectionForRule(
          this.ruleVersion,
          group.actorPublicId,
          group.learningItemPublicId,
          group.events,
          recomputedAt,
        ),
      );
    }
    return out;
  }
}

/** View stored CP-03 events as mastery evidence (read-only; no field is written). */
function asEvidence(events: readonly StoredLearningEvent[]): MasteryEvidenceEvent[] {
  return events as readonly StoredLearningEvent[] as unknown as MasteryEvidenceEvent[];
}
