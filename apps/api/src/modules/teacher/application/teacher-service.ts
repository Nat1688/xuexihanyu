/**
 * Teacher MVP application service (CP-06).
 *
 * Composes the narrow CP-06 ports into the teacher slice:
 *
 *   classes -> enrollments -> assignments -> evidence-backed progress ->
 *   weak items -> private notes
 *
 * Authorization invariants (the reason this surface exists):
 *   1. The acting teacher is ALWAYS taken from the server-resolved session
 *      (`ActorContext.publicId`), never from a URL/body id.
 *   2. Every class-scoped operation first loads the class and checks
 *      `canReadClass` (owner, or bounded ADMIN). A foreign class is reported
 *      as {@link TeacherNotFoundError} — the same answer as a random id, so
 *      the routes cannot be used as an existence oracle.
 *   3. Assignments/notes require an EXISTING enrollment of the target student
 *      in that class; otherwise not-found. A teacher can never reach a student
 *      outside their own roster.
 *   4. Private notes are author-only. ADMIN does not see them.
 *   5. Progress is EVIDENCE-BACKED: counts come from CP-03 learning events
 *      scoped to the student's assigned lessons; mastery state is CP-04's
 *      derived projection. Nothing here grades, scores or predicts.
 *
 * Forbidden here (contract): AI summaries/recommendations, high-stakes
 * grading, proctoring, global student search, notifications, analytics
 * dashboards, social features.
 */
import {
  boundedWindow as boundedWindowOr,
  canReadClass,
  evidenceWindow,
  isPublicId,
  isTeacherOrAdmin,
  MAX_CLASSES,
  MAX_EVIDENCE_EVENTS,
  MAX_ROSTER,
  MAX_WEAK_ITEMS,
  normaliseNoteTitle,
  rankWeakItems,
  validateNoteBody,
  type WeakRankInput,
} from '../domain/teacher-policy';
import {
  TeacherAlreadyEnrolledError,
  TeacherAssignmentExistsError,
  TeacherError,
  TeacherInvalidInputError,
  TeacherLessonNotAssignableError,
  TeacherNotFoundError,
  TeacherStudentNotEnrollableError,
} from '../domain/teacher-errors';
import {
  type ActorContext,
  type AssignmentActivityKind,
  type AssignmentRecord,
  type AssignmentRepository,
  type LessonReportRepository,
  type ClassRecord,
  type ClassRepository,
  type EnrollmentRepository,
  type EvidenceQuery,
  type EvidenceRepository,
  type NoteRepository,
  type NoteRecord,
} from './teacher-ports';
import {
  parseFocusItemIds,
  parseTestConfig,
  TestConfigError,
} from '../../study/domain/test-policy';
import { buildLessonReport, type LessonReport } from '../domain/lesson-report';

/** Hard bounds on teacher-supplied class fields. */
export const CLASS_TITLE_MAX = 120;
export const CLASS_TERM_MAX = 40;

export interface TeacherServiceDeps {
  readonly classes: ClassRepository;
  readonly enrollments: EnrollmentRepository;
  readonly assignments: AssignmentRepository;
  readonly evidence: EvidenceRepository;
  readonly notes: NoteRepository;
  /**
   * M6: whether LEARN assignments may be created (mirrors `LEARN_ENABLED`).
   * Absent = true so unit wiring stays simple; the Nest module passes the flag.
   */
  readonly learnEnabled?: boolean;
  /** M7: whether TEST assignments may be created (mirrors `TEST_ENABLED`). Absent = true. */
  readonly testEnabled?: boolean;
  /** M8: lesson report + focus-item validation. */
  readonly reports?: LessonReportRepository;
}

// --- views ------------------------------------------------------------------

export interface ClassView {
  readonly publicId: string;
  readonly title: string;
  readonly term: string | null;
  readonly createdAt: Date;
  readonly enrollmentCount: number;
}

