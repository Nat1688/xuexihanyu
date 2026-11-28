jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { renderToStaticMarkup } from 'react-dom/server';

import { progressApi } from '../src/api/study';
import { teacherApi } from '../src/api/teacher';
import { LessonProgressView } from '../src/study/LessonProgress';
import { LessonReportPanel } from '../src/teacher/LessonReport';

function okFetch(body: unknown) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => body,
  } as Response);
}

describe('M8 report and progress (Vietnamese UI)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { cookie: 'clp_csrf=synthetic' },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('renders the teacher report panel and the student progress view in Vietnamese', () => {
    jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
    const report = renderToStaticMarkup(
      <LessonReportPanel classId="c" onExpired={() => undefined} />,
    );
    expect(report).toContain('Báo cáo bài học');
    expect(report).toContain('giao ôn tập đúng các');
    const progress = renderToStaticMarkup(
      <LessonProgressView
        lessonId="l"
        lessonTitle="Chào hỏi"
        onExit={() => undefined}
        onExpired={() => undefined}
      />,
    );
    for (const text of ['Tiến độ bài học', 'Chào hỏi', 'Đang tải tiến độ', 'Quay lại'])
      expect(progress).toContain(text);
    expect(report + progress).not.toMatch(/\b(Report|Progress|Loading|Back)\b/);
  });

  it('calls the report, progress and targeted bulk endpoints', async () => {
    const fetch = okFetch({ created: [], skipped: [] });
    await teacherApi.lessonReport('c/1', 'l');
    expect(fetch.mock.calls[0][0]).toBe('/teacher/classes/c%2F1/lessons/l/report');
    await progressApi.lesson('l/2');
    expect(fetch.mock.calls[1][0]).toBe('/student/study/lessons/l%2F2/progress');
    await teacherApi.bulkAssign('c', {
      lessonId: 'l',
      dueAt: null,
      activity: 'LEARN',
      repeat: true,
      focusItemIds: ['i1', 'i2'],
    });
    expect(JSON.parse(String(fetch.mock.calls[2][1]?.body))).toEqual({
      lessonId: 'l',
      dueAt: null,
      activity: 'LEARN',
      repeat: true,
      focusItemIds: ['i1', 'i2'],
    });
  });
});
