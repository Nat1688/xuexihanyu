/**
 * M7 — Test persistence (research 05 Part A/B, 08 Part B).
 *
 *   - The Test and ALL its questions are created in ONE transaction, serialized
 *     per (actor, lesson, assignment), so concurrent starts converge on one Test.
 *   - Drafts are written only while the Test row is ACTIVE and unexpired, under a
 *     row lock (`SELECT … FOR UPDATE`), so a draft can never slip in after submit.
 *   - Submit is a compare-and-set ACTIVE → FINALIZING that records the single
 *     effective finalize token; the same token resumes, any other token is refused.
 *   - Every question is addressed by (study session, question, actor) only.
 */
import { Injectable } from '@nestjs/common';
import { type ExerciseFormatKind, Prisma } from '@prisma/client';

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
} from '../../student/application/student-ports';
import {
  type NewStudySession,
  STUDY_SELECT,
  type StudySessionRecord,
  toRecord,
} from './prisma-study-session.repository';

export interface NewTestQuestion {
  readonly publicId: string;
  readonly position: number;
  readonly learningItemPublicId: string;
  readonly mode: string;
  readonly format: string;
  readonly prompt: string;
  readonly options: readonly string[] | null;
  readonly answerKey: string;
  readonly answerPolicy: Prisma.InputJsonValue;
}

export interface TestQuestionRecord {
  readonly question: AnswerSessionRecord;
  readonly position: number;
  readonly answerPolicy: Prisma.JsonValue | null;
  readonly draftAnswer: string | null;
  readonly submission: AnswerSubmissionRecord | null;
}

export type FinalizeStart =
  | { readonly kind: 'STARTED' | 'RESUMED'; readonly record: StudySessionRecord }
  | { readonly kind: 'OTHER_TOKEN' }
  | { readonly kind: 'NOT_FOUND' };

export interface TestFinalizeInfo {
  readonly finalizeToken: string | null;
  readonly finalizedAt: Date | null;
}

const QUESTION_SELECT = {
  ...SESSION_SELECT,
  position: true,
  answerPolicy: true,
  draftAnswer: true,
  submissions: { select: SUBMISSION_SELECT, orderBy: [{ createdAt: 'asc' as const }], take: 1 },
} satisfies Prisma.AnswerSessionSelect;

