jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { renderToStaticMarkup } from 'react-dom/server';

import { ApiError } from '../src/api/client';
import { testApi } from '../src/api/study';
import { teacherApi } from '../src/api/teacher';
import { testError } from '../src/study/learn-errors';
import { TestSession } from '../src/study/TestSession';

const SESSION = '11111111-1111-4111-8111-111111111111';
const QUESTION = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';

function okFetch(body: unknown) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response);
}

describe('M7 Test screen (Vietnamese UI)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { cookie: 'clp_csrf=synthetic' },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('renders a Vietnamese loading state with no English', () => {
    const html = renderToStaticMarkup(
      <TestSession
        lessonId="lesson"
        lessonTitle="Chào hỏi"
        assignmentId="a"
        onExit={() => undefined}
        onExpired={() => undefined}
      />,
    );
    for (const text of ['Bài kiểm tra', 'Bài được giao', 'Chào hỏi', 'Đang chuẩn bị bài kiểm tra'])
      expect(html).toContain(text);
    expect(html).not.toMatch(/\b(Loading|Submit|Score|Back)\b/);
  });

  it('maps Test API failures to Vietnamese messages', () => {
    expect(testError(new ApiError(409, 'X', 'x'))).toContain('đã được nộp');
    expect(testError(new ApiError(410, 'X', 'x'))).toContain('đã đóng');
    expect(testError(new Error('offline'))).toContain('không bị nộp hai lần');
  });

  it('calls the Test endpoints with CSRF and the stable submission token', async () => {
    const fetch = okFetch({});
    await testApi.start('lesson', 'a');
    expect(fetch.mock.calls[0][0]).toBe('/student/study/tests');
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      lessonId: 'lesson',
      assignmentId: 'a',
    });
    await testApi.draft(SESSION, QUESTION, null);
    expect(fetch.mock.calls[1][0]).toBe(
      `/student/study/tests/${SESSION}/questions/${QUESTION}/draft`,
    );
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ answer: null });
    await testApi.submit(SESSION, ATTEMPT);
    expect(fetch.mock.calls[2][0]).toBe(`/student/study/tests/${SESSION}/submit`);
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toEqual({
      submissionToken: ATTEMPT,
    });
    expect((fetch.mock.calls[2][1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'synthetic',
    );
  });

  it('teacher sends Test settings only for TEST assignments', async () => {
    const fetch = okFetch({});
    const settings = {
      questionCount: 5,
      formats: ['TYPING' as const],
      typingMode: 'ZH_TO_PINYIN' as const,
      script: 'SIMPLIFIED_ONLY' as const,
    };
    await teacherApi.assign('c', 's', 'l', null, { activity: 'TEST', testConfig: settings });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      studentId: 's',
      lessonId: 'l',
      dueAt: null,
      activity: 'TEST',
      testConfig: settings,
    });
    await teacherApi.assign('c', 's', 'l', null, { activity: 'LEARN', testConfig: settings });
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).not.toHaveProperty('testConfig');
  });
});
