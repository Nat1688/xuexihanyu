/**
 * M2b — versioned evidence metadata behind configuration.
 *
 * Pins: v1 payload/contract unchanged by default; v2 only when configured;
 * per-version metadata validation; deterministic v2 payload from the question
 * snapshot; mastery rule v1 reads only `outcome` (v2 metadata cannot change it).
 */
import { ConfigError, loadServerConfig } from '../../src/config/config.loader';
import {
  LearningEventMetadataError,
  makeLearningEvent,
  type StoredLearningEvent,
} from '../../src/modules/learning-events/domain';
import { type MasteryService } from '../../src/modules/mastery/application/mastery-service';
import {
  type AnswerSessionRecord,
  type AnswerSubmissionRecord,
} from '../../src/modules/student/application/student-ports';
import {
  SubmissionPipeline,
  submissionEvidenceMetadata,
} from '../../src/modules/student/application/submission-pipeline';
import { evidenceSchemaVersionFrom } from '../../src/modules/student/student.module';
import {
  FakeLearningEventRepository,
  makeLearningEventService,
} from '../support/fake-learning-event-repository';
import { makeMasteryService } from '../support/fake-mastery';
import { SYNTHETIC_SERVER_CONFIG } from '../support/factories';

const ACTOR = '22222222-2222-4222-8222-222222222222';
const SESSION = '11111111-1111-4111-8111-111111111111';
const STUDY = '55555555-5555-4555-8555-555555555555';
const AT = new Date('2026-11-28T08:59:30.000Z');

const base = {
  publicId: 'b952293a-7650-53e5-b76b-ebe5d840abe1',
  type: 'ANSWER_SUBMITTED' as const,
  actorPublicId: ACTOR,
  occurredAt: AT,
  learningItemPublicId: '44444444-4444-4444-8444-444444444444',
  exerciseRef: SESSION,
};

describe('M2b per-version metadata contract', () => {
  it('new events still default to schemaVersion 1', () => {
    expect(makeLearningEvent({ ...base, metadata: { outcome: 'correct' } }).schemaVersion).toBe(1);
  });

  it.each(['context', 'activity', 'studySessionRef'])('v1 refuses the v2-only key %s', (key) => {
    expect(() =>
      makeLearningEvent({ ...base, metadata: { outcome: 'correct', [key]: 'PRACTICE' } }),
    ).toThrow(LearningEventMetadataError);
  });

  it('v2 answer evidence requires outcome, format, mode and context', () => {
    const ok = makeLearningEvent({
      ...base,
      schemaVersion: 2,
      metadata: { outcome: 'correct', format: 'TYPING', mode: 'VI_TO_ZH', context: 'PRACTICE' },
    });
    expect(ok.schemaVersion).toBe(2);
    for (const missing of ['outcome', 'format', 'mode', 'context']) {
      const metadata: Record<string, string> = {
        outcome: 'correct',
        format: 'TYPING',
        mode: 'VI_TO_ZH',
        context: 'PRACTICE',
      };
      delete metadata[missing];
      expect(() => makeLearningEvent({ ...base, schemaVersion: 2, metadata })).toThrow(
        LearningEventMetadataError,
      );
    }
  });

  it.each([
    ['outcome', 'maybe'],
    ['format', 'MATCHING'],
    ['mode', 'AUDIO_TO_ZH'],
    ['context', 'GAME'],
    ['activity', 'MATCH'],
    ['studySessionRef', 'not-a-uuid'],
  ])('v2 refuses %s=%s', (key, value) => {
    const metadata: Record<string, string> = {
      outcome: 'correct',
      format: 'TYPING',
      mode: 'VI_TO_ZH',
      context: 'ASSESSMENT',
      [key]: value,
    };
    expect(() => makeLearningEvent({ ...base, schemaVersion: 2, metadata })).toThrow(
      LearningEventMetadataError,
    );
  });

  it('v2 accepts optional activity and studySessionRef', () => {
    const event = makeLearningEvent({
      ...base,
      schemaVersion: 2,
      metadata: {
        outcome: 'incorrect',
        format: 'MULTIPLE_CHOICE',
        mode: 'ZH_TO_VI',
        context: 'ASSESSMENT',
        activity: 'TEST',
        studySessionRef: STUDY,
      },
    });
    expect(event.metadata).toMatchObject({ activity: 'TEST', studySessionRef: STUDY });
  });
});

describe('M2b configuration switch', () => {
  const env = (extra: Record<string, string>) => ({ ...SYNTHETIC_SERVER_CONFIG, ...extra });

  it('EVIDENCE_SCHEMA_VERSION is optional and defaults to v1 writes', () => {
    const config = loadServerConfig(env({}));
    expect(config.EVIDENCE_SCHEMA_VERSION).toBeUndefined();
    expect(evidenceSchemaVersionFrom(config)).toBe(1);
    expect(evidenceSchemaVersionFrom(undefined)).toBe(1);
  });

  it('accepts "2" and rejects anything else', () => {
    expect(evidenceSchemaVersionFrom(loadServerConfig(env({ EVIDENCE_SCHEMA_VERSION: '2' })))).toBe(
      2,
    );
    expect(evidenceSchemaVersionFrom(loadServerConfig(env({ EVIDENCE_SCHEMA_VERSION: '1' })))).toBe(
      1,
    );
    expect(() => loadServerConfig(env({ EVIDENCE_SCHEMA_VERSION: '3' }))).toThrow(ConfigError);
  });
});

