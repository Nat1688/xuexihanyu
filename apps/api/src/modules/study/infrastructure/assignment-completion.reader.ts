/**
 * M6 assignment completion contract (research `independent-review-response/06` §4).
 *
 *   - LESSON (every CP-06 assignment): UNCHANGED, `readLessonCompletions` over the
 *     (student, lesson) pair. A regression test pins this.
 *   - LEARN: complete only when a LEARN study session linked to THIS assignment
 *     reached COMPLETED. Today answers, earlier evidence, and sessions for other
 *     assignments never complete it.
 *   - TEST: complete only when a TEST study session linked to THIS assignment was
 *     FINALIZED (M7 adds the derived score).
 *
 * The result shape `{ total, correct, completed }` is the existing view contract.
 * For LEARN it reports items done / items in the best linked session. For TEST,
 * `expired` (additive) marks a Test whose time ran out before it was submitted:
 * it is finalized from its drafts the next time the student opens it.
 */
import type { PrismaClient } from '@prisma/client';

import {
  completionKey,
  readLessonCompletions,
} from '../../content/infrastructure/lesson-completion.reader';
import { learnProgress, parseLearnState } from '../domain/learn-policy';
import { expiryToken } from '../domain/test-policy';

export type AssignmentActivity = 'LESSON' | 'LEARN' | 'TEST';

export interface AssignmentCompletionRow {
  readonly assignmentPublicId: string;
  readonly activityKind: AssignmentActivity;
  readonly studentPublicId: string;
  readonly lessonPublicId: string;
}

export interface AssignmentCompletion {
  total: number;
  correct: number;
  completed: boolean;
  /** TEST only: time ran out and the Test has not been finalized yet. */
  expired?: boolean;
}

type CompletionDb = Pick<
  PrismaClient,
  'lessonLearningItem' | 'learningEvent' | 'studySession' | 'answerSession'
>;

const TERMINAL_OK: Readonly<Record<'LEARN' | 'TEST', string>> = {
  LEARN: 'COMPLETED',
  TEST: 'FINALIZED',
};

export async function readAssignmentCompletions(
  db: CompletionDb,
  rows: readonly AssignmentCompletionRow[],
  now: Date = new Date(),
): Promise<Map<string, AssignmentCompletion>> {
  const result = new Map<string, AssignmentCompletion>();

  const lessonRows = rows.filter((r) => r.activityKind === 'LESSON');
  if (lessonRows.length) {
    const states = await readLessonCompletions(
      db,
      lessonRows.map((r) => ({ studentId: r.studentPublicId, lessonId: r.lessonPublicId })),
    );
    for (const r of lessonRows) {
      const state = states.get(completionKey(r.studentPublicId, r.lessonPublicId));
      if (state) result.set(r.assignmentPublicId, state);
    }
  }

  const activityRows = rows.filter((r) => r.activityKind !== 'LESSON');
  for (let offset = 0; offset < activityRows.length; offset += 200) {
    const batch = activityRows.slice(offset, offset + 200);
    const sessions = await db.studySession.findMany({
      where: {
        assignment: { publicId: { in: batch.map((r) => r.assignmentPublicId) } },
      },
      orderBy: [{ createdAt: 'asc' }, { publicId: 'asc' }],
      select: {
        id: true,
        publicId: true,
        kind: true,
        status: true,
        state: true,
        itemSnapshot: true,
        expiresAt: true,
        finalizeToken: true,
        actor: { select: { publicId: true } },
        assignment: { select: { publicId: true } },
      },
    });
    // M7: a finalized Test reports correct / issued questions from its stored submissions.
    const finalizedTests = sessions.filter((s) => s.kind === 'TEST' && s.status === 'FINALIZED');
    const testScores = new Map<string, { total: number; correct: number }>();
    if (finalizedTests.length) {
      const questions = await db.answerSession.findMany({
        where: { studySessionId: { in: finalizedTests.map((s) => s.id) } },
        select: { studySessionId: true, submissions: { select: { correct: true }, take: 1 } },
      });
      for (const q of questions) {
        const key = q.studySessionId as string;
        const score = testScores.get(key) ?? { total: 0, correct: 0 };
        score.total += 1;
        if (q.submissions[0]?.correct) score.correct += 1;
        testScores.set(key, score);
      }
    }
    for (const r of batch) {
      const kind = r.activityKind as 'LEARN' | 'TEST';
      const own = sessions.filter(
        (s) =>
          s.assignment?.publicId === r.assignmentPublicId &&
          s.kind === kind &&
          s.actor.publicId === r.studentPublicId,
      );
      const done = own.find((s) => s.status === TERMINAL_OK[kind]);
      const best = done ?? own[own.length - 1];
      let total = 0;
      let correct = 0;
      if (best && kind === 'LEARN') {
        try {
          const progress = learnProgress(parseLearnState(best.state));
          total = progress.totalItems;
          correct = progress.doneItems;
        } catch {
          total = Array.isArray(best.itemSnapshot) ? best.itemSnapshot.length : 0;
        }
      }
      if (done && kind === 'TEST') {
        const score = testScores.get(done.id);
        total = score?.total ?? 0;
        correct = score?.correct ?? 0;
      }
      const latest = own[own.length - 1];
      // Time ran out and grading has not finished: still ACTIVE past its expiry,
      // or an interrupted expiry finalization (resumed when the student reopens it).
      const expired =
        kind === 'TEST' &&
        !done &&
        latest !== undefined &&
        ((latest.status === 'ACTIVE' && latest.expiresAt.getTime() <= now.getTime()) ||
          (latest.status === 'FINALIZING' &&
            latest.finalizeToken === expiryToken(latest.publicId)));
      const completion: AssignmentCompletion = { total, correct, completed: Boolean(done) };
      if (expired) completion.expired = true;
      result.set(r.assignmentPublicId, completion);
    }
  }
  return result;
}
