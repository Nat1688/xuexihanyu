jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { renderToStaticMarkup } from 'react-dom/server';

import { ApiError } from '../src/api/client';
import { studyApi } from '../src/api/study';
import { teacherApi } from '../src/api/teacher';
import { learnError } from '../src/study/learn-errors';
import { LearnSession } from '../src/study/LearnSession';

const SESSION = '11111111-1111-4111-8111-111111111111';
const QUESTION = '22222222-2222-4222-8222-222222222222';
const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';

function okFetch(body: unknown) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response);
}

describe('M6 Learn session (Vietnamese UI)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { cookie: 'clp_csrf=synthetic' },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('renders a Vietnamese loading state with no English and no answer key', () => {
    const html = renderToStaticMarkup(
      <LearnSession
        lessonId="lesson"
        lessonTitle="Chào hỏi"
        assignmentId={ASSIGNMENT}
        onExit={() => undefined}
        onExpired={() => undefined}
      />,
    );
    for (const text of ['Học thích ứng (Learn)', 'Bài được giao', 'Chào hỏi', 'Quay lại'])
      expect(html).toContain(text);
    expect(html).not.toMatch(/\b(Loading|Back|Answer|Submit|Correct)\b/);
    expect(html).not.toContain('answerKey');
  });

  it('maps API failures to Vietnamese messages', () => {
    expect(learnError(new ApiError(404, 'NOT_FOUND', 'x'))).toContain('Không tìm thấy phiên học');
    expect(learnError(new ApiError(409, 'CONFLICT', 'x'))).toContain('đã được trả lời');
    expect(learnError(new Error('offline'))).toContain('không bị tính hai lần');
  });

  it('starts Learn for an assignment and posts answers with the stable token (CSRF)', async () => {
    const fetch = okFetch({ sessionId: SESSION });
    await studyApi.startLearn('lesson', ASSIGNMENT);
    expect(fetch.mock.calls[0][0]).toBe('/student/study/learn');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      lessonId: 'lesson',
      assignmentId: ASSIGNMENT,
    });
    expect((fetch.mock.calls[0][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'synthetic',
    );

    await studyApi.startLearn('lesson');
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ lessonId: 'lesson' });

    await studyApi.next(SESSION);
    expect(fetch.mock.calls[2][0]).toBe(`/student/study/sessions/${SESSION}/next`);

    await studyApi.answer(SESSION, QUESTION, ATTEMPT, '你好');
    expect(fetch.mock.calls[3][0]).toBe(
      `/student/study/sessions/${SESSION}/questions/${QUESTION}/answers`,
    );
    expect(JSON.parse(String(fetch.mock.calls[3][1]?.body))).toEqual({
      submissionToken: ATTEMPT,
      answer: '你好',
    });
  });
});

describe('M6 teacher assignment API', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { cookie: 'clp_csrf=synthetic' },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps the CP-06 body for LESSON and adds activity/repeat only for LEARN', async () => {
    const fetch = okFetch({});
    await teacherApi.assign('c', 's', 'l', null);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      studentId: 's',
      lessonId: 'l',
      dueAt: null,
    });
    await teacherApi.assign('c', 's', 'l', null, { activity: 'LEARN', repeat: true });
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({
      studentId: 's',
      lessonId: 'l',
      dueAt: null,
      activity: 'LEARN',
      repeat: true,
    });
    await teacherApi.bulkAssign('c/1', {
      lessonId: 'l',
      dueAt: null,
      activity: 'LEARN',
      studentIds: ['s'],
    });
    expect(fetch.mock.calls[2][0]).toBe('/teacher/classes/c%2F1/assignments/bulk');
  });
});
