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
  /** M6: the lesson assignment this session fulfils, if any. */
  readonly assignmentPublicId: string | null;
}

/** Input for a new study session. */
export interface NewStudySession {
  publicId: string;
  actorPublicId: string;
  lessonPublicId: string;
  kind: StudyKind;
  config: Prisma.InputJsonValue;
  itemSnapshot: readonly string[];
  seed: string;
  state: Prisma.InputJsonValue;
  expiresAt: Date;
  assignmentPublicId?: string | null;
}

/** M6: an assignment the student may fulfil with a study session. */
export interface StudyAssignment {
  readonly assignmentPublicId: string;
  readonly lessonPublicId: string;
  readonly activityKind: 'LESSON' | 'LEARN' | 'TEST';
  /** M7: teacher-defined activity configuration (Test settings), if any. */
  readonly activityConfig: Prisma.JsonValue | null;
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

export const STUDY_SELECT = {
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
  assignment: { select: { publicId: true } },
} satisfies Prisma.StudySessionSelect;

type StudyRow = Prisma.StudySessionGetPayload<{ select: typeof STUDY_SELECT }>;

export function toRecord(row: StudyRow): StudySessionRecord {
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
    assignmentPublicId: row.assignment?.publicId ?? null,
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
    assignmentPublicId: string | null = null,
  ): Promise<StudySessionRecord | null> {
    return this.findActiveIn(
      this.prisma,
      actorPublicId,
      lessonPublicId,
      kind,
      now,
      assignmentPublicId,
    );
  }

  private async findActiveIn(
    client: Prisma.TransactionClient,
    actorPublicId: string,
    lessonPublicId: string,
    kind: StudyKind,
    now: Date,
    assignmentPublicId: string | null,
  ): Promise<StudySessionRecord | null> {
    const row = await client.studySession.findFirst({
      where: {
        actor: { publicId: actorPublicId },
        lesson: { publicId: lessonPublicId },
        kind,
        // M6: free study and each assignment resume their OWN session.
        assignment: assignmentPublicId === null ? null : { publicId: assignmentPublicId },
        status: 'ACTIVE',
        expiresAt: { gt: now },
      },
      orderBy: [{ createdAt: 'desc' }, { publicId: 'asc' }],
      select: STUDY_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  /**
   * M6: resume the ACTIVE session or create one, serialized per
   * (actor, lesson, kind, assignment) with a transaction-scoped advisory lock,
   * so concurrent starts (double click, StrictMode, two tabs) converge on ONE
   * session instead of creating duplicates.
   */
  async resumeOrCreate(input: NewStudySession, now: Date): Promise<StudySessionRecord> {
    const lockKey = [
      input.actorPublicId,
      input.lessonPublicId,
      input.kind,
      input.assignmentPublicId ?? '-',
    ].join('|');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS "locked" FROM pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 4400220601::bigint))`;
      const existing = await this.findActiveIn(
        tx,
        input.actorPublicId,
        input.lessonPublicId,
        input.kind,
        now,
        input.assignmentPublicId ?? null,
      );
      return existing ?? this.createIn(tx, input);
    });
  }

  async create(input: NewStudySession): Promise<StudySessionRecord> {
    return this.createIn(this.prisma, input);
  }

  private async createIn(
    client: Prisma.TransactionClient,
    input: NewStudySession,
  ): Promise<StudySessionRecord> {
    const [actor, lesson, assignment] = await Promise.all([
      client.user.findUniqueOrThrow({
        where: { publicId: input.actorPublicId },
        select: { id: true },
      }),
      client.lesson.findUniqueOrThrow({
        where: { publicId: input.lessonPublicId },
        select: { id: true },
      }),
      input.assignmentPublicId
        ? client.lessonAssignment.findUniqueOrThrow({
            where: { publicId: input.assignmentPublicId },
            select: { id: true },
          })
        : null,
    ]);
    const row = await client.studySession.create({
      data: {
        publicId: input.publicId,
        actorId: actor.id,
        lessonId: lesson.id,
        assignmentId: assignment?.id ?? null,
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

  /** M8: the student's own mastery, finalized Tests and completed Learn for one lesson. */
  async lessonProgressData(
    actorPublicId: string,
    lessonPublicId: string,
    itemPublicIds: readonly string[],
  ): Promise<{
    mastery: Array<{
      itemPublicId: string;
      state: 'NEW' | 'LEARNING' | 'FAMILIAR' | 'MASTERED';
      dueAt: Date;
    }>;
    tests: Array<{ sessionPublicId: string; correct: number; total: number; finalizedAt: Date }>;
    learnCompleted: number;
  }> {
    const [mastery, tests, learnCompleted] = await Promise.all([
      this.prisma.masteryProjection.findMany({
        where: {
          actor: { publicId: actorPublicId },
          learningItem: { publicId: { in: [...itemPublicIds] } },
        },
        select: { state: true, dueAt: true, learningItem: { select: { publicId: true } } },
      }),
      this.prisma.studySession.findMany({
        where: {
          actor: { publicId: actorPublicId },
          lesson: { publicId: lessonPublicId },
          kind: 'TEST',
          status: 'FINALIZED',
        },
        orderBy: [{ finalizedAt: 'desc' }, { publicId: 'asc' }],
        take: 20,
        select: {
          publicId: true,
          finalizedAt: true,
          completedAt: true,
          questions: { select: { submissions: { select: { correct: true }, take: 1 } } },
        },
      }),
      this.prisma.studySession.count({
        where: {
          actor: { publicId: actorPublicId },
          lesson: { publicId: lessonPublicId },
          kind: 'LEARN',
          status: 'COMPLETED',
        },
      }),
    ]);
    return {
      mastery: mastery.map((m) => ({
        itemPublicId: m.learningItem.publicId,
        state: m.state,
        dueAt: m.dueAt,
      })),
      tests: tests.map((t) => ({
        sessionPublicId: t.publicId,
        total: t.questions.length,
        correct: t.questions.filter((q) => q.submissions[0]?.correct).length,
        finalizedAt: (t.finalizedAt ?? t.completedAt ?? new Date(0)) as Date,
      })),
      learnCompleted,
    };
  }

  /**
   * M6: the student's OWN assignment, visible only while the student is still
   * enrolled in the class and the lesson is published (same rule as the
   * student's assignment list). Anything else is `null` (uniform not-found).
   */
  async findAssignmentForStudent(
    assignmentPublicId: string,
    actorPublicId: string,
  ): Promise<StudyAssignment | null> {
    const row = await this.prisma.lessonAssignment.findFirst({
      where: {
        publicId: assignmentPublicId,
        student: { publicId: actorPublicId },
        class: { enrollments: { some: { student: { publicId: actorPublicId } } } },
        lesson: { visibility: 'PUBLISHED' },
      },
      select: {
        publicId: true,
        activityKind: true,
        activityConfig: true,
        lesson: { select: { publicId: true } },
      },
    });
    return row
      ? {
          assignmentPublicId: row.publicId,
          lessonPublicId: row.lesson.publicId,
          activityKind: row.activityKind,
          activityConfig: row.activityConfig,
        }
      : null;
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