export interface RosterEntryView {
  readonly studentId: string;
  readonly login: string;
  readonly displayName: string | null;
  readonly enrolledAt: Date;
}

export interface AssignmentView {
  completion?: { total: number; correct: number; completed: boolean; expired?: boolean };
  /** M6: LESSON (CP-06), LEARN or TEST. */
  readonly activity: AssignmentActivityKind;
  /** M6: repeat number, starting at 1. */
  readonly cycle: number;
  readonly id: string;
  readonly studentId: string;
  readonly lessonId: string;
  readonly lessonTitle: string;
  readonly dueAt: Date | null;
  readonly createdAt: Date;
}

export interface EvidenceSummaryView {
  readonly window: { readonly from: Date; readonly to: Date; readonly days: number };
  readonly totalEvents: number;
  readonly attempts: number;
  readonly correct: number;
  readonly incorrect: number;
  /** Correct / attempts, rounded to 3 decimals; null when no attempts. */
  readonly accuracy: number | null;
  readonly assignedLessons: number;
  readonly itemsWithEvidence: number;
}

export interface WeakItemView {
  readonly itemId: string;
  readonly state: string;
  readonly correct: number;
  readonly incorrect: number;
  readonly dueAt: Date | null;
}

export interface StudentProgressView {
  readonly studentId: string;
  readonly classId: string;
  readonly evidence: EvidenceSummaryView;
  readonly weakItems: readonly WeakItemView[];
}

export interface EvidenceEventView {
  readonly id: string;
  readonly type: string;
  readonly occurredAt: Date;
  readonly accepted: boolean | null;
  readonly lessonId: string | null;
  readonly itemId: string | null;
}

export interface StudentDetailView {
  readonly studentId: string;
  readonly login: string;
  readonly displayName: string | null;
  readonly assignments: readonly AssignmentView[];
  readonly progress: StudentProgressView;
  readonly recentEvidence: readonly EvidenceEventView[];
}

export interface NoteView {
  readonly id: string;
  readonly studentId: string;
  readonly title: string | null;
  readonly body: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Inputs that arrive straight from HTTP and must be validated here. */
export interface CreateClassInput {
  readonly title?: unknown;
  readonly term?: unknown;
}

export interface CreateAssignmentInput {
  readonly studentId?: unknown;
  readonly lessonId?: unknown;
  readonly dueAt?: unknown;
  /** M6: 'LESSON' (default, CP-06) | 'LEARN'. 'TEST' opens with M7. */
  readonly activity?: unknown;
  /** M6: true = assign the NEXT cycle when this activity was already assigned. */
  readonly repeat?: unknown;
  /** M7: Test settings (TEST only): questionCount, formats, typingMode, script. */
  readonly testConfig?: unknown;
  /** M8: targeted review — restrict LEARN/TEST to these lesson items. */
  readonly focusItemIds?: unknown;
}

/** M8: class × item report for one lesson. */
export interface LessonReportView extends LessonReport {
  readonly lesson: { readonly id: string; readonly title: string };
  readonly classId: string;
  readonly rosterSize: number;
  /** True when the class has more students than the report covers. */
  readonly truncated: boolean;
  readonly generatedAt: Date;
}

/** M6: assign one lesson + activity to a whole class (or a subset of it). */
export interface BulkAssignmentInput {
  readonly lessonId?: unknown;
  readonly dueAt?: unknown;
  readonly activity?: unknown;
  readonly repeat?: unknown;
  readonly testConfig?: unknown;
  readonly focusItemIds?: unknown;
  /** Optional subset of enrolled students; absent = every enrolled student. */
  readonly studentIds?: unknown;
}

export interface BulkAssignmentView {
  readonly created: readonly AssignmentView[];
  readonly skipped: readonly { readonly studentId: string; readonly reason: 'ALREADY_ASSIGNED' }[];
}

/** M6: activities a teacher may assign today (TEST is added by M7). */
export const ASSIGNABLE_ACTIVITIES: readonly AssignmentActivityKind[] = ['LESSON', 'LEARN', 'TEST'];
/** M6: roster bound for one bulk request. */
export const BULK_ASSIGN_MAX_STUDENTS = 200;

export interface CreateNoteInput {
  readonly studentId?: unknown;
  readonly title?: unknown;
  readonly body?: unknown;
}

// --- service ----------------------------------------------------------------

export class TeacherService {
  constructor(private readonly deps: TeacherServiceDeps) {}

