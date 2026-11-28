/**
 * M1 — SubmissionPipeline regression contract.
 *
 * The pipeline is a behaviour-preserving extraction of
 * `StudentService.ensureSubmissionComplete` (CP-05). These tests pin the exact
 * evidence payload, ordering, link-skip, conflict mapping and failure
 * propagation so later milestones cannot drift silently.
 */
import { LearningEventService } from '../../src/modules/learning-events/application/learning-event-service';
import { LearningEventConflictError } from '../../src/modules/learning-events/domain';
import { type MasteryService } from '../../src/modules/mastery/application/mastery-service';
import {
  type AnswerSessionRecord,
  type AnswerSubmissionRecord,
} from '../../src/modules/student/application/student-ports';
import { answerEvidencePublicId as reexported } from '../../src/modules/student/application/student-service';
import {
  SubmissionPipeline,
  answerEvidencePublicId,
} from '../../src/modules/student/application/submission-pipeline';
import { StudentConflictError } from '../../src/modules/student/domain';
import {
  FakeLearningEventRepository,
  makeLearningEventService,
} from '../support/fake-learning-event-repository';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-11-28T09:00:00.000Z');
const SUBMITTED_AT = new Date('2026-11-28T08:59:30.000Z');

const session: AnswerSessionRecord = {
  publicId: SESSION_ID,
  actorPublicId: ACTOR,
  lessonPublicId: '33333333-3333-4333-8333-333333333333',
  learningItemPublicId: '44444444-4444-4444-8444-444444444444',
  mode: 'VI_TO_ZH',
  format: 'TYPING',
  prompt: 'xin chào',
  options: null,
  answerKey: '你好',
  expiresAt: new Date('2026-11-28T10:00:00.000Z'),
  createdAt: new Date('2026-11-28T08:58:00.000Z'),
};

function submission(overrides: Partial<AnswerSubmissionRecord> = {}): AnswerSubmissionRecord {
  return {
    submissionToken: 'token-0123456789abcdef',
    submittedAnswer: '你好',
    correct: true,
    feedback: 'CORRECT',
    expected: '你好',
    received: '你好',
    learningEventPublicId: null,
    createdAt: SUBMITTED_AT,
    ...overrides,
  };
}

function harness(
  opts: { events?: LearningEventService; linkFails?: boolean; deriveFails?: boolean } = {},
) {
  const calls: string[] = [];
  const repo = new FakeLearningEventRepository();
  const events = opts.events ?? makeLearningEventService(repo);
  const links: Array<[string, string, string]> = [];
  const derives: Array<[string, Date]> = [];
  const recording = {
    record: async (...args: Parameters<LearningEventService['record']>) => {
      calls.push('record');
      return events.record(...args);
    },
  } as LearningEventService;
  const sessions = {
    linkEvent: async (id: string, token: string, eventId: string) => {
      calls.push('link');
      if (opts.linkFails) throw new Error('simulated link failure');
      links.push([id, token, eventId]);
    },
  };
  const mastery = {
    deriveForActor: async (actor: string, at: Date) => {
      calls.push('derive');
      if (opts.deriveFails) throw new Error('simulated derive failure');
      derives.push([actor, at]);
      return [];
    },
  } as unknown as MasteryService;
  return {
    pipeline: new SubmissionPipeline({ sessions, events: recording, mastery }),
    repo,
    calls,
    links,
    derives,
  };
}

