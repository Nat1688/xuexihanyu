/**
 * M8 — data for the class × item lesson report.
 *
 * Every read is scoped to the given roster (already authorized by the service)
 * and ONE lesson, with a fixed number of queries regardless of roster size:
 *   - lesson + items;
 *   - one GROUP BY over the evidence;
 *   - one projection read;
 *   - assignment completion (shared contract);
 *   - one read of finalized Tests with their submissions.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../foundation/prisma.service';
import { readAssignmentCompletions } from '../../study/infrastructure/assignment-completion.reader';
import {
  type ReportActivityRow,
  type ReportEvidenceRow,
  type ReportItemInput,
  type ReportMasteryRow,
  type ReportTestRow,
} from '../domain/lesson-report';

export interface LessonReportData {
  readonly lesson: { readonly publicId: string; readonly title: string };
  readonly items: ReportItemInput[];
  readonly evidence: ReportEvidenceRow[];
  readonly mastery: ReportMasteryRow[];
  readonly activities: ReportActivityRow[];
  readonly tests: ReportTestRow[];
}

@Injectable()
export class PrismaTeacherReportReader {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `null` when the lesson does not exist, or is neither published nor assigned
   * in this class (uniform not-found for the caller).
   */
  async lessonReportData(
    classPublicId: string,
    lessonPublicId: string,
    studentPublicIds: readonly string[],
  ): Promise<LessonReportData | null> {
    const lesson = await this.prisma.lesson.findFirst({
      where: {
        publicId: lessonPublicId,
        OR: [
          { visibility: 'PUBLISHED' },
          { assignments: { some: { class: { publicId: classPublicId } } } },
        ],
      },
      select: {
        id: true,
        publicId: true,
        title: true,
        items: {
          orderBy: [{ position: 'asc' }],
          select: {
            learningItem: {
              select: { publicId: true, simplified: true, pinyin: true, meaning: true },
            },
          },
        },
      },
    });
    if (!lesson) return null;
    const items: ReportItemInput[] = lesson.items.map((link) => ({
      itemPublicId: link.learningItem.publicId,
      simplified: link.learningItem.simplified,
      pinyin: link.learningItem.pinyin,
      meaning: link.learningItem.meaning,
    }));
    const students = [...studentPublicIds];
    if (students.length === 0) {
      return { lesson, items, evidence: [], mastery: [], activities: [], tests: [] };
    }

    const [evidenceRows, masteryRows, assignments, testSessions] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{ s: string; i: string; c: bigint; x: bigint; ac: bigint; ax: bigint }>
      >(Prisma.sql`
        SELECT u.public_id::text AS s, li.public_id::text AS i,
          count(*) FILTER (WHERE e.metadata->>'outcome' = 'correct') AS c,
          count(*) FILTER (WHERE e.metadata->>'outcome' = 'incorrect') AS x,
          count(*) FILTER (WHERE e.metadata->>'outcome' = 'correct' AND e.metadata->>'context' = 'ASSESSMENT') AS ac,
          count(*) FILTER (WHERE e.metadata->>'outcome' = 'incorrect' AND e.metadata->>'context' = 'ASSESSMENT') AS ax
        FROM learning_events e
        JOIN users u ON u.id = e.actor_id
        JOIN learning_items li ON li.id = e.learning_item_id
        WHERE e.lesson_id = ${lesson.id}::uuid
          AND e.type = 'ANSWER_SUBMITTED'
          AND u.public_id IN (${Prisma.join(students.map((id) => Prisma.sql`${id}::uuid`))})
        GROUP BY u.public_id, li.public_id`),
      this.prisma.masteryProjection.findMany({
        where: {
          actor: { publicId: { in: students } },
          learningItem: { publicId: { in: items.map((i) => i.itemPublicId) } },
        },
        select: {
          state: true,
          actor: { select: { publicId: true } },
          learningItem: { select: { publicId: true } },
        },
      }),
      this.prisma.lessonAssignment.findMany({
        where: {
          class: { publicId: classPublicId },
          lesson: { publicId: lessonPublicId },
          student: { publicId: { in: students } },
        },
        select: {
          publicId: true,
          activityKind: true,
          student: { select: { publicId: true } },
        },
      }),
      this.prisma.studySession.findMany({
        where: {
          kind: 'TEST',
          status: 'FINALIZED',
          lesson: { publicId: lessonPublicId },
          actor: { publicId: { in: students } },
        },
        select: {
          finalizedAt: true,
          completedAt: true,
          actor: { select: { publicId: true } },
          questions: { select: { submissions: { select: { correct: true }, take: 1 } } },
        },
      }),
    ]);

    const completions = await readAssignmentCompletions(
      this.prisma,
      assignments.map((a) => ({
        assignmentPublicId: a.publicId,
        activityKind: a.activityKind,
        studentPublicId: a.student.publicId,
        lessonPublicId,
      })),
    );

    return {
      lesson,
      items,
      evidence: evidenceRows.map((r) => ({
        studentPublicId: r.s,
        itemPublicId: r.i,
        correct: Number(r.c),
        incorrect: Number(r.x),
        assessmentCorrect: Number(r.ac),
        assessmentIncorrect: Number(r.ax),
      })),
      mastery: masteryRows.map((m) => ({
        studentPublicId: m.actor.publicId,
        itemPublicId: m.learningItem.publicId,
        state: m.state,
      })),
      activities: assignments.map((a) => ({
        studentPublicId: a.student.publicId,
        activity: a.activityKind,
        completed: Boolean(completions.get(a.publicId)?.completed),
        expired: Boolean(completions.get(a.publicId)?.expired),
      })),
      tests: testSessions.map((t) => ({
        studentPublicId: t.actor.publicId,
        total: t.questions.length,
        correct: t.questions.filter((q) => q.submissions[0]?.correct).length,
        finalizedAt: (t.finalizedAt ?? t.completedAt ?? new Date(0)) as Date,
      })),
    };
  }

  /** Current item ids of a lesson (focus-item validation). */
  async lessonItemIds(lessonPublicId: string): Promise<Set<string>> {
    const rows = await this.prisma.lessonLearningItem.findMany({
      where: { lesson: { publicId: lessonPublicId } },
      select: { learningItem: { select: { publicId: true } } },
    });
    return new Set(rows.map((r) => r.learningItem.publicId));
  }
}
