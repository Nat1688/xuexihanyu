/**
 * SubmissionPipeline (M1) — the single durable suffix shared by every graded
 * answer: deterministic CP-03 evidence append → submission/evidence link →
 * CP-04 per-actor re-derivation.
 *
 * Extracted verbatim from `StudentService.ensureSubmissionComplete` (CP-05) so
 * later activities (Learn/Test) complete submissions through ONE code path
 * instead of copying it. Behaviour is unchanged:
 *
 *   - The evidence public id is a UUIDv5 of the answer session, so concurrent
 *     retries converge on one append through CP-03's unique public-id
 *     constraint.
 *   - The ORIGINAL submission timestamp and the STORED verdict are used on
 *     every retry, keeping the append payload stable.
 *   - An already-linked submission skips the append and only re-derives.
 *   - A stored event that conflicts with this payload surfaces as
 *     `StudentConflictError`; every other failure propagates unchanged so the
 *     same token or explicit recovery can safely retry the missing suffix.
 *
 * Authorization, ownership, expiry and grading stay with the caller; this class
 * only completes an already-persisted submission.
 */
import { createHash } from 'node:crypto';
import { type LearningEventService } from '../../learning-events/application/learning-event-service';
import { LearningEventConflictError, type StoredLearningEvent } from '../../learning-events/domain';
import { type MasteryService } from '../../mastery/application/mastery-service';
import { StudentConflictError } from '../domain';
import {
  type AnswerSessionRecord,
  type AnswerSessionRepository,
  type AnswerSubmissionRecord,
} from './student-ports';