describe('M1 SubmissionPipeline (behaviour-preserving extraction)', () => {
  it('keeps the deterministic UUIDv5 evidence id (golden value) and the StudentService re-export', () => {
    expect(answerEvidencePublicId(SESSION_ID)).toBe('b952293a-7650-53e5-b76b-ebe5d840abe1');
    expect(reexported).toBe(answerEvidencePublicId);
  });

  it('appends exactly the CP-05 evidence payload, links it, then derives — in that order', async () => {
    const h = harness();
    const done = await h.pipeline.complete(ACTOR, session, submission(), NOW);

    const [event] = h.repo.snapshot();
    expect(h.repo.snapshot()).toHaveLength(1);
    expect(event).toMatchObject({
      publicId: 'b952293a-7650-53e5-b76b-ebe5d840abe1',
      type: 'ANSWER_SUBMITTED',
      schemaVersion: 1,
      actorPublicId: ACTOR,
      occurredAt: SUBMITTED_AT,
      metadata: { outcome: 'correct' },
    });
    expect(event.refs).toMatchObject({
      lessonPublicId: session.lessonPublicId,
      learningItemPublicId: session.learningItemPublicId,
      exerciseRef: SESSION_ID,
    });
    expect(h.calls).toEqual(['record', 'link', 'derive']);
    expect(h.links).toEqual([[SESSION_ID, 'token-0123456789abcdef', event.publicId]]);
    expect(h.derives).toEqual([[ACTOR, NOW]]);
    expect(done.learningEventPublicId).toBe(event.publicId);
  });

  it('records an incorrect verdict as outcome "incorrect" using the stored timestamp', async () => {
    const h = harness();
    await h.pipeline.complete(
      ACTOR,
      session,
      submission({ correct: false, feedback: 'INCORRECT' }),
      NOW,
    );
    expect(h.repo.snapshot()[0]).toMatchObject({
      metadata: { outcome: 'incorrect' },
      occurredAt: SUBMITTED_AT,
    });
  });

  it('skips append and link for an already-linked submission but still derives', async () => {
    const h = harness();
    const linked = submission({ learningEventPublicId: 'b952293a-7650-53e5-b76b-ebe5d840abe1' });
    const done = await h.pipeline.complete(ACTOR, session, linked, NOW);
    expect(h.calls).toEqual(['derive']);
    expect(h.repo.snapshot()).toHaveLength(0);
    expect(done).toBe(linked);
  });

  it('is idempotent across retries: one event for repeated completion of the same submission', async () => {
    const h = harness();
    await h.pipeline.complete(ACTOR, session, submission(), NOW);
    await h.pipeline.complete(ACTOR, session, submission(), NOW);
    expect(h.repo.snapshot()).toHaveLength(1);
    expect(h.repo.appendCount).toBe(1);
  });

  it('maps a stored conflicting event to StudentConflictError without linking or deriving', async () => {
    const conflicting = {
      record: async () => {
        throw new LearningEventConflictError();
      },
    } as unknown as LearningEventService;
    const h = harness({ events: conflicting });
    await expect(h.pipeline.complete(ACTOR, session, submission(), NOW)).rejects.toBeInstanceOf(
      StudentConflictError,
    );
    expect(h.calls).toEqual(['record']);
  });

  it('propagates other append failures unchanged (no link, no derive)', async () => {
    const failing = {
      record: async () => {
        throw new Error('simulated append failure');
      },
    } as unknown as LearningEventService;
    const h = harness({ events: failing });
    await expect(h.pipeline.complete(ACTOR, session, submission(), NOW)).rejects.toThrow(
      'simulated append failure',
    );
    expect(h.calls).toEqual(['record']);
  });

  it('propagates a link failure after the event exists (retry path recovers it)', async () => {
    const h = harness({ linkFails: true });
    await expect(h.pipeline.complete(ACTOR, session, submission(), NOW)).rejects.toThrow(
      'simulated link failure',
    );
    expect(h.calls).toEqual(['record', 'link']);
    expect(h.repo.snapshot()).toHaveLength(1);
  });

  it('propagates a derive failure after evidence and link are durable', async () => {
    const h = harness({ deriveFails: true });
    await expect(h.pipeline.complete(ACTOR, session, submission(), NOW)).rejects.toThrow(
      'simulated derive failure',
    );
    expect(h.calls).toEqual(['record', 'link', 'derive']);
    expect(h.links).toHaveLength(1);
  });
});
