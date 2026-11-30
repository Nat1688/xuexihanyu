jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { renderToStaticMarkup } from 'react-dom/server';
import { DictionaryPicker } from '../src/curriculum/DictionaryPicker';
import { curriculumApi } from '../src/curriculum/api';

const document = {
  revision: 'rev-1',
  lesson: {
    publicId: 'lesson',
    title: 'Nghề nghiệp',
    slug: 'lesson',
    description: null,
    visibility: 'DRAFT',
    position: 0,
  },
  items: [],
};

describe('M3 DictionaryPicker (Vietnamese UI)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('renders a Vietnamese panel and asks to save first when the lesson has unsaved edits', () => {
    const html = renderToStaticMarkup(
      <DictionaryPicker
        lessonId="lesson"
        document={document}
        dirty
        onAdded={() => undefined}
        onExpired={() => undefined}
      />,
    );
    for (const text of [
      'Thêm từ từ điển',
      'Tìm chữ Hán, pinyin hoặc nghĩa',
      'Hãy lưu bài học trước khi thêm từ từ điển.',
      'Chọn từ để thêm',
    ])
      expect(html).toContain(text);
    expect(html).not.toMatch(/Add|Search|Dictionary/);
  });

  it('posts the selection with the lesson revision through the CSRF-protected API', async () => {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { cookie: 'clp_csrf=synthetic' },
    });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ...document, added: 1, skipped: 0 }),
    } as Response);
    const selection = {
      entryId: '11111111-1111-4111-8111-111111111111',
      senseId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      entryRevision: 3,
    };
    const result = await curriculumApi.addDictionaryItems('lesson/x', 'rev-1', [selection]);
    expect(fetch.mock.calls[0][0]).toBe('/content/lessons/lesson%2Fx/dictionary-items');
    expect(fetch.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': 'synthetic' },
    });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      revision: 'rev-1',
      senses: [selection],
    });
    expect(result.added).toBe(1);
  });
});