/** Stable UUIDv5 evidence id for one answer session (retry/concurrency key). */
export function answerEvidencePublicId(sessionPublicId: string): string {
  const namespace = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
  const digest = createHash('sha1')
    .update(namespace)
    .update(`xuexihanyu:answer-submitted:${sessionPublicId}`, 'utf8')
    .digest()
    .subarray(0, 16);
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20,
  )}-${hex.slice(20)}`;
}

/** The evidence identity a submission's deterministic event must carry. */
export interface SubmissionEvidenceCore {
  readonly actorPublicId: string;
  readonly occurredAt: Date;
  readonly lessonPublicId: string;
  readonly learningItemPublicId: string;
  readonly exerciseRef: string;
  readonly outcome: 'correct' | 'incorrect';
}

/**
 * M2a compatibility predicate for an ALREADY-STORED deterministic answer event.
 *
 * Compares only the evidence core (type, actor, lesson, item, exercise ref,
 * original instant and graded outcome). `schemaVersion` and any additional
 * allow-listed metadata keys are deliberately ignored so a retry under a
 * different application version adopts the original event unchanged instead of
 * failing forever. Pure.
 */
export function isCompatibleSubmissionEvidence(
  existing: StoredLearningEvent,
  expected: SubmissionEvidenceCore,
): boolean {
  return (
    existing.type === 'ANSWER_SUBMITTED' &&
    existing.actorPublicId === expected.actorPublicId &&
    existing.occurredAt.getTime() === expected.occurredAt.getTime() &&
    (existing.refs.lessonPublicId ?? null) === expected.lessonPublicId &&
    (existing.refs.learningItemPublicId ?? null) === expected.learningItemPublicId &&
    (existing.refs.exerciseRef ?? null) === expected.exerciseRef &&
    existing.metadata.outcome === expected.outcome
  );
}

/** Collaborators the pipeline needs (a subset of the student-surface deps). */
export interface SubmissionPipelineDeps {
  readonly sessions: Pick<AnswerSessionRepository, 'linkEvent'>;
  readonly events: LearningEventService;
  readonly mastery: MasteryService;
  /**
   * M2b: evidence payload version to WRITE (default 1). Selected by the
   * `EVIDENCE_SCHEMA_VERSION` configuration; v1 keeps the CP-05 payload exactly.
   */
  readonly evidenceSchemaVersion?: 1 | 2;
}

/** M2b: optional evidence context for v2 payloads (study sessions set it). */
export interface SubmissionEvidenceContext {
  readonly context: 'PRACTICE' | 'ASSESSMENT';
  readonly activity?: 'TODAY' | 'ASSIGNMENT' | 'LEARN' | 'TEST';
  readonly studySessionRef?: string;
}

/**
 * The deterministic metadata for one submission. v1 is exactly `{ outcome }`.
 * v2 adds the answer format and mode from the immutable question snapshot and
 * the evidence context (default PRACTICE), so every retry reproduces it.
 */
export function submissionEvidenceMetadata(
  version: 1 | 2,
  session: Pick<AnswerSessionRecord, 'format' | 'mode'>,
  outcome: 'correct' | 'incorrect',
  context?: SubmissionEvidenceContext,
): Record<string, string> {
  if (version === 1) return { outcome };
  return {
    outcome,
    format: session.format,
    mode: session.mode,
    context: context?.context ?? 'PRACTICE',
    ...(context?.activity ? { activity: context.activity } : {}),
    ...(context?.studySessionRef ? { studySessionRef: context.studySessionRef } : {}),
  };
}

export class SubmissionPipeline {
  constructor(private readonly deps: SubmissionPipelineDeps) {}

  /**
   * Complete the durable submission -> evidence -> projection pipeline for an
   * already-stored submission. Returns the submission with its evidence link.
   */
  async complete(
    actorPublicId: string,
    session: AnswerSessionRecord,
    submission: AnswerSubmissionRecord,
    now: Date,
    evidenceContext?: SubmissionEvidenceContext,
  ): Promise<AnswerSubmissionRecord> {
    let completed = submission;
    if (!submission.learningEventPublicId) {
      const publicId = answerEvidencePublicId(session.publicId);
      const outcome = submission.correct ? 'correct' : 'incorrect';
      const schemaVersion = this.deps.evidenceSchemaVersion ?? 1;
      let event: { readonly publicId: string };
      try {
        event = await this.deps.events.record({
          publicId,
          type: 'ANSWER_SUBMITTED',
          schemaVersion,
          actorPublicId,
          occurredAt: submission.createdAt,
          lessonPublicId: session.lessonPublicId,
          learningItemPublicId: session.learningItemPublicId,
          exerciseRef: session.publicId,
          metadata: submissionEvidenceMetadata(schemaVersion, session, outcome, evidenceContext),
        });
      } catch (error) {
        if (!(error instanceof LearningEventConflictError)) throw error;
        // M2a cross-version recovery: the deterministic event may already exist
        // with a different schemaVersion/extra metadata written by another
        // application version. Adopt it (never rewrite it) when its evidence
        // CORE matches; any core mismatch is still a genuine conflict.
        // A failed lookup keeps the pre-M2a outcome (a safe conflict), so error
        // semantics never degrade from 409 to an unexpected failure.
        let existing: StoredLearningEvent | null = null;
        try {
          existing = await this.deps.events.findByPublicId(publicId);
        } catch {
          existing = null;
        }
        if (
          !existing ||
          !isCompatibleSubmissionEvidence(existing, {
            actorPublicId,
            occurredAt: submission.createdAt,
            lessonPublicId: session.lessonPublicId,
            learningItemPublicId: session.learningItemPublicId,
            exerciseRef: session.publicId,
            outcome,
          })
        ) {
          throw new StudentConflictError('Stored learning evidence conflicts with this result');
        }
        event = existing;
      }
      await this.deps.sessions.linkEvent(
        session.publicId,
        submission.submissionToken,
        event.publicId,
      );
      completed = { ...submission, learningEventPublicId: event.publicId };
    }

    // O2 (M5): only this answer's item can change; it is re-folded from its
    // complete ordered history under the actor lock (late evidence stays exact).
    await this.deps.mastery.deriveForActor(actorPublicId, now, {
      learningItemPublicIds: [session.learningItemPublicId],
    });
    return completed;
  }
}
