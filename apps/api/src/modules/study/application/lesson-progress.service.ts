/**
 * M8 — the student's own progress for one lesson (study set).
 *
 * Read-only and owner-scoped. It needs the same course access as studying the
 * lesson; no access is a uniform 404. It reports:
 *   - per-item mastery (derived projection; no projection = NEW);
 *   - finalized Test scores (derived from the stored submissions);
 *   - completed Learn sessions.
 */
import { type StudentContentReader } from '../../student/application/student-ports';
import { StudentForbiddenError, StudentSessionNotFoundError } from '../../student/domain';
import { type PrismaStudySessionRepository } from '../infrastructure/prisma-study-session.repository';

export interface LessonProgressView {
  readonly lessonPublicId: string;
  readonly items: ReadonlyArray<{
    readonly itemPublicId: string;
    readonly simplified: string | null;
    readonly pinyin: string | null;
    readonly meaning: string | null;
    readonly state: 'NEW' | 'LEARNING' | 'FAMILIAR' | 'MASTERED';
    readonly dueAt: Date | null;
  }>;
  readonly summary: Record<'NEW' | 'LEARNING' | 'FAMILIAR' | 'MASTERED', number>;
  readonly learnCompleted: number;
  readonly tests: ReadonlyArray<{
    readonly sessionPublicId: string;
    readonly correct: number;
    readonly total: number;
    readonly percent: number | null;
    readonly finalizedAt: Date;
  }>;
}

export class LessonProgressService {
  constructor(
    private readonly deps: {
      readonly content: StudentContentReader;
      readonly studies: PrismaStudySessionRepository;
    },
  ) {}

  async forLesson(
    actor: { publicId: string; roles: readonly string[] },
    lessonPublicId: string,
  ): Promise<LessonProgressView> {
    if (!actor.roles.includes('STUDENT')) throw new StudentForbiddenError();
    const items = await this.deps.content.listPublishedLessonItems(lessonPublicId, actor.publicId);
    if (!items) throw new StudentSessionNotFoundError();
    const data = await this.deps.studies.lessonProgressData(
      actor.publicId,
      lessonPublicId,
      items.map((i) => i.learningItemPublicId),
    );
    const byItem = new Map(data.mastery.map((m) => [m.itemPublicId, m]));
    const summary = { NEW: 0, LEARNING: 0, FAMILIAR: 0, MASTERED: 0 };
    const rows = items.map((item) => {
      const m = byItem.get(item.learningItemPublicId);
      const state = m?.state ?? 'NEW';
      summary[state] += 1;
      return {
        itemPublicId: item.learningItemPublicId,
        simplified: item.simplified,
        pinyin: item.pinyin,
        meaning: item.meaning,
        state,
        dueAt: m?.dueAt ?? null,
      };
    });
    return {
      lessonPublicId,
      items: rows,
      summary,
      learnCompleted: data.learnCompleted,
      tests: data.tests.map((t) => ({
        ...t,
        percent: t.total ? Math.round((t.correct / t.total) * 1000) / 10 : null,
      })),
    };
  }
}
