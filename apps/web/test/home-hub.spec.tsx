jest.mock('../src/config/public-config', () => ({ getPublicConfig: () => ({ apiBaseUrl: '' }) }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { HAN_NGU_URL, HomeHub } from '../src/home/HomeHub';

const noop = () => {};
const hub = (signedIn: boolean, isAdmin = false) =>
  renderToStaticMarkup(
    <HomeHub
      signedIn={signedIn}
      isAdmin={isAdmin}
      onTools={noop}
      onDictionary={noop}
      onLogin={noop}
      onLogout={noop}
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

  it('HUB-ONLY-01: signed-in accounts get only the three sections, specialties and sign-out', () => {
    const html = hub(true);
    expect(html.match(/<h2>/g)).toHaveLength(3);
    expect(html).toContain('>Tra từ<');
    expect(html).toContain('>Tiếng Trung chuyên ngành</button>');
    expect(html).toContain('>Đăng xuất</button>');
    expect(html).not.toContain('>Đăng nhập</button>');
    expect(html).not.toContain('Quản lý từ điển');
    expect(html).not.toMatch(/Lớp học|giáo viên|Không gian|Hôm nay/);
  });

  it('HUB-ONLY-01: only admins are offered dictionary management', () => {
    const html = hub(true, true);
    expect(html.match(/<h2>/g)).toHaveLength(3);
    expect(html).toContain('>Quản lý từ điển</button>');
    expect(html).not.toMatch(/Lớp học|giáo viên|Không gian|Hôm nay/);
  });

  it('HUB-ONLY-01: the app root no longer mounts the retired workspaces', () => {
    const app = readFileSync(join(__dirname, '../src/App.tsx'), 'utf8');
    for (const retired of [
      'TeacherWorkspace',
      'StudentWorkspace',
      'TodayScreen',
      'ExerciseScreen',
      'ResultScreen',
      'LessonReader',
      'PreviewEntry',
    ])
      expect(app).not.toContain(retired);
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
    expect(page).not.toContain('Không gian học tập');
  });

  it('embeds all 76 lessons and 760 words with no duplicate meaning inside a lesson', () => {
    const lessons = books.flat();
    expect(books).toHaveLength(6);
    expect(lessons).toHaveLength(76);
    expect(lessons.reduce((n, l) => n + l.words.length, 0)).toBe(760);
    for (const l of lessons) expect(new Set(l.words.map((w) => w[2])).size).toBe(l.words.length);
  });

  it('LESSON-RICH-01…06: rich lessons carry consistent rich sections', () => {
    type Drill = {
      t: string;
      o?: string[];
      a: number | string | string[];
      w?: string[];
      say?: string;
    };
    type Rich = {
      n: number;
      goals?: string[];
      words: Array<[string, string, string, { hv?: string; ex?: string[] }?]>;
      grammarPoints?: Array<{ examples: string[][] }>;
      talk?: Array<{ speakers: string[]; lines: Array<[number, string, string, string]> }>;
      hanzi?: Array<{ ch: string; strokes: number }>;
      drills?: Drill[];
      pairs?: string[][][];
    };
    const lessons = books.flat() as unknown as Rich[];
    const rich = lessons.filter((l) => l.goals);
    expect(rich.map((l) => l.n)).toEqual([
      ...Array.from({ length: 30 }, (_, k) => k + 1),
      ...Array.from({ length: 10 }, (_, k) => k + 1),
      ...Array.from({ length: 10 }, (_, k) => k + 11),
      ...Array.from({ length: 13 }, (_, k) => k + 1),
    ]);
    expect(lessons.slice(0, 63).every((l) => l.goals)).toBe(true);
    for (const l of rich) {
      expect(l.grammarPoints?.length).toBeGreaterThanOrEqual(3);
      expect(l.talk?.length).toBeGreaterThanOrEqual(2);
      expect(l.drills?.length).toBeGreaterThanOrEqual(10);
      for (const w of l.words) expect(w[3]?.ex).toHaveLength(3);
      for (const g of l.grammarPoints ?? []) for (const e of g.examples) expect(e).toHaveLength(3);
      for (const sc of l.talk ?? [])
        for (const [sp] of sc.lines) expect(sc.speakers[sp]).toBeTruthy();
      for (const h of l.hanzi ?? []) expect(h.strokes).toBeGreaterThan(0);
      for (const d of l.drills ?? []) {
        if (d.t === 'order') expect(d.w?.every((x) => String(d.a).includes(x))).toBe(true);
        if (d.t === 'order') expect(d.w?.join('').length).toBe(String(d.a).length);
        if (d.t === 'choice' || d.t === 'listen')
          expect(typeof d.a === 'number' && d.a >= 0 && d.a < (d.o?.length ?? 0)).toBe(true);
        if (d.t === 'text')
          expect(typeof d.a === 'string' || (Array.isArray(d.a) && d.a.length > 0)).toBe(true);
      }
    }
    expect(lessons.filter((l) => !l.goals).every((l) => l.words.every((w) => w.length === 3))).toBe(
      true,
    );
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
