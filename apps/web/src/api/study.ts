/**
 * M6 — Learn study-session API client (`/student/study`).
 *
 * The server never returns answer keys before grading. Each answer carries a
 * stable submission token so a retry replays the SAME attempt.
 */
import { request } from './client';

export interface StudyProgress {
  totalItems: number;
  doneItems: number;
  remainingItems: number;
  questionsAnswered: number;
  questionLimit: number;
}

export interface StudySession {
  sessionId: string;
  lessonId: string;
  kind: 'LEARN' | 'TEST';
  status: 'ACTIVE' | 'FINALIZING' | 'FINALIZED' | 'COMPLETED' | 'ABANDONED';
  endReason: 'COMPLETED' | 'LIMIT' | 'EXPIRED' | 'UNAVAILABLE' | null;
  expiresAt: string;
  progress: StudyProgress;
  assignmentId: string | null;
}

export interface StudyQuestion {
  sessionId: string;
  questionId: string;
  position: number;
  mode: string;
  format: 'MULTIPLE_CHOICE' | 'TYPING' | string;
  prompt: string;
  options: string[] | null;
  expiresAt: string;
}

export type StudyNext =
  | { done: true; session: StudySession }
  | { done: false; question: StudyQuestion; session: StudySession };

export interface StudyAnswer {
  correct: boolean;
  feedback: 'CORRECT' | 'INCORRECT';
  expected: string;
  received: string;
  session: StudySession;
}

const seg = encodeURIComponent;

export const studyApi = {
  startLearn: (lessonId: string, assignmentId?: string | null) =>
    request<StudySession>('POST', '/student/study/learn', {
      lessonId,
      ...(assignmentId ? { assignmentId } : {}),
    }),
  session: (sessionId: string) =>
    request<StudySession>('GET', `/student/study/sessions/${seg(sessionId)}`),
  next: (sessionId: string) =>
    request<StudyNext>('POST', `/student/study/sessions/${seg(sessionId)}/next`),
  answer: (sessionId: string, questionId: string, submissionToken: string, answer: string) =>
    request<StudyAnswer>(
      'POST',
      `/student/study/sessions/${seg(sessionId)}/questions/${seg(questionId)}/answers`,
      { submissionToken, answer },
    ),
};

/** M7 — configurable Test. */
export interface TestConfig {
  version: 1;
  gradingPolicyVersion: 1;
  questionCount: number;
  formats: Array<'MULTIPLE_CHOICE' | 'TYPING'>;
  typingMode: 'VI_TO_ZH' | 'ZH_TO_PINYIN';
  script: 'SIMPLIFIED_ONLY' | 'ACCEPT_TRADITIONAL';
}

export interface TestQuestion {
  questionId: string;
  position: number;
  mode: string;
  format: 'MULTIPLE_CHOICE' | 'TYPING' | string;
  prompt: string;
  options: string[] | null;
  draft: string | null;
}

export interface TestScore {
  totalQuestions: number;
  answered: number;
  correct: number;
  points: number;
  maxPoints: number;
  percent: number | null;
}

export interface TestResultQuestion {
  questionId: string;
  position: number;
  prompt: string;
  format: string;
  submitted: string;
  expected: string;
  correct: boolean;
  feedback: 'CORRECT' | 'INCORRECT' | 'UNANSWERED' | string;
}

export interface TestView {
  sessionId: string;
  lessonId: string;
  assignmentId: string | null;
  kind: 'TEST';
  status: 'ACTIVE' | 'FINALIZING' | 'FINALIZED' | string;
  expiresAt: string;
  config: TestConfig;
  questions: TestQuestion[];
  result: { score: TestScore; questions: TestResultQuestion[] } | null;
}

export const testApi = {
  start: (lessonId: string, assignmentId?: string | null) =>
    request<TestView>('POST', '/student/study/tests', {
      lessonId,
      ...(assignmentId ? { assignmentId } : {}),
    }),
  get: (sessionId: string) => request<TestView>('GET', `/student/study/tests/${seg(sessionId)}`),
  draft: (sessionId: string, questionId: string, answer: string | null, keepalive = false) =>
    request<{ saved: boolean }>(
      'POST',
      `/student/study/tests/${seg(sessionId)}/questions/${seg(questionId)}/draft`,
      { answer },
      { keepalive },
    ),
  submit: (sessionId: string, submissionToken: string) =>
    request<TestView>('POST', `/student/study/tests/${seg(sessionId)}/submit`, { submissionToken }),
};

/** M8 — the student's own progress for one lesson. */
export interface LessonProgress {
  lessonId: string;
  summary: { NEW: number; LEARNING: number; FAMILIAR: number; MASTERED: number };
  learnCompleted: number;
  items: Array<{
    itemId: string;
    simplified: string | null;
    pinyin: string | null;
    meaning: string | null;
    state: 'NEW' | 'LEARNING' | 'FAMILIAR' | 'MASTERED';
    dueAt: string | null;
  }>;
  tests: Array<{
    sessionId: string;
    correct: number;
    total: number;
    percent: number | null;
    finalizedAt: string;
  }>;
}

export const progressApi = {
  lesson: (lessonId: string) =>
    request<LessonProgress>('GET', `/student/study/lessons/${seg(lessonId)}/progress`),
};
