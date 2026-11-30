/**
 * Rule-version dispatch (M5).
 *
 * The single place that maps a supported rule version to its pure reducer, so
 * the service, replay and the shadow evaluator can never disagree about which
 * reduction a version means.
 */
import {
  deriveProjection,
  type MasteryEvidenceEvent,
  type MasteryProjection,
} from './mastery-projection';
import { deriveProjectionV2, type RuleV2EvidenceEvent } from './mastery-rule-v2';
import { validateRuleVersion } from './mastery-rule-version';

export function deriveProjectionForRule(
  ruleVersion: number,
  actorPublicId: string,
  learningItemPublicId: string,
  orderedEvents: readonly MasteryEvidenceEvent[],
  recomputedAt: Date,
): MasteryProjection {
  const version = validateRuleVersion(ruleVersion);
  if (version === 2) {
    return deriveProjectionV2(
      actorPublicId,
      learningItemPublicId,
      orderedEvents as readonly RuleV2EvidenceEvent[],
      recomputedAt,
    );
  }
  return deriveProjection(actorPublicId, learningItemPublicId, orderedEvents, recomputedAt, 1);
}