describe('M2b SubmissionPipeline payloads', () => {
  const session: AnswerSessionRecord = {
    publicId: SESSION,
    actorPublicId: ACTOR,
    lessonPublicId: '33333333-3333-4333-8333-333333333333',
    learningItemPublicId: base.learningItemPublicId,
    mode: 'VI_TO_ZH',
    format: 'TYPING',
    prompt: 'xin chào',
    options: null,
    answerKey: '你好',
    expiresAt: new Date('2026-11-28T10:00:00.000Z'),
    createdAt: new Date('2026-11-28T08:58:00.000Z'),
  };
  const submission: AnswerSubmissionRecord = {
    submissionToken: 'm2b-synthetic-token',
    submittedAnswer: '你好',
    correct: true,
    feedback: 'CORRECT',
    expected: '你好',
    received: '你好',
    learningEventPublicId: null,
    createdAt: AT,
  };

  function pipeline(version?: 1 | 2) {
    const repo = new FakeLearningEventRepository();
    const p = new SubmissionPipeline({
      sessions: { linkEvent: async () => undefined },
      events: makeLearningEventService(repo),
      mastery: { deriveForActor: async () => [] } as unknown as MasteryService,
      ...(version ? { evidenceSchemaVersion: version } : {}),
    });
    return { p, repo };
  }

  it('default (unconfigured) keeps the exact CP-05 v1 payload', async () => {
    const { p, repo } = pipeline();
    await p.complete(ACTOR, session, submission, AT);
    expect(repo.snapshot()[0]).toMatchObject({
      schemaVersion: 1,
      metadata: { outcome: 'correct' },
    });
    expect(Object.keys(repo.snapshot()[0].metadata)).toEqual(['outcome']);
  });

  it('v2 writes deterministic format/mode/context from the question snapshot', async () => {
    const { p, repo } = pipeline(2);
    await p.complete(ACTOR, session, submission, AT);
    expect(repo.snapshot()[0]).toMatchObject({
      schemaVersion: 2,
      metadata: { outcome: 'correct', format: 'TYPING', mode: 'VI_TO_ZH', context: 'PRACTICE' },
    });
  });

  it('v2 carries an explicit study-session context when provided', async () => {
    const { p, repo } = pipeline(2);
    await p.complete(ACTOR, session, submission, AT, {
      context: 'ASSESSMENT',
      activity: 'TEST',
      studySessionRef: STUDY,
    });
    expect(repo.snapshot()[0].metadata).toEqual({
      outcome: 'correct',
      format: 'TYPING',
      mode: 'VI_TO_ZH',
      context: 'ASSESSMENT',
      activity: 'TEST',
      studySessionRef: STUDY,
    });
  });

  it('the metadata builder is a pure function (identical on every retry)', () => {
    const a = submissionEvidenceMetadata(2, session, 'incorrect');
    const b = submissionEvidenceMetadata(2, session, 'incorrect');
    expect(a).toEqual(b);
    expect(submissionEvidenceMetadata(1, session, 'incorrect')).toEqual({ outcome: 'incorrect' });
  });
});

describe('M2b mastery rule v1 is unaffected by v2 metadata', () => {
  function ev(i: number, version: 1 | 2, outcome: string): StoredLearningEvent {
    return Object.freeze({
      publicId: `e-${i}`,
      type: 'ANSWER_SUBMITTED',
      schemaVersion: version,
      actorPublicId: ACTOR,
      refs: Object.freeze({ learningItemPublicId: 'item-1', exerciseRef: `s-${i}` }),
      occurredAt: new Date(AT.getTime() + i * 60_000),
      metadata: Object.freeze(
        version === 1
          ? { outcome }
          : { outcome, format: 'MULTIPLE_CHOICE', mode: 'ZH_TO_VI', context: 'PRACTICE' },
      ),
      createdAt: AT,
    }) as StoredLearningEvent;
  }
  const seq = ['correct', 'incorrect', 'correct', 'correct', 'correct', 'correct'];

  it('v1 and v2 histories with the same outcomes derive the identical projection', async () => {
    const v1 = makeMasteryService(seq.map((o, i) => ev(i, 1, o)));
    const v2 = makeMasteryService(seq.map((o, i) => ev(i, 2, o)));
    const [a] = await v1.service.deriveForActor(ACTOR, AT);
    const [b] = await v2.service.deriveForActor(ACTOR, AT);
    expect({ ...b, lastEventPublicId: null }).toEqual({ ...a, lastEventPublicId: null });
    expect(a.state).toBe('MASTERED');
  });
});
