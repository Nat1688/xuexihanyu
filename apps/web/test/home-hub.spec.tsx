jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { HAN_NGU_URL, HomeHub } from '../src/home/HomeHub';

const noop = () => {};
const hub = (signedIn: boolean, workspaceLabel: string | null = null) =>
  renderToStaticMarkup(
    <HomeHub
      signedIn={signedIn}
      workspaceLabel={workspaceLabel}
      onTools={noop}
      onDictionary={noop}
      onLogin={noop}
      onWorkspace={noop}
    />,
  );

describe('HANNGU-01 home hub', () => {
  it('shows exactly the three main sections and a sign-in action to visitors', () => {
    const html = hub(false);
    expect(html.match(/<h2>/g)).toHaveLength(3);
    for (const title of ['Giáo trình Hán ngữ', 'Công cụ học tập', 'Từ điển'])
      expect(html).toContain(title);
    expect(html).toContain(`href="${HAN_NGU_URL}"`);
    expect(html).toContain('Đăng nhập để tra từ');
    expect(html).toContain('>Đăng nhập</button>');
    expect(html).not.toMatch(/Lớp học|giáo viên/);
  });

  it('offers the existing workspace to signed-in accounts without listing it as a section', () => {
    const html = hub(true, 'Lớp học của tôi');
    expect(html.match(/<h2>/g)).toHaveLength(3);
    expect(html).toContain('>Lớp học của tôi</button>');
    expect(html).toContain('>Tra từ<');
    expect(html).not.toContain('>Đăng nhập</button>');
  });
});

describe('HANNGU-01 static Hán ngữ page', () => {
  const page = readFileSync(join(__dirname, '../public/han-ngu/index.html'), 'utf8');
  const books = JSON.parse(
    page.slice(
      page.indexOf('<script id="books" type="application/json">') + 43,
      page.indexOf('</script>'),
    ),
  ) as Array<Array<{ words: string[][]; audio: string[][]; extraAudio?: string[][] }>>;

  it('runs in site mode with media behind /han-ngu/media/', () => {
    expect(page).toContain('<html lang="vi" data-site data-media="/han-ngu/media/">');
    expect(page).toContain("fetch('/api/auth/session'");
    expect(page).toContain('href="/#tu-dien"');
    expect(page).toContain('href="/#cong-cu"');
  });

  it('embeds all 76 lessons and 516 words with no duplicate meaning inside a lesson', () => {
    const lessons = books.flat();
    expect(books).toHaveLength(6);
    expect(lessons).toHaveLength(76);
    expect(lessons.reduce((n, l) => n + l.words.length, 0)).toBe(516);
    for (const l of lessons) expect(new Set(l.words.map((w) => w[2])).size).toBe(l.words.length);
  });

  it('only references relative media paths that the gated location serves', () => {
    for (const l of books.flat())
      for (const [, src] of [...l.audio, ...(l.extraAudio ?? [])])
        expect(src).toMatch(/^audio\/[\w/-]+\.mp3$/);
    expect(page).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
});

describe('HANNGU-01 public page frame', () => {
  it('frames by shell class, not by the hidden home staying mounted under tools', () => {
    const css = readFileSync(join(__dirname, '../src/home/home-hub.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    expect(css).not.toMatch(/:has\(\.home-hub\)/);
    expect(css).toMatch(/\.clp-shell--hub > main \{\s*padding-bottom:/);
    const app = readFileSync(join(__dirname, '../src/App.tsx'), 'utf8');
    expect(app).toContain("'clp-shell clp-shell--hub'");
  });

  it('tools page offers a way back to the home page', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LearningTools } = require('../src/learning-tools/LearningTools');
    const html = renderToStaticMarkup(<LearningTools onClose={noop} closeLabel="← Trang chủ" />);
    expect(html).toContain('← Trang chủ');
    expect(html).not.toContain('Quay lại học tập');
    expect(renderToStaticMarkup(<LearningTools onClose={noop} />)).toContain('← Quay lại học tập');
  });
});
