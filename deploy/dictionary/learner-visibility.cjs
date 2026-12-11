'use strict';
/**
 * DICT-OPEN-01 real-PostgreSQL check of the learner dictionary predicate.
 *
 * Creates a brand-new PostgreSQL 17 cluster in a new temp directory on
 * 127.0.0.1:55442, applies the repo migrations, imports a synthetic document
 * and checks what learners (internal=false) and ADMIN (internal=true) see.
 * Never connects to any other database. The cluster is stopped and its
 * directory removed at the end. Needs `npm run build -w @clp/api` first.
 *
 *   node deploy/dictionary/learner-visibility.cjs
 */
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  cp = require('node:child_process'),
  net = require('node:net'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../..');
const bin = process.env.PG17_BIN || 'C:/Program Files/PostgreSQL/17/bin';
const exe = (name) => path.join(bin, process.platform === 'win32' ? name + '.exe' : name);
const PORT = 55442;
const owned = fs.mkdtempSync(path.join(os.tmpdir(), 'dict-open-01-'));
const data = path.join(owned, 'data');
const password = crypto.randomBytes(32).toString('hex');
const url = `postgresql://clp_dict_open:${password}@127.0.0.1:${PORT}/clp_dict_open?schema=public&connection_limit=3`;
const run = (file, args, options = {}) => {
  const p = cp.spawnSync(file, args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
  if (p.status !== 0)
    throw new Error(
      'COMMAND_FAILED: ' + path.basename(file) + ' ' + (p.stderr || '').slice(0, 400),
    );
  return (p.stdout || '').trim();
};
const results = [];
const step = async (name, fn) => {
  await fn();
  results.push(name);
  console.log('PASS: ' + name);
};

async function main() {
  await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(PORT, '127.0.0.1', () => s.close(resolve));
  });
  assert.match(run(exe('postgres'), ['--version']), /\b17\./);
  let prisma,
    started = false;
  try {
    const pwfile = path.join(owned, 'pw.tmp');
    fs.writeFileSync(pwfile, password + '\n', { flag: 'wx', mode: 0o600 });
    try {
      run(exe('initdb'), [
        '-D',
        data,
        '-U',
        'clp_dict_open',
        '--encoding=UTF8',
        '--locale=C',
        '--auth-host=scram-sha-256',
        '--auth-local=scram-sha-256',
        '--pwfile=' + pwfile,
      ]);
    } finally {
      fs.unlinkSync(pwfile);
    }
    run(
      exe('pg_ctl'),
      [
        '-D',
        data,
        '-l',
        path.join(owned, 'pg.log'),
        '-o',
        `-h 127.0.0.1 -p ${PORT}`,
        '-w',
        'start',
      ],
      { stdio: 'ignore' },
    );
    started = true;
    run(
      exe('createdb'),
      ['-h', '127.0.0.1', '-p', String(PORT), '-U', 'clp_dict_open', 'clp_dict_open'],
      { env: { ...process.env, PGPASSWORD: password } },
    );
    const { PrismaClient } = require('@prisma/client');
    prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
    const [id] =
      await prisma.$queryRaw`SELECT current_database() AS db,inet_server_port() AS port,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public') AS tables`;
    assert.deepEqual([id.db, id.port, id.tables], ['clp_dict_open', PORT, 0]);
    run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: '1' },
    });

    const {
      DictionaryRepository,
    } = require('../../apps/api/dist/src/modules/dictionary/repository.js');
    const { parseImport } = require('../../apps/api/dist/src/modules/dictionary/domain.js');
    const repo = new DictionaryRepository(prisma);
    const admin = await prisma.user.create({
      data: {
        login: 'open-admin@example.invalid',
        loginNormalized: 'open-admin@example.invalid',
        state: 'ACTIVE',
        roles: { create: { role: 'ADMIN' } },
      },
    });
    const doc = {
      cats: ['Hải quan', 'Hợp đồng lao động – Từ vựng'],
      sources: ['https://example.invalid/open-a', 'https://example.invalid/open-b'],
      counts: [5, 2],
      entries: [
        ['报关', 'bàoguān', 'customs declaration', 'khai báo hải quan', [0]],
        ['关税', 'guānshuì', 'tariff', 'thuế quan', [0]],
        ['海关', 'hǎiguān', 'customs', 'hải quan', [0]],
        ['清关', 'qīngguān', 'customs clearance', 'thông quan', [0]],
        ['劳动合同', 'láodòng hétóng', 'labour contract', 'hợp đồng lao động', [1]],
        ['合同', 'hétóng', 'contract', 'hợp đồng', [0, 1]],
      ],
    };
    await repo.import(parseImport(Buffer.from(JSON.stringify(doc)), 'json'), 'open.json', admin.id);
    const learner = (q = '') =>
      repo.search({ q, sort: 'pinyin', limit: 50, includeDescendants: true }, false);
    const adminView = () =>
      repo.search({ q: '', sort: 'pinyin', limit: 50, includeDescendants: true }, true);
    const byChinese = async (c) =>
      (
        await prisma.$queryRaw`SELECT id,public_id::text AS "publicId" FROM dictionary_entries WHERE chinese=${c}`
      )[0];

    await step('fresh import is INTERNAL/UNVERIFIED with UNKNOWN source rights', async () => {
      const [s] =
        await prisma.$queryRaw`SELECT array_agg(DISTINCT publication) AS p,array_agg(DISTINCT verification) AS v,(SELECT array_agg(DISTINCT rights) FROM dictionary_sources) AS r FROM dictionary_entries`;
      assert.deepEqual([s.p, s.v, s.r], [['INTERNAL'], ['UNVERIFIED'], ['UNKNOWN']]);
    });
    await step(
      'learners see every internal, unverified entry (was 0 before DICT-OPEN-01)',
      async () => {
        const page = await learner();
        assert.equal(page.total, 6);
        assert.ok(
          page.items.every((i) => i.verification === 'UNVERIFIED'),
          'verification is returned for the badge',
        );
        assert.ok((await learner('hải quan')).items.some((i) => i.chinese === '海关'));
        const detail = await repo.detail((await byChinese('关税')).publicId, false, null);
        assert.equal(detail.chinese, '关税');
        const cats = await repo.categories(false);
        assert.equal(cats.find((c) => c.label === 'Hải quan').count, 5);
        const internalEntry = await byChinese('海关');
        assert.ok(
          (await repo.report(internalEntry.publicId, admin.id, 1, 'Kiểm tra bản dịch')).publicId,
        );
      },
    );
    await step('DRAFT and ARCHIVED entries stay hidden from learners', async () => {
      await prisma.$executeRaw`UPDATE dictionary_entries SET publication='DRAFT' WHERE chinese='关税'`;
      await prisma.$executeRaw`UPDATE dictionary_entries SET publication='ARCHIVED' WHERE chinese='清关'`;
      assert.equal((await learner()).total, 4);
      assert.equal((await repo.categories(false)).find((c) => c.label === 'Hải quan').count, 3);
      await assert.rejects(
        async () =>
          repo.report((await byChinese('关税')).publicId, admin.id, 1, 'Kiểm tra bản dịch'),
        (e) => e.status === 409,
      );
      await assert.rejects(
        async () => repo.detail((await byChinese('关税')).publicId, false, null),
        (e) => e.status === 404,
      );
      await assert.rejects(
        async () => repo.detail((await byChinese('清关')).publicId, false, null),
        (e) => e.status === 404,
      );
      assert.equal((await adminView()).total, 6);
    });
    await step('PUBLISHED+VERIFIED entries remain visible', async () => {
      await prisma.$executeRaw`UPDATE dictionary_entries SET publication='PUBLISHED',verification='VERIFIED' WHERE chinese='报关'`;
      const page = await learner();
      assert.equal(page.total, 4);
      assert.equal(page.items.find((i) => i.chinese === '报关').verification, 'VERIFIED');
    });
    await step(
      'a DENIED source withdraws its entries and category; CONFIRMED/UNKNOWN do not',
      async () => {
        await prisma.$executeRaw`UPDATE dictionary_sources SET rights='DENIED',updated_at=NOW() WHERE url='https://example.invalid/open-b'`;
        const page = await learner();
        assert.equal(page.total, 2);
        assert.ok(!page.items.some((i) => i.chinese === '劳动合同'));
        // mixed origins: 合同 also comes from the UNKNOWN source, still hidden
        assert.ok(!page.items.some((i) => i.chinese === '合同'));
        await assert.rejects(
          async () =>
            repo.report((await byChinese('合同')).publicId, admin.id, 1, 'Kiểm tra bản dịch'),
          (e) => e.status === 409,
        );
        const denied = (await byChinese('劳动合同')).publicId;
        await assert.rejects(
          () => repo.detail(denied, false, null),
          (e) => e.status === 404,
        );
        assert.ok(
          !(await repo.categories(false)).some((c) => c.label === 'Hợp đồng lao động – Từ vựng'),
        );
        assert.equal((await adminView()).total, 6);
      },
    );
    await step('an inactive category hides its entries from learners only', async () => {
      await prisma.$executeRaw`UPDATE dictionary_categories SET active=false WHERE label='Hải quan'`;
      assert.equal((await learner()).total, 0);
      assert.equal((await adminView()).total, 6);
    });
    await step('learner queries on a 25,000-entry internal corpus stay fast', async () => {
      const cjk = (n) =>
        String.fromCodePoint(0x4e00 + (n % 20000)) +
        String.fromCodePoint(0x4e00 + Math.floor(n / 20000) + 100);
      const big = {
        cats: ['Thương mại Xuất khẩu', 'Kế toán Nhập khẩu'],
        sources: ['https://example.invalid/perf-a', 'https://example.invalid/perf-b'],
        counts: [12500, 12500],
        entries: Array.from({ length: 25000 }, (_, n) => [
          cjk(n),
          'pin' + n,
          'term ' + n,
          'thuật ngữ số ' + n,
          [n % 2],
        ]),
      };
      await repo.import(
        parseImport(Buffer.from(JSON.stringify(big)), 'json'),
        'perf.json',
        admin.id,
      );
      await prisma.$executeRaw`ANALYZE`;
      const cat = (await repo.categories(false)).find((c) => c.label === 'Thương mại Xuất khẩu');
      const timed = async (name, fn) => {
        await fn();
        const t = performance.now();
        const r = await fn();
        const ms = Math.round(performance.now() - t);
        console.log(`  ${name}: ${ms} ms`);
        assert.ok(ms < 3000, name + ' too slow');
        return r;
      };
      assert.equal((await timed('search empty q', () => learner())).total, 25000);
      await timed('search term', () => learner('thuật ngữ số 1234'));
      await timed('search category', () =>
        repo.search(
          { q: '', sort: 'pinyin', limit: 20, includeDescendants: true, categoryId: cat.publicId },
          false,
        ),
      );
      await timed('categories', () => repo.categories(false));
    });
    await step('learner reads write nothing to learning tables', async () => {
      const [n] =
        await prisma.$queryRaw`SELECT (SELECT count(*)::int FROM learning_events)+(SELECT count(*)::int FROM mastery_projections)+(SELECT count(*)::int FROM exercise_sessions) AS n`;
      assert.equal(n.n, 0);
    });
  } finally {
    if (prisma) await prisma.$disconnect().catch(() => undefined);
    try {
      if (started)
        run(exe('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
    } finally {
      fs.rmSync(owned, { recursive: true, force: true });
    }
  }
  console.log(`DICT-OPEN-01 learner visibility: ${results.length}/8 PASS`);
}
main().catch((e) => {
  console.error('FAIL:', e && e.message);
  process.exit(1);
});
