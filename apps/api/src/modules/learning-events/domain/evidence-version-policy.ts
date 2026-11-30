/**
 * M2b — schema-version–specific metadata policy.
 *
 * Schema version 1 (CP-03) keeps its original contract: the v2-only context keys
 * (`context`, `activity`, `studySessionRef`) are refused so a v1 event can never
 * silently carry v2 semantics.
 *
 * Schema version 2 ANSWER_SUBMITTED evidence MUST carry the graded `outcome`,
 * the answer `format`, the exercise `mode` and the evidence `context`, each from
 * a closed vocabulary; `activity` and `studySessionRef` are optional. The values
 * are deterministic projections of the immutable question snapshot, so retries
 * reproduce the identical payload. Other event types under v2 only obey the
 * generic allow-list.
 */
import { type EventMetadata } from './event-metadata';
import { LearningEventMetadataError } from './learning-event-errors';
import { type LearningEventType } from './learning-event-type';

export const V2_ONLY_METADATA_KEYS = ['context', 'activity', 'studySessionRef'] as const;
export const EVIDENCE_OUTCOMES = ['correct', 'incorrect'] as const;
export const EVIDENCE_FORMATS = ['MULTIPLE_CHOICE', 'TYPING'] as const;
export const EVIDENCE_MODES = ['ZH_TO_VI', 'VI_TO_ZH', 'ZH_TO_PINYIN', 'PINYIN_TO_ZH'] as const;
export const EVIDENCE_CONTEXTS = ['PRACTICE', 'ASSESSMENT'] as const;
export const EVIDENCE_ACTIVITIES = ['TODAY', 'ASSIGNMENT', 'LEARN', 'TEST'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireMember(
  metadata: EventMetadata,
  key: keyof EventMetadata,
  allowed: readonly string[],
  required: boolean,
): void {
  const value = metadata[key];
  if (value === undefined) {
    if (required)
      throw new LearningEventMetadataError(`field "${key}" is required for schemaVersion 2`);
    return;
  }
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new LearningEventMetadataError(`field "${key}" has an unsupported value`);
  }
}

/** Enforce the per-version metadata contract. Throws a typed, safe error. */
export function assertMetadataForVersion(
  schemaVersion: number,
  type: LearningEventType,
  metadata: EventMetadata,
): void {
  if (schemaVersion === 1) {
    for (const key of V2_ONLY_METADATA_KEYS) {
      if (metadata[key] !== undefined) {
        throw new LearningEventMetadataError(`field "${key}" requires schemaVersion 2`);
      }
    }
    return;
  }
  if (schemaVersion !== 2 || type !== 'ANSWER_SUBMITTED') return;
  requireMember(metadata, 'outcome', EVIDENCE_OUTCOMES, true);
  requireMember(metadata, 'format', EVIDENCE_FORMATS, true);
  requireMember(metadata, 'mode', EVIDENCE_MODES, true);
  requireMember(metadata, 'context', EVIDENCE_CONTEXTS, true);
  requireMember(metadata, 'activity', EVIDENCE_ACTIVITIES, false);
  const ref = metadata.studySessionRef;
  if (ref !== undefined && (typeof ref !== 'string' || !UUID.test(ref))) {
    throw new LearningEventMetadataError('field "studySessionRef" must be a public id');
  }
}
