/**
 * M4 — Prisma persistence for study sessions and their questions.
 *
 * Concurrency: every state transition is an optimistic compare-and-set on
 * `study_sessions.version`; a question is created in the SAME transaction as the
 * state update that issues it, and `UNIQUE(study_session_id, position)` makes a
 * concurrent duplicate issuance impossible. Callers retry on `StudyVersionConflict`.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../foundation/prisma.service';
import {
  SESSION_SELECT,
  SUBMISSION_SELECT,
  toSessionRecord,
  toSubmissionRecord,
} from '../../student/infrastructure/prisma-answer-session.repository';
import {
  type AnswerSessionRecord,
  type AnswerSubmissionRecord,
  type NewAnswerSession,
} from '../../student/application/student-ports';

export type StudyKind = 'LEARN' | 'TEST';
export type StudyStatus = 'ACTIVE' | 'FINALIZING' | 'FINALIZED' | 'COMPLETED' | 'ABANDONED';

export interface StudySessionRecord {
  readonly publicId: string;
  readonly actorPublicId: string;
  readonly lessonPublicId: string;
  readonly kind: StudyKind;
  readonly status: StudyStatus;
  readonly config: Prisma.JsonValue;
  readonly itemSnapshot: readonly string[];
  readonly seed: string;
  readonly state: Prisma.JsonValue;
  readonly version: number;
  readonly expiresAt: Date;
  readonly completedAt: Date | null;
  readonly createdAt: Date;
}

export interface StudyQuestion {
  readonly question: AnswerSessionRecord;
  readonly position: number;
  readonly submission: AnswerSubmissionRecord | null;
}

/** Thrown when an optimistic state transition lost a race (caller re-reads). */
export class StudyVersionConflict extends Error {
  constructor() {
    super('study session changed concurrently');
    this.name = 'StudyVersionConflict';
  }
}

const STUDY_SELECT = {
  publicId: true,
  kind: true,
  status: true,
  config: true,
  itemSnapshot: true,
  seed: true,
  state: true,
  version: true,
  expiresAt: true,
  completedAt: true,
  createdAt: true,
  actor: { select: { publicId: true } },
  lesson: { select: { publicId: true } },
} satisfies Prisma.StudySessionSelect;

type StudyRow = Prisma.StudySessionGetPayload<{ select: typeof STUDY_SELECT }>;

function toRecord(row: StudyRow): StudySessionRecord {
  const snapshot = Array.isArray(row.itemSnapshot)
    ? row.itemSnapshot.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    publicId: row.publicId,
    actorPublicId: row.actor.publicId,
    lessonPublicId: row.lesson.publicId,
    kind: row.kind,
    status: row.status,
    config: row.config,
    itemSnapshot: snapshot,
    seed: row.seed,
    state: row.state,
    version: row.version,
    expiresAt: row.expiresAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
  };
}