  // --- classes -------------------------------------------------------------

  /** List ONLY the caller's own classes (ADMIN does not get a cross list). */
  async overview(actor: ActorContext) {
    this.assertTeacher(actor);
    return this.deps.classes.overview(actor.publicId);
  }

  async listClasses(actor: ActorContext): Promise<ClassView[]> {
    this.assertTeacher(actor);
    const rows = await this.deps.classes.listOwned(actor.publicId);
    return rows.slice(0, MAX_CLASSES).map((row) => this.toClassView(row));
  }

  async editClass(actor: ActorContext, classId: unknown, input: CreateClassInput) {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    return this.toClassView(
      await this.deps.classes.update(
        klass.publicId,
        this.requireTitle(input.title),
        this.optionalTerm(input.term),
      ),
    );
  }
  async createClass(actor: ActorContext, input: CreateClassInput, now: Date): Promise<ClassView> {
    this.assertTeacher(actor);
    const title = this.requireTitle(input.title);
    const term = this.optionalTerm(input.term);

    const created = await this.deps.classes.create({
      ownerPublicId: actor.publicId,
      title,
      term,
    });
    if (!created) throw new TeacherError('TEACHER_CONFLICT', 'The class could not be created');
    void now;
    return this.toClassView(created);
  }

  // --- enrollment / roster -------------------------------------------------

  async listRoster(actor: ActorContext, classId: unknown): Promise<RosterEntryView[]> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const rows = await this.deps.enrollments.listByClass(klass.publicId, MAX_ROSTER);
    return rows.map((row) => ({
      studentId: row.studentPublicId,
      login: row.studentLogin,
      displayName: row.studentDisplayName,
      enrolledAt: row.enrolledAt,
    }));
  }

  /**
   * Enroll an existing account into the caller's class. Only ACTIVE accounts
   * can be enrolled (a PENDING/DISABLED account is rejected with a safe code).
   */
  async enrollStudent(
    actor: ActorContext,
    classId: unknown,
    studentId: unknown,
    now: Date,
  ): Promise<RosterEntryView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(studentId, 'studentId');

    const student = await this.deps.enrollments.findStudent(target);
    if (!student) throw new TeacherStudentNotEnrollableError();
    if (student.state !== 'ACTIVE') throw new TeacherStudentNotEnrollableError();

