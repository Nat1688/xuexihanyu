import { request } from './client';

/** CP-06 HTTP projections, not persistence models. IDs below are public UUIDs. */
export interface TeacherClass {
  classId: string;
  title: string;
  term: string | null;
  enrolled: number;
  createdAt: string;
}
export interface RosterStudent {
  studentId: string;
  login: string;
  displayName: string | null;
  enrolledAt: string;
}
/** M7: teacher-chosen Test settings (validated again by the server). */
export interface TestSettings {
  questionCount: number;
  formats: Array<'MULTIPLE_CHOICE' | 'TYPING'>;
  typingMode: 'VI_TO_ZH' | 'ZH_TO_PINYIN';
  script: 'SIMPLIFIED_ONLY' | 'ACCEPT_TRADITIONAL';
}

/** M6: what an assignment asks the student to do. */
export type AssignmentActivity = 'LESSON' | 'LEARN' | 'TEST';

export interface Assignment {
  completion?: { total: number; correct: number; completed: boolean; expired?: boolean };
  /** M6: absent on older servers = LESSON. */
  activity?: AssignmentActivity;
  cycle?: number;
  assignmentId: string;
  studentId: string;
  lessonId: string;
  lessonTitle: string;
  dueAt: string | null;
  createdAt: string;
}
export interface Progress {
  studentId: string;
  classId: string;
  evidence: {
    window: { from: string; to: string; days: number };
    totalEvents: number;
    attempts: number;
    correct: number;
    incorrect: number;
    accuracy: number | null;
    assignedLessons: number;
    itemsWithEvidence: number;
  };
  weakItems: Array<{
    itemId: string;
    state: string;
    correct: number;
    incorrect: number;
    dueAt: string | null;
  }>;
}
export interface StudentDetail {
  studentId: string;
  login: string;
  displayName: string | null;
  assignments: Assignment[];
  progress: Progress;
  recentEvidence: Array<{
    eventId: string;
    type: string;
    occurredAt: string;
    accepted: boolean | null;
    lessonId: string | null;
    itemId: string | null;
  }>;
}
/** M8: class × item lesson report. */
export type MasteryCounts = { NEW: number; LEARNING: number; FAMILIAR: number; MASTERED: number };
export interface LessonReport {
  classId: string;
  lesson: { id: string; title: string };
  rosterSize: number;
  /** The class has more students than the report covers (first 200 by enrolment). */
  truncated?: boolean;
  generatedAt: string;
  students: Array<{
    studentId: string;
    login: string;
    mastery: MasteryCounts & { items: number };
    attempts: number;
    accuracy: number | null;
    learn: { assigned: number; completed: number };
    test: {
      assigned: number;
      completed: number;
      /** Assigned Tests whose time ran out before submission (graded when reopened). */
      expired?: number;
      latest: {
        correct: number;
        total: number;
        percent: number | null;
        finalizedAt: string;
      } | null;
      best: number | null;
    };
  }>;
  items: Array<{
    itemId: string;
    simplified: string | null;
    pinyin: string | null;
    meaning: string | null;
    attempts: number;
    correct: number;
    accuracy: number | null;
    assessmentAttempts: number;
    assessmentAccuracy: number | null;
    studentsWithEvidence: number;
    mastery: MasteryCounts;
    weak: boolean;
  }>;
  matrix: Array<{ studentId: string; itemId: string; state: keyof MasteryCounts }>;
}

export interface ContentNode {
  publicId: string;
  title: string;
  slug: string;
  description: string | null;
  visibility: string;
  position: number;
}
const segment = encodeURIComponent;
const classPath = (classId: string) => `/teacher/classes/${segment(classId)}`;

export const teacherApi = {
  editClass: (classId: string, title: string, term: string | null) =>
    request<TeacherClass>('POST', `${classPath(classId)}/save`, { title, term }),
  overview: () =>
    request<{
      courses: number;
      classes: number;
      students: number;
      lessons: number;
      assignments: number;
      completed: number;
      pending: number;
    }>('GET', '/teacher/overview'),
  classes: () => request<{ classes: TeacherClass[] }>('GET', '/teacher/classes'),
  createClass: (title: string, term: string | null) =>
    request<TeacherClass>('POST', '/teacher/classes', { title, term }),
  roster: (classId: string) =>
    request<{ students: RosterStudent[] }>('GET', `${classPath(classId)}/roster`),
  detail: (classId: string, studentId: string) =>
    request<StudentDetail>('GET', `${classPath(classId)}/students/${segment(studentId)}`),
  assign: (
    classId: string,
    studentId: string,
    lessonId: string,
    dueAt: string | null,
    options?: { activity?: AssignmentActivity; repeat?: boolean; testConfig?: TestSettings },
  ) =>
    request<Assignment>('POST', `${classPath(classId)}/assignments`, {
      studentId,
      lessonId,
      dueAt,
      ...(options?.activity && options.activity !== 'LESSON' ? { activity: options.activity } : {}),
      ...(options?.repeat ? { repeat: true } : {}),
      ...(options?.activity === 'TEST' && options.testConfig
        ? { testConfig: options.testConfig }
        : {}),
    }),
  /** M6: one lesson + activity for several enrolled students in one request. */
  bulkAssign: (
    classId: string,
    input: {
      lessonId: string;
      dueAt: string | null;
      activity: AssignmentActivity;
      repeat?: boolean;
      testConfig?: TestSettings;
      focusItemIds?: string[];
      studentIds?: string[];
    },
  ) =>
    request<{
      created: Assignment[];
      skipped: Array<{ studentId: string; reason: 'ALREADY_ASSIGNED' }>;
    }>('POST', `${classPath(classId)}/assignments/bulk`, input),
  lessonReport: (classId: string, lessonId: string) =>
    request<LessonReport>('GET', `${classPath(classId)}/lessons/${segment(lessonId)}/report`),
  courses: () => request<ContentNode[]>('GET', '/content/courses'),
  units: (courseId: string) =>
    request<ContentNode[]>('GET', `/content/courses/${segment(courseId)}/units`),
  lessons: (unitId: string) =>
    request<ContentNode[]>('GET', `/content/units/${segment(unitId)}/lessons`),
};
