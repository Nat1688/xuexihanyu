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
  completion?: { total: number; correct: number; completed: boolean };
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
      studentIds?: string[];
    },
  ) =>
    request<{
      created: Assignment[];
      skipped: Array<{ studentId: string; reason: 'ALREADY_ASSIGNED' }>;
    }>('POST', `${classPath(classId)}/assignments/bulk`, input),
  courses: () => request<ContentNode[]>('GET', '/content/courses'),
  units: (courseId: string) =>
    request<ContentNode[]>('GET', `/content/courses/${segment(courseId)}/units`),
  lessons: (unitId: string) =>
    request<ContentNode[]>('GET', `/content/units/${segment(unitId)}/lessons`),
};