    if (await this.deps.enrollments.exists(klass.publicId, student.publicId)) {
      throw new TeacherAlreadyEnrolledError();
    }
    const created = await this.deps.enrollments.enroll(klass.publicId, student.publicId, now);
    if (!created) throw new TeacherAlreadyEnrolledError();
    return {
      studentId: created.studentPublicId,
      login: created.studentLogin,
      displayName: created.studentDisplayName,
      enrolledAt: created.enrolledAt,
    };
  }

  // --- assignments ---------------------------------------------------------

  async createAssignment(
    actor: ActorContext,
    classId: unknown,
    input: CreateAssignmentInput,
    now: Date,
  ): Promise<AssignmentView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const studentId = this.requireId(input.studentId, 'studentId');
    const lessonId = this.requireId(input.lessonId, 'lessonId');
    const dueAt = this.optionalDueAt(input.dueAt);
    const activity = this.optionalActivity(input.activity);
    const repeat = this.optionalRepeat(input.repeat, activity);
    const test = this.optionalTestConfig(input.testConfig, activity);
    let config = test.config;

    await this.requireEnrolled(klass, studentId);

    const lesson = await this.deps.assignments.findPublishedLesson(lessonId);
    if (!lesson) throw new TeacherLessonNotAssignableError();
    config = await this.withFocusItems(
      config,
      this.focusInput(input.focusItemIds, test.focusItemIds),
      activity,
      lesson.publicId,
    );

    const created = await this.assignOne(
      klass,
      studentId,
      lesson.publicId,
      activity,
      repeat,
      dueAt,
      now,
      config,
    );
    if (!created) throw new TeacherAssignmentExistsError();
    return this.toAssignmentView(created);
  }

  /**
   * M6: assign one lesson + activity to every enrolled student of the class (or
   * the given enrolled subset). Students who already have it are SKIPPED, never
   * an error, so a teacher can re-run the same bulk assignment safely.
   */
  async bulkAssign(
    actor: ActorContext,
    classId: unknown,
    input: BulkAssignmentInput,
    now: Date,
  ): Promise<BulkAssignmentView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const lessonId = this.requireId(input.lessonId, 'lessonId');
    const dueAt = this.optionalDueAt(input.dueAt);
    const activity = this.optionalActivity(input.activity);
    const repeat = this.optionalRepeat(input.repeat, activity);
    const test = this.optionalTestConfig(input.testConfig, activity);
    let config = test.config;

    let targets: string[];
    if (input.studentIds === undefined || input.studentIds === null) {
      // Whole class: never silently drop students beyond the bound.
      const roster = await this.deps.enrollments.listByClass(
        klass.publicId,
        BULK_ASSIGN_MAX_STUDENTS + 1,
      );
      if (roster.length > BULK_ASSIGN_MAX_STUDENTS) {
        throw new TeacherInvalidInputError(
          `class has more than ${BULK_ASSIGN_MAX_STUDENTS} students; choose studentIds`,
        );
      }
      targets = roster.map((entry) => entry.studentPublicId);
    } else {
      if (
        !Array.isArray(input.studentIds) ||
        input.studentIds.length === 0 ||
        input.studentIds.length > BULK_ASSIGN_MAX_STUDENTS
      ) {
        throw new TeacherInvalidInputError('studentIds is invalid');
      }
      targets = [...new Set(input.studentIds.map((id) => this.requireId(id, 'studentIds')))];
      // Each id is checked against the whole class, not a bounded roster page. A
      // student outside this class answers the same not-found as elsewhere.
      const enrolledCount = await this.deps.enrollments.countEnrolled(klass.publicId, targets);
      if (enrolledCount !== targets.length) throw new TeacherNotFoundError();
    }

    const lesson = await this.deps.assignments.findPublishedLesson(lessonId);
    if (!lesson) throw new TeacherLessonNotAssignableError();
    config = await this.withFocusItems(
      config,
      this.focusInput(input.focusItemIds, test.focusItemIds),
      activity,
      lesson.publicId,
    );

    const created: AssignmentView[] = [];
    const skipped: Array<{ studentId: string; reason: 'ALREADY_ASSIGNED' }> = [];
    for (const studentId of [...targets].sort()) {
      const row = await this.assignOne(
        klass,
        studentId,
        lesson.publicId,
        activity,
        repeat,
        dueAt,
        now,
        config,
      );
      if (row) created.push(this.toAssignmentView(row));
      else skipped.push({ studentId, reason: 'ALREADY_ASSIGNED' });
    }
    return { created, skipped };
  }

  /** Create one assignment, or null when it already exists (and no repeat was asked). */
  private async assignOne(
    klass: ClassRecord,
    studentId: string,
    lessonPublicId: string,
    activity: AssignmentActivityKind,
    repeat: boolean,
    dueAt: Date | null,
    now: Date,
    activityConfig: Record<string, unknown> | null = null,
  ): Promise<AssignmentRecord | null> {
    let cycle = 1;
    if (activity === 'LESSON') {
      // CP-06 semantics, unchanged: one LESSON assignment per (class, student, lesson).
      if (await this.deps.assignments.exists(klass.publicId, studentId, lessonPublicId))
        return null;
    } else if (
      await this.deps.assignments.exists(klass.publicId, studentId, lessonPublicId, activity)
    ) {
      if (!repeat || !this.deps.assignments.maxCycle) return null;
      cycle =
        (await this.deps.assignments.maxCycle(
          klass.publicId,
          studentId,
          lessonPublicId,
          activity,
        )) + 1;
    }
    return this.deps.assignments.create({
      classPublicId: klass.publicId,
      studentPublicId: studentId,
      lessonPublicId,
      dueAt,
      createdAt: now,
      ...(activity === 'LESSON' ? {} : { activityKind: activity, cycle }),
      ...(activityConfig ? { activityConfig } : {}),
    });
  }

  async listAssignments(
    actor: ActorContext,
    classId: unknown,
    studentId: unknown,
  ): Promise<AssignmentView[]> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(studentId, 'studentId');
    await this.requireEnrolled(klass, target);
    const rows = await this.deps.assignments.listForStudent(klass.publicId, target);
    return rows.map((row) => this.toAssignmentView(row));
  }

  // --- progress (evidence-backed) -----------------------------------------

  /**
   * Progress for ONE enrolled student in ONE visible class. `windowDays`
   * (default 30, max 366) bounds the evidence read; every count comes from
   * the student's CP-03 events within the lessons ASSIGNED to them in this
   * class, and mastery state comes from CP-04.
   */
  async getStudentProgress(
    actor: ActorContext,
    classId: unknown,
    studentId: unknown,
    windowDays: unknown,
    now: Date,
  ): Promise<StudentProgressView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(studentId, 'studentId');
    await this.requireEnrolled(klass, target);

    const window = evidenceWindow(now, boundedWindowOr(windowDays));
    const assignments = await this.deps.assignments.listForStudent(klass.publicId, target);
    const lessonIds = [...new Set(assignments.map((a) => a.lessonPublicId))];

    const query: EvidenceQuery = {
      studentPublicId: target,
      lessonPublicIds: lessonIds,
      from: window.from,
      to: window.to,
    };

    const [byItem, totalEvents] = await Promise.all([
      this.deps.evidence.countByItem(query),
      this.deps.evidence.countEvents(query),
    ]);

    const itemIds = byItem.map((row) => row.learningItemPublicId);
    const mastery = await this.deps.evidence.masteryForItems(target, itemIds);
    const masteryByItem = new Map(mastery.map((m) => [m.learningItemPublicId, m]));

    const correct = byItem.reduce((sum, row) => sum + row.correct, 0);
    const incorrect = byItem.reduce((sum, row) => sum + row.incorrect, 0);
    const attempts = correct + incorrect;

    const weakInputs: WeakRankInput[] = byItem.map((row) => {
      const m = masteryByItem.get(row.learningItemPublicId);
      return {
        learningItemPublicId: row.learningItemPublicId,
        state: m?.state ?? 'NEW',
        consecutiveCorrect: m?.consecutiveCorrect ?? 0,
        correctInWindow: row.correct,
        incorrectInWindow: row.incorrect,
        dueAt: m?.dueAt ?? null,
      };
    });
    const weak = rankWeakItems(weakInputs, now, MAX_WEAK_ITEMS);

    return {
      studentId: target,
      classId: klass.publicId,
      evidence: {
        window: { from: window.from, to: window.to, days: window.days },
        totalEvents,
        attempts,
        correct,
        incorrect,
        accuracy: attempts === 0 ? null : Math.round((correct / attempts) * 1000) / 1000,
        assignedLessons: lessonIds.length,
        itemsWithEvidence: byItem.length,
      },
      weakItems: weak.map((item) => {
        const m = masteryByItem.get(item.learningItemPublicId);
        return {
          itemId: item.learningItemPublicId,
          state: item.state,
          correct: item.correctInWindow,
          incorrect: item.incorrectInWindow,
          dueAt: item.dueAt ?? m?.dueAt ?? null,
        };
      }),
    };
  }

  /** Student detail = roster entry + assignments + progress + recent evidence. */
  async getStudentDetail(
    actor: ActorContext,
    classId: unknown,
    studentId: unknown,
    now: Date,
  ): Promise<StudentDetailView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(studentId, 'studentId');

    const roster = await this.deps.enrollments.listByClass(klass.publicId, MAX_ROSTER);
    const entry = roster.find((row) => row.studentPublicId === target);
    if (!entry) throw new TeacherNotFoundError();

    const assignments = await this.deps.assignments.listForStudent(klass.publicId, target);
    const lessonIds = [...new Set(assignments.map((a) => a.lessonPublicId))];
    const window = evidenceWindow(now, boundedWindowOr(undefined));

    const recent = await this.deps.evidence.listRecent(
      {
        studentPublicId: target,
        lessonPublicIds: lessonIds,
        from: window.from,
        to: window.to,
      },
      MAX_EVIDENCE_EVENTS,
    );

    const progress = await this.getStudentProgress(actor, klass.publicId, target, undefined, now);

    return {
      studentId: target,
      login: entry.studentLogin,
      displayName: entry.studentDisplayName,
      assignments: assignments.map((a) => this.toAssignmentView(a)),
      progress,
      recentEvidence: recent.map((e) => ({
        id: e.publicId,
        type: e.type,
        occurredAt: e.occurredAt,
        accepted: e.accepted,
        lessonId: e.lessonPublicId,
        itemId: e.learningItemPublicId,
      })),
    };
  }

  // --- private notes -------------------------------------------------------

  async createNote(
    actor: ActorContext,
    classId: unknown,
    input: CreateNoteInput,
    now: Date,
  ): Promise<NoteView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(input.studentId, 'studentId');
    await this.requireEnrolled(klass, target);

    let body: string;
    let title: string | null;
    try {
      body = validateNoteBody(input.body);
      title = normaliseNoteTitle(input.title);
    } catch (error) {
      throw new TeacherInvalidInputError((error as Error).message);
    }

    const created = await this.deps.notes.create({
      authorPublicId: actor.publicId,
      classPublicId: klass.publicId,
      studentPublicId: target,
      title,
      body,
      createdAt: now,
    });
    if (!created) throw new TeacherError('TEACHER_CONFLICT', 'The note could not be saved');
    return this.toNoteView(created);
  }

  /** Notes are AUTHOR-ONLY: the repository is queried by author, always. */
  async listNotes(actor: ActorContext, classId: unknown, studentId: unknown): Promise<NoteView[]> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const target = this.requireId(studentId, 'studentId');
    await this.requireEnrolled(klass, target);
    const rows = await this.deps.notes.listAuthored(actor.publicId, klass.publicId, target);
    return rows
      .filter((row) => row.authorPublicId === actor.publicId)
      .map((row) => this.toNoteView(row));
  }

  // --- internals -----------------------------------------------------------

  private assertTeacher(actor: ActorContext): void {
    if (!isTeacherOrAdmin(actor.roles as never)) {
      // Unreachable via the RoleGuard; kept as defence in depth.
      throw new TeacherNotFoundError();
    }
  }

  /**
   * Load a class and enforce READ visibility. Missing / foreign / malformed
   * ids all produce the SAME not-found error (no existence disclosure).
   */
  private async loadReadableClass(actor: ActorContext, classId: unknown): Promise<ClassRecord> {
    if (!isPublicId(classId)) throw new TeacherNotFoundError();
    const klass = await this.deps.classes.findByPublicId(classId);
    if (!klass) throw new TeacherNotFoundError();
    if (!canReadClass(actor.publicId, actor.roles as never, klass.ownerPublicId)) {
      throw new TeacherNotFoundError();
    }
    return klass;
  }

  /** The student must already be on this class' roster. */
  private async requireEnrolled(klass: ClassRecord, studentPublicId: string): Promise<void> {
    const enrolled = await this.deps.enrollments.isEnrolled(klass.publicId, studentPublicId);
    if (!enrolled) throw new TeacherNotFoundError();
  }

  private requireId(value: unknown, field: string): string {
    if (!isPublicId(value)) throw new TeacherInvalidInputError(`${field} must be a valid id`);
    return value;
  }

  private requireTitle(value: unknown): string {
    if (typeof value !== 'string') throw new TeacherInvalidInputError('title is required');
    const title = value.trim();
    if (title.length < 1 || [...title].length > CLASS_TITLE_MAX) {
      throw new TeacherInvalidInputError('title is invalid');
    }
    return title;
  }

  private optionalTerm(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw new TeacherInvalidInputError('term is invalid');
    const term = value.trim();
    if (term.length === 0) return null;
    if ([...term].length > CLASS_TERM_MAX) throw new TeacherInvalidInputError('term is invalid');
    return term;
  }

  private optionalActivity(value: unknown): AssignmentActivityKind {
    if (value === undefined || value === null) return 'LESSON';
    if (typeof value !== 'string' || !ASSIGNABLE_ACTIVITIES.includes(value as never)) {
      throw new TeacherInvalidInputError('activity is invalid');
    }
    if (value === 'LEARN' && this.deps.learnEnabled === false) {
      throw new TeacherInvalidInputError('activity is not available');
    }
    if (value === 'TEST' && this.deps.testEnabled === false) {
      throw new TeacherInvalidInputError('activity is not available');
    }
    return value as AssignmentActivityKind;
  }

  /**
   * M8: class × item report for one lesson: per-student mastery, accuracy,
   * Learn completion and Test scores; per-item accuracy, mastery and weak flag.
   * Scoped to the caller's readable class and its roster only.
   */
  async lessonReport(
    actor: ActorContext,
    classId: unknown,
    lessonId: unknown,
    now: Date,
  ): Promise<LessonReportView> {
    this.assertTeacher(actor);
    const klass = await this.loadReadableClass(actor, classId);
    const lessonPublicId = this.requireId(lessonId, 'lessonId');
    if (!this.deps.reports) throw new TeacherNotFoundError();
    // One extra row tells a full page from a truncated one.
    const page = await this.deps.enrollments.listByClass(
      klass.publicId,
      BULK_ASSIGN_MAX_STUDENTS + 1,
    );
    const truncated = page.length > BULK_ASSIGN_MAX_STUDENTS;
    const roster = page.slice(0, BULK_ASSIGN_MAX_STUDENTS);
    const data = await this.deps.reports.lessonReportData(
      klass.publicId,
      lessonPublicId,
      roster.map((r) => r.studentPublicId),
    );
    if (!data) throw new TeacherNotFoundError();
    const report = buildLessonReport({
      students: roster.map((r) => ({ studentPublicId: r.studentPublicId, login: r.studentLogin })),
      items: data.items,
      evidence: data.evidence,
      mastery: data.mastery,
      activities: data.activities,
      tests: data.tests,
    });
    return {
      ...report,
      lesson: { id: data.lesson.publicId, title: data.lesson.title },
      classId: klass.publicId,
      rosterSize: roster.length,
      truncated,
      generatedAt: now,
    };
  }

  /** M8: attach validated focus items (subset of the lesson) to LEARN/TEST config. */
  private async withFocusItems(
    config: Record<string, unknown> | null,
    value: unknown,
    activity: AssignmentActivityKind,
    lessonPublicId: string,
  ): Promise<Record<string, unknown> | null> {
    if (value === undefined || value === null) return config;
    if (activity === 'LESSON') throw new TeacherInvalidInputError('focusItemIds is invalid');
    let ids: string[] | undefined;
    try {
      ids = parseFocusItemIds(value);
    } catch {
      throw new TeacherInvalidInputError('focusItemIds is invalid');
    }
    if (!ids || !this.deps.reports) throw new TeacherInvalidInputError('focusItemIds is invalid');
    const lessonItems = await this.deps.reports.lessonItemIds(lessonPublicId);
    if (ids.some((id) => !lessonItems.has(id))) {
      throw new TeacherInvalidInputError('focusItemIds must belong to the lesson');
    }
    return { ...(config ?? {}), focusItemIds: ids };
  }

  /** One source of focus items: the top-level field or (legacy) inside testConfig. */
  private focusInput(topLevel: unknown, embedded: unknown): unknown {
    const hasTop = topLevel !== undefined && topLevel !== null;
    if (hasTop && embedded !== undefined)
      throw new TeacherInvalidInputError('focusItemIds is invalid');
    return hasTop ? topLevel : embedded;
  }

  /**
   * M7: validate Test settings at assignment time; stored frozen on the assignment.
   * Focus items are split off so they always go through the lesson-membership
   * check in {@link withFocusItems}.
   */
  private optionalTestConfig(
    value: unknown,
    activity: AssignmentActivityKind,
  ): { config: Record<string, unknown> | null; focusItemIds: readonly string[] | undefined } {
    if (activity !== 'TEST') {
      if (value !== undefined && value !== null) {
        throw new TeacherInvalidInputError('testConfig is invalid');
      }
      return { config: null, focusItemIds: undefined };
    }
    try {
      const { focusItemIds, ...config } = parseTestConfig(value ?? {});
      return { config, focusItemIds };
    } catch (error) {
      if (error instanceof TestConfigError) throw new TeacherInvalidInputError(error.message);
      throw error;
    }
  }

  private optionalRepeat(value: unknown, activity: AssignmentActivityKind): boolean {
    if (value === undefined || value === null || value === false) return false;
    if (value !== true || activity === 'LESSON') {
      throw new TeacherInvalidInputError('repeat is invalid');
    }
    return true;
  }

  private optionalDueAt(value: unknown): Date | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw new TeacherInvalidInputError('dueAt must be ISO-8601');
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw new TeacherInvalidInputError('dueAt is invalid');
    return parsed;
  }

  private toClassView(row: ClassRecord): ClassView {
    return {
      publicId: row.publicId,
      title: row.title,
      term: row.term,
      createdAt: row.createdAt,
      enrollmentCount: row.enrollmentCount,
    };
  }

  private toAssignmentView(row: {
    completion?: { total: number; correct: number; completed: boolean; expired?: boolean };
    activityKind?: AssignmentActivityKind;
    cycle?: number;
    publicId: string;
    studentPublicId: string;
    lessonPublicId: string;
    lessonTitle: string;
    dueAt: Date | null;
    createdAt: Date;
  }): AssignmentView {
    return {
      completion: row.completion,
      activity: row.activityKind ?? 'LESSON',
      cycle: row.cycle ?? 1,
      id: row.publicId,
      studentId: row.studentPublicId,
      lessonId: row.lessonPublicId,
      lessonTitle: row.lessonTitle,
      dueAt: row.dueAt,
      createdAt: row.createdAt,
    };
  }

  private toNoteView(row: NoteRecord): NoteView {
    return {
      id: row.publicId,
      studentId: row.studentPublicId,
      title: row.title,
      body: row.body,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

/** Parse an optional `?days=` query value into a number (or undefined). */
export function parseDays(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d{1,4}$/.test(value)) return undefined;
  return Number(value);
}

export type { EvidenceWindow } from '../domain/teacher-policy';
