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