const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class PrismaStudySessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findActive(
    actorPublicId: string,
    lessonPublicId: string,
    kind: StudyKind,
    now: Date,
  ): Promise<StudySessionRecord | null> {
    const row = await this.prisma.studySession.findFirst({
      where: {
        actor: { publicId: actorPublicId },
        lesson: { publicId: lessonPublicId },
        kind,
        status: 'ACTIVE',
        expiresAt: { gt: now },
      },
      orderBy: [{ createdAt: 'desc' }, { publicId: 'asc' }],
      select: STUDY_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  async create(input: {
    publicId: string;
    actorPublicId: string;
    lessonPublicId: string;
    kind: StudyKind;
    config: Prisma.InputJsonValue;
    itemSnapshot: readonly string[];
    seed: string;
    state: Prisma.InputJsonValue;
    expiresAt: Date;
  }): Promise<StudySessionRecord> {
    const [actor, lesson] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { publicId: input.actorPublicId },
        select: { id: true },
      }),
      this.prisma.lesson.findUniqueOrThrow({
        where: { publicId: input.lessonPublicId },
        select: { id: true },
      }),
    ]);
    const row = await this.prisma.studySession.create({
      data: {
        publicId: input.publicId,
        actorId: actor.id,
        lessonId: lesson.id,
        kind: input.kind,
        config: input.config,
        itemSnapshot: [...input.itemSnapshot],
        seed: input.seed,
        state: input.state,
        expiresAt: input.expiresAt,
      },
      select: STUDY_SELECT,
    });
    return toRecord(row);
  }

  /** Owner-scoped read; another learner's session is simply `null`. */
  async findForActor(publicId: string, actorPublicId: string): Promise<StudySessionRecord | null> {
    const row = await this.prisma.studySession.findFirst({
      where: { publicId, actor: { publicId: actorPublicId } },
      select: STUDY_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  /** Compare-and-set the orchestration state (and optionally the status). */
  async saveState(
    publicId: string,
    expectedVersion: number,
    state: Prisma.InputJsonValue,
    status?: StudyStatus,
    completedAt?: Date | null,
  ): Promise<void> {
    const result = await this.prisma.studySession.updateMany({
      where: { publicId, version: expectedVersion },
      data: {
        state,
        version: { increment: 1 },
        ...(status ? { status } : {}),
        ...(completedAt !== undefined ? { completedAt } : {}),
      },
    });
    if (result.count !== 1) throw new StudyVersionConflict();
  }

  /** Issue one question atomically with the state that records it. */
  async issueQuestion(input: {
    studyPublicId: string;
    expectedVersion: number;
    state: Prisma.InputJsonValue;
    questionPublicId: string;
    position: number;
    question: NewAnswerSession;
  }): Promise<AnswerSessionRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.studySession.updateMany({
          where: {
            publicId: input.studyPublicId,
            version: input.expectedVersion,
            status: 'ACTIVE',
          },
          data: { state: input.state, version: { increment: 1 } },
        });
        if (updated.count !== 1) throw new StudyVersionConflict();
        const [study, actor, lesson, item] = await Promise.all([
          tx.studySession.findUniqueOrThrow({
            where: { publicId: input.studyPublicId },
            select: { id: true },
          }),
          tx.user.findUniqueOrThrow({
            where: { publicId: input.question.actorPublicId },
            select: { id: true },
          }),
          tx.lesson.findUniqueOrThrow({
            where: { publicId: input.question.lessonPublicId },
            select: { id: true },
          }),
          tx.learningItem.findUniqueOrThrow({
            where: { publicId: input.question.learningItemPublicId },
            select: { id: true },
          }),
        ]);
        const row = await tx.answerSession.create({
          data: {
            publicId: input.questionPublicId,
            actorId: actor.id,
            lessonId: lesson.id,
            learningItemId: item.id,
            mode: input.question.mode,
            format: input.question.format,
            prompt: input.question.prompt,
            options:
              input.question.options === null ? Prisma.JsonNull : [...input.question.options],
            answerKey: input.question.answerKey,
            expiresAt: input.question.expiresAt,
            studySessionId: study.id,
            position: input.position,
          },
          select: SESSION_SELECT,
        });
        return toSessionRecord(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION)
        throw new StudyVersionConflict();
      throw error;
    }
  }

  /** A question of THIS study session owned by THIS learner (else null). */
  async findQuestion(
    studyPublicId: string,
    questionPublicId: string,
    actorPublicId: string,
  ): Promise<StudyQuestion | null> {
    const row = await this.prisma.answerSession.findFirst({
      where: {
        publicId: questionPublicId,
        actor: { publicId: actorPublicId },
        studySession: { publicId: studyPublicId },
      },
      select: {
        ...SESSION_SELECT,
        position: true,
        submissions: { select: SUBMISSION_SELECT, orderBy: [{ createdAt: 'asc' }], take: 1 },
      },
    });
    if (!row || row.position === null) return null;
    const { submissions, position, ...session } = row;
    return {
      question: toSessionRecord(session),
      position,
      submission: submissions[0] ? toSubmissionRecord(submissions[0]) : null,
    };
  }
}
