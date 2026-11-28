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
import { LearningEventConflictError } from '../../learning-events/domain';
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

/** Collaborators the pipeline needs (a subset of the student-surface deps). */
export interface SubmissionPipelineDeps {
  readonly sessions: Pick<AnswerSessionRepository, 'linkEvent'>;
  readonly events: LearningEventService;
  readonly mastery: MasteryService;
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
  ): Promise<AnswerSubmissionRecord> {
    let completed = submission;
    if (!submission.learningEventPublicId) {
      let event;
      try {
        event = await this.deps.events.record({
          publicId: answerEvidencePublicId(session.publicId),
          type: 'ANSWER_SUBMITTED',
          actorPublicId,
          occurredAt: submission.createdAt,
          lessonPublicId: session.lessonPublicId,
          learningItemPublicId: session.learningItemPublicId,
          exerciseRef: session.publicId,
          metadata: { outcome: submission.correct ? 'correct' : 'incorrect' },
        });
      } catch (error) {
        if (error instanceof LearningEventConflictError) {
          throw new StudentConflictError('Stored learning evidence conflicts with this result');
        }
        throw error;
      }
      await this.deps.sessions.linkEvent(
        session.publicId,
        submission.submissionToken,
        event.publicId,
      );
      completed = { ...submission, learningEventPublicId: event.publicId };
    }

    await this.deps.mastery.deriveForActor(actorPublicId, now);
    return completed;
  }
}