@Injectable()
export class PrismaTestSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The student's Test for an assignment, in any state (ACTIVE, expired, FINALIZING,
   * FINALIZED). An assignment is one Test: a new attempt is a new assignment cycle.
   *
   * Data written before this rule may hold several Tests for one assignment. The
   * earliest FINALIZED one is preferred, the same Test the assignment completion
   * reports to the teacher; otherwise the newest.
   */
  async findAssignedTest(
    actorPublicId: string,
    assignmentPublicId: string,
  ): Promise<string | null> {
    const where = {
      actor: { publicId: actorPublicId },
      assignment: { publicId: assignmentPublicId },
      kind: 'TEST' as const,
    };
    const finalized = await this.prisma.studySession.findFirst({
      where: { ...where, status: 'FINALIZED' },
      orderBy: [{ createdAt: 'asc' }, { publicId: 'asc' }],
      select: { publicId: true },
    });
    if (finalized) return finalized.publicId;
    const row = await this.prisma.studySession.findFirst({
      where,
      orderBy: [{ createdAt: 'desc' }, { publicId: 'asc' }],
      select: { publicId: true },
    });
    return row?.publicId ?? null;
  }

  /** Practice (unassigned) Tests of this lesson left FINALIZING by an interrupted submit. */
  async findStuckPracticeTests(actorPublicId: string, lessonPublicId: string): Promise<string[]> {
    const rows = await this.prisma.studySession.findMany({
      where: {
        actor: { publicId: actorPublicId },
        lesson: { publicId: lessonPublicId },
        kind: 'TEST',
        assignment: null,
        status: 'FINALIZING',
      },
      orderBy: [{ createdAt: 'asc' }, { publicId: 'asc' }],
      select: { publicId: true },
      take: 10,
    });
    return rows.map((r) => r.publicId);
  }

  /**
   * Resume the Test or create it with every question, atomically. Free practice
   * resumes only an ACTIVE unexpired Test; an assignment resumes its Test in any state.
   */
  async resumeOrCreateTest(
    input: NewStudySession,
    questions: readonly NewTestQuestion[],
    now: Date,
  ): Promise<StudySessionRecord> {
    const lockKey = [
      input.actorPublicId,
      input.lessonPublicId,
      'TEST',
      input.assignmentPublicId ?? '-',
    ].join('|');
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS "locked" FROM pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 4400220601::bigint))`;
        const existing = await tx.studySession.findFirst({
          where: {
            actor: { publicId: input.actorPublicId },
            lesson: { publicId: input.lessonPublicId },
            kind: 'TEST',
            ...(input.assignmentPublicId == null
              ? { assignment: null, status: 'ACTIVE' as const, expiresAt: { gt: now } }
              : { assignment: { publicId: input.assignmentPublicId } }),
          },
          orderBy: [{ createdAt: 'desc' }, { publicId: 'asc' }],
          select: STUDY_SELECT,
        });
        if (existing) return toRecord(existing);

        const [actor, lesson, assignment, items] = await Promise.all([
          tx.user.findUniqueOrThrow({
            where: { publicId: input.actorPublicId },
            select: { id: true },
          }),
          tx.lesson.findUniqueOrThrow({
            where: { publicId: input.lessonPublicId },
            select: { id: true },
          }),
          input.assignmentPublicId
            ? tx.lessonAssignment.findUniqueOrThrow({
                where: { publicId: input.assignmentPublicId },
                select: { id: true },
              })
            : null,
          tx.learningItem.findMany({
            where: { publicId: { in: questions.map((q) => q.learningItemPublicId) } },
            select: { id: true, publicId: true },
          }),
        ]);
        const itemIds = new Map(items.map((i) => [i.publicId, i.id]));
        const study = await tx.studySession.create({
          data: {
            publicId: input.publicId,
            actorId: actor.id,
            lessonId: lesson.id,
            assignmentId: assignment?.id ?? null,
            kind: 'TEST',
            config: input.config,
            itemSnapshot: [...input.itemSnapshot],
            seed: input.seed,
            state: input.state,
            expiresAt: input.expiresAt,
          },
          select: { ...STUDY_SELECT, id: true },
        });
        await tx.answerSession.createMany({
          data: questions.map((q) => ({
            publicId: q.publicId,
            actorId: actor.id,
            lessonId: lesson.id,
            learningItemId: itemIds.get(q.learningItemPublicId)!,
            mode: q.mode,
            format: q.format as ExerciseFormatKind,
            prompt: q.prompt,
            options: q.options === null ? Prisma.JsonNull : [...q.options],
            answerKey: q.answerKey,
            answerPolicy: q.answerPolicy,
            expiresAt: input.expiresAt,
            studySessionId: study.id,
            position: q.position,
          })),
        });
        const { id: _id, ...row } = study;
        void _id;
        return toRecord(row);
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }

  async findTest(
    studyPublicId: string,
    actorPublicId: string,
  ): Promise<(StudySessionRecord & TestFinalizeInfo) | null> {
    const row = await this.prisma.studySession.findFirst({
      where: { publicId: studyPublicId, actor: { publicId: actorPublicId }, kind: 'TEST' },
      select: { ...STUDY_SELECT, finalizeToken: true, finalizedAt: true },
    });
    if (!row) return null;
    const { finalizeToken, finalizedAt, ...rest } = row;
    return { ...toRecord(rest), finalizeToken, finalizedAt };
  }

  async listQuestions(studyPublicId: string, actorPublicId: string): Promise<TestQuestionRecord[]> {
    const rows = await this.prisma.answerSession.findMany({
      where: { actor: { publicId: actorPublicId }, studySession: { publicId: studyPublicId } },
      orderBy: { position: 'asc' },
      select: QUESTION_SELECT,
    });
    return rows.map(({ submissions, position, answerPolicy, draftAnswer, ...session }) => ({
      question: toSessionRecord(session),
      position: position ?? 0,
      answerPolicy,
      draftAnswer,
      submission: submissions[0] ? toSubmissionRecord(submissions[0]) : null,
    }));
  }

  /**
   * Write one draft. Returns 'SAVED', 'NOT_FOUND' (foreign/missing question),
   * or 'CLOSED' (the Test is no longer ACTIVE or has expired).
   */
  async saveDraft(
    studyPublicId: string,
    questionPublicId: string,
    actorPublicId: string,
    answer: string | null,
    now: Date,
  ): Promise<'SAVED' | 'NOT_FOUND' | 'CLOSED'> {
    return this.prisma
      .$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string; status: string; expires_at: Date }>>`
        SELECT s.id, s.status, s.expires_at
        FROM study_sessions s JOIN users u ON u.id = s.actor_id
        WHERE s.public_id = ${studyPublicId}::uuid AND u.public_id = ${actorPublicId}::uuid AND s.kind = 'TEST'
        FOR UPDATE OF s`;
        if (!locked[0]) return 'NOT_FOUND';
        const updated = await tx.answerSession.updateMany({
          where: { publicId: questionPublicId, studySessionId: locked[0].id },
          data: { draftAnswer: answer, draftUpdatedAt: now },
        });
        if (updated.count !== 1) return 'NOT_FOUND';
        if (locked[0].status !== 'ACTIVE' || locked[0].expires_at.getTime() <= now.getTime()) {
          throw new DraftClosed();
        }
        return 'SAVED';
      })
      .catch((error: unknown) => {
        if (error instanceof DraftClosed) return 'CLOSED' as const;
        throw error;
      });
  }

  /** Step 1: compare-and-set ACTIVE → FINALIZING with the effective token. */
  async beginFinalize(
    studyPublicId: string,
    actorPublicId: string,
    token: string,
  ): Promise<FinalizeStart> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string; status: string; finalize_token: string | null }>
      >`
        SELECT s.id, s.status, s.finalize_token
        FROM study_sessions s JOIN users u ON u.id = s.actor_id
        WHERE s.public_id = ${studyPublicId}::uuid AND u.public_id = ${actorPublicId}::uuid AND s.kind = 'TEST'
        FOR UPDATE OF s`;
      const row = locked[0];
      if (!row) return { kind: 'NOT_FOUND' as const };
      if (row.status === 'ACTIVE') {
        await tx.studySession.update({
          where: { id: row.id },
          data: { status: 'FINALIZING', finalizeToken: token, version: { increment: 1 } },
        });
      } else if (row.finalize_token !== token) {
        return { kind: 'OTHER_TOKEN' as const };
      }
      const fresh = await tx.studySession.findUniqueOrThrow({
        where: { id: row.id },
        select: STUDY_SELECT,
      });
      return {
        kind: row.status === 'ACTIVE' ? ('STARTED' as const) : ('RESUMED' as const),
        record: toRecord(fresh),
      };
    });
  }

  /** Item data the answer policy snapshots (traditional form, accepted answers). */
  async gradingSources(
    learningItemPublicIds: readonly string[],
  ): Promise<Map<string, { traditional: string | null; acceptedAnswers: unknown }>> {
    const rows = await this.prisma.learningItem.findMany({
      where: { publicId: { in: [...learningItemPublicIds] } },
      select: { publicId: true, traditional: true, reference: true },
    });
    return new Map(
      rows.map((r) => {
        const ref = r.reference as Record<string, unknown> | null;
        const accepted =
          ref && typeof ref === 'object' && !Array.isArray(ref) ? ref.acceptedAnswers : undefined;
        return [r.publicId, { traditional: r.traditional, acceptedAnswers: accepted }];
      }),
    );
  }

  /** Step 3: FINALIZING → FINALIZED (idempotent). */
  async markFinalized(studyPublicId: string, now: Date): Promise<void> {
    await this.prisma.studySession.updateMany({
      where: { publicId: studyPublicId, status: 'FINALIZING' },
      data: { status: 'FINALIZED', finalizedAt: now, completedAt: now, version: { increment: 1 } },
    });
  }
}

class DraftClosed extends Error {}
