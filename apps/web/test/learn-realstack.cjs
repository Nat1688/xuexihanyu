/* M6/M7 real-browser acceptance for the Learn study workspace and the configurable Test.
 * Synthetic identities only.
 * Uses a FRESH database `clp_learn_m6` on the isolated local PostgreSQL 17 cluster
 * (127.0.0.1:55417, never 5432), the compiled API (LEARN_ENABLED=true, evidence v2,
 * mastery rule v2) and the Vite dev server. The student flow runs through the web UI.
 * Usage: NODE_PATH=<playwright node_modules> LEARN_M6_DISPOSABLE=YES node learn-realstack.cjs <evidence-dir>
 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');

const root = path.resolve(__dirname, '../../..');
const output = process.argv[2];
const bin = 'C:/Program Files/PostgreSQL/17/bin';
const dbName = 'clp_learn_m6';
const dbPort = 55417;
const apiPort = 3123;
const webPort = 5208;
const origin = `http://127.0.0.1:${webPort}`;
const url = `postgresql://clp_m0@127.0.0.1:${dbPort}/${dbName}?schema=public`;
const accountPassword = crypto.randomBytes(18).toString('hex');
const results = [];
let prisma, app, vite, browser;

async function step(name, fn) {
  await fn();
  results.push({ name, status: 'PASS' });
  console.log(`LEARN-M6 PASS: ${name}`);
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  assert.equal(process.env.LEARN_M6_DISPOSABLE, 'YES');
  assert.ok(output && path.isAbsolute(output), 'absolute evidence dir required');
  fs.mkdirSync(output, { recursive: true });
  const psql = (sql) =>
    cp.execFileSync(
      path.join(bin, 'psql.exe'),
      ['-h', '127.0.0.1', '-p', String(dbPort), '-U', 'clp_m0', '-d', 'postgres', '-q', '-c', sql],
      { stdio: 'ignore' },
    );
  psql(`DROP DATABASE IF EXISTS ${dbName}`);
  psql(`CREATE DATABASE ${dbName}`);
  await step('fresh isolated database with every migration', async () => {
    cp.execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js', { paths: [root] }), 'migrate', 'deploy'],
      {
        cwd: root,
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'ignore',
      },
    );
  });

  prisma = new PrismaClient({ datasources: { db: { url } } });
  const { ScryptPasswordHasher } = require(
    path.join(root, 'apps/api/dist/src/modules/identity/infrastructure/scrypt-password-hasher.js'),
  );
  const hash = await new ScryptPasswordHasher().hash(accountPassword);
  const user = (login, role) =>
    prisma.user.create({
      data: {
        login: `${login}@example.invalid`,
        loginNormalized: `${login}@example.invalid`,
        state: 'ACTIVE',
        roles: { create: { role } },
        credential: {
          create: { algorithm: hash.algorithm, parameters: hash.parameters, hash: hash.hash },
        },
      },
    });
  const teacher = await user('teacher.learn', 'TEACHER');
  const student = await user('student.learn', 'STUDENT');
  const course = await prisma.course.create({
    data: {
      slug: 'learn-m6',
      title: 'Tiếng Trung M6',
      authorId: teacher.id,
      visibility: 'PUBLISHED',
    },
  });
  const unit = await prisma.unit.create({
    data: { slug: 'u', title: 'Chương 1', courseId: course.id, visibility: 'PUBLISHED' },
  });
  const lesson = await prisma.lesson.create({
    data: { slug: 'l', title: 'Bài 1 · Chào hỏi', unitId: unit.id, visibility: 'PUBLISHED' },
  });
  for (const [position, [simplified, pinyin, meaning]] of [
    ['你好', 'nǐ hǎo', 'xin chào'],
    ['谢谢', 'xièxie', 'cảm ơn'],
  ].entries()) {
    const item = await prisma.learningItem.create({
      data: { kind: 'VOCABULARY', simplified, pinyin, meaning, authorId: teacher.id },
    });
    await prisma.lessonLearningItem.create({
      data: { lessonId: lesson.id, learningItemId: item.id, position },
    });
  }
  const klass = await prisma.teachingClass.create({
    data: { ownerId: teacher.id, title: 'Lớp M6' },
  });
  await prisma.classEnrollment.create({ data: { classId: klass.id, studentId: student.id } });
  await prisma.courseApplication.create({
    data: {
      studentId: student.id,
      courseId: course.id,
      status: 'APPROVED',
      decidedAt: new Date(),
      reviewerId: teacher.id,
      classId: klass.id,
    },
  });

  Object.assign(process.env, {
    DATABASE_URL: url,
    NODE_ENV: 'test',
    API_PORT: String(apiPort),
    SPA_ORIGIN: origin,
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: String(dbPort),
    POSTGRES_DB: dbName,
    POSTGRES_USER: 'clp_m0',
    // The isolated cluster uses local trust auth; a random value satisfies config validation.
    POSTGRES_PASSWORD: crypto.randomBytes(12).toString('hex'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    CSRF_SECRET: crypto.randomBytes(32).toString('hex'),
    SESSION_TTL_MINUTES: '60',
    LC03B_PREVIEW_ENABLED: 'false',
    LEARN_ENABLED: 'true',
    EVIDENCE_SCHEMA_VERSION: '2',
    MASTERY_RULE_VERSION: '2',
    TEST_ENABLED: 'true',
    TZ: 'UTC',
  });
  require('reflect-metadata');
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require(path.join(root, 'apps/api/dist/src/app.module.js'));
  app = await NestFactory.create(AppModule, { logger: false });
  app.enableCors({
    origin: [origin],
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Request-Id'],
  });
  await app.listen(apiPort, '127.0.0.1');
  vite = cp.spawn(
    process.execPath,
    [
      path.join(
        path.dirname(require.resolve('vite/package.json', { paths: [root] })),
        'bin/vite.js',
      ),
      '--host',
      '127.0.0.1',
      '--port',
      String(webPort),
      '--strictPort',
    ],
    {
      cwd: path.join(root, 'apps/web'),
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}`,
      },
      windowsHide: true,
      stdio: 'ignore',
    },
  );
  let ready = false;
  for (let i = 0; i < 200 && !ready; i++) {
    try {
      ready = (await fetch(origin)).ok;
    } catch {}
    if (!ready) await pause(100);
  }
  assert.ok(ready, 'Vite started');

  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: true,
  });
  async function login(page, name, heading) {
    await page.goto(origin);
    await page.getByLabel('Tên đăng nhập', { exact: true }).fill(`${name}@example.invalid`);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(accountPassword);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
  }
  async function call(page, route, method = 'GET', data) {
    return page.evaluate(
      async ({ base, route, method, data }) => {
        const headers = { 'Content-Type': 'application/json' };
        const csrf = document.cookie
          .split(';')
          .map((p) => p.trim())
          .find((p) => p.startsWith('clp_csrf='));
        if (csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf.slice(9));
        const res = await fetch(base + route, {
          method,
          headers,
          credentials: 'include',
          body: data ? JSON.stringify(data) : undefined,
        });
        return { status: res.status, body: await res.json().catch(() => null) };
      },
      { base: `http://127.0.0.1:${apiPort}`, route, method, data },
    );
  }

  const tPage = await (
    await browser.newContext({ viewport: { width: 1280, height: 900 } })
  ).newPage();
  let assignmentId;
  await step('teacher assigns Learn to the whole class (bulk API, CSRF)', async () => {
    await login(tPage, 'teacher.learn', 'Không gian giảng dạy');
    const res = await call(tPage, `/teacher/classes/${klass.publicId}/assignments/bulk`, 'POST', {
      lessonId: lesson.publicId,
      activity: 'LEARN',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.created.length, 1);
    assert.equal(res.body.created[0].activity, 'LEARN');
    assignmentId = res.body.created[0].assignmentId;
    const again = await call(tPage, `/teacher/classes/${klass.publicId}/assignments/bulk`, 'POST', {
      lessonId: lesson.publicId,
      activity: 'LEARN',
    });
    assert.equal(again.body.skipped.length, 1);
  });

  const sPage = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  const consoleErrors = [];
  sPage.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  await step('student sees the Learn assignment in Vietnamese', async () => {
    await login(sPage, 'student.learn', 'Không gian học viên');
    // The pre-login /auth/me probe answers 401 by design; collect errors after sign-in only.
    consoleErrors.length = 0;
    await sPage.getByText('Bài được giao', { exact: true }).first().click();
    await sPage.getByText('Học thích ứng (Learn)').first().waitFor();
    await sPage.getByText('Chưa hoàn thành', { exact: false }).first().waitFor();
    await sPage.screenshot({ path: path.join(output, '01-assignment-list.png'), fullPage: true });
  });

  await step('student completes Learn through the UI (MCQ then typing)', async () => {
    await sPage.getByRole('button', { name: 'Bắt đầu Learn' }).click();
    const formats = [];
    for (let i = 0; i < 12; i++) {
      const done = sPage.getByRole('heading', { name: 'Hoàn thành!' });
      const question = sPage.locator('.learn__question');
      await Promise.race([done.waitFor(), question.waitFor()]);
      if (await done.isVisible()) break;
      const latest = await prisma.answerSession.findFirst({
        where: { actorId: student.id, studySessionId: { not: null } },
        orderBy: { createdAt: 'desc' },
      });
      const typing = await sPage.getByText('Gõ chữ Hán cho nghĩa sau').isVisible();
      formats.push(typing ? 'TYPING' : 'MCQ');
      if (i === 0)
        await sPage.screenshot({ path: path.join(output, '02-mcq.png'), fullPage: true });
      if (typing) {
        if (!formats.slice(0, -1).includes('TYPING'))
          await sPage.screenshot({ path: path.join(output, '03-typing.png'), fullPage: true });
        await sPage.getByLabel('Câu trả lời của bạn').fill(latest.answerKey);
        await sPage.getByRole('button', { name: 'Kiểm tra' }).click();
      } else {
        await sPage.getByRole('button', { name: latest.answerKey, exact: true }).click();
      }
      await sPage.getByText('Chính xác!').waitFor();
      await sPage.getByRole('button', { name: 'Tiếp tục' }).click();
      // Wait until the graded feedback is gone (next question rendered or session done).
      await sPage.getByText('Chính xác!').waitFor({ state: 'hidden' });
    }
    await sPage.getByRole('heading', { name: 'Hoàn thành!' }).waitFor();
    assert.deepEqual(formats, ['MCQ', 'MCQ', 'TYPING', 'TYPING']);
    // Regression: the UI start (StrictMode double effect) produced ONE session.
    assert.equal(await prisma.studySession.count({ where: { actorId: student.id } }), 1);
    await sPage.screenshot({ path: path.join(output, '04-completed.png'), fullPage: true });
    await sPage.getByRole('button', { name: 'Xong' }).click();
    await sPage.getByText('2/2 mục đã thuộc').first().waitFor();
    await sPage.getByText('Đã hoàn thành', { exact: false }).first().waitFor();
    await sPage.screenshot({ path: path.join(output, '05-assignment-done.png'), fullPage: true });
  });

  await step('evidence, mastery v2 and teacher completion agree', async () => {
    const events = await prisma.learningEvent.findMany({ where: { actorId: student.id } });
    assert.equal(events.length, 4);
    for (const e of events) {
      assert.equal(e.schemaVersion, 2);
      assert.equal(e.metadata.activity, 'LEARN');
    }
    const rows = await prisma.masteryProjection.findMany({ where: { actorId: student.id } });
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.ruleVersion === 2 && r.state === 'LEARNING'));
    const list = await call(
      tPage,
      `/teacher/classes/${klass.publicId}/students/${student.publicId}/assignments`,
    );
    const row = list.body.assignments.find((a) => a.assignmentId === assignmentId);
    assert.deepEqual(row.completion, { total: 2, correct: 2, completed: true });
    assert.deepEqual(consoleErrors, []);
  });

  let testAssignmentId;
  await step('M7: teacher assigns a configured Test to the class', async () => {
    const res = await call(tPage, `/teacher/classes/${klass.publicId}/assignments/bulk`, 'POST', {
      lessonId: lesson.publicId,
      activity: 'TEST',
      testConfig: { questionCount: 2, formats: ['MULTIPLE_CHOICE', 'TYPING'] },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.created[0].activity, 'TEST');
    testAssignmentId = res.body.created[0].assignmentId;
  });

  const testQuestions = () =>
    prisma.answerSession.findMany({
      where: { actorId: student.id, studySession: { kind: 'TEST' } },
      orderBy: { position: 'asc' },
    });
  await step(
    'M7: student drafts answers; a reload resumes the same drafts; no key is shown',
    async () => {
      await sPage.reload();
      await sPage.getByText('Bài được giao', { exact: true }).first().click();
      await sPage.getByRole('button', { name: 'Làm bài kiểm tra' }).click();
      await sPage.getByRole('button', { name: 'Nộp bài kiểm tra' }).waitFor();
      const [q1] = await testQuestions();
      assert.equal(q1.format, 'MULTIPLE_CHOICE');
      const body = await sPage.locator('section[aria-label="Bài kiểm tra"]').innerText();
      assert.ok(!body.includes('Đáp án:'), 'no answer before submission');
      await sPage.getByRole('radio', { name: q1.answerKey, exact: true }).click();
      await sPage.getByText('Đang lưu…').waitFor({ state: 'hidden' });
      await sPage.screenshot({ path: path.join(output, '06-test-draft.png'), fullPage: true });
      await sPage.reload();
      await sPage.getByText('Bài được giao', { exact: true }).first().click();
      await sPage.getByRole('button', { name: 'Làm bài kiểm tra' }).click();
      await sPage
        .getByRole('radio', { name: q1.answerKey, exact: true })
        .and(sPage.locator('[aria-checked="true"]'))
        .waitFor();
      assert.equal(
        await prisma.studySession.count({ where: { actorId: student.id, kind: 'TEST' } }),
        1,
      );
      await sPage.getByLabel('Câu trả lời câu 2').fill('错');
      await sPage.getByLabel('Câu trả lời câu 2').blur();
      await sPage.getByText('Đang lưu…').waitFor({ state: 'hidden' });
    },
  );

  await step(
    'M7: whole-test submission shows the derived score and the assignment completes',
    async () => {
      await sPage.getByRole('button', { name: 'Nộp bài kiểm tra' }).click();
      await sPage.getByText('Bạn đã trả lời tất cả các câu.').waitFor();
      await sPage.getByRole('button', { name: 'Nộp bài', exact: true }).click();
      await sPage.getByText('Điểm: 1/2 (50%)').waitFor();
      await sPage.getByText('Đáp án:').first().waitFor();
      await sPage.screenshot({ path: path.join(output, '07-test-result.png'), fullPage: true });
      await sPage.getByRole('button', { name: 'Xong' }).click();
      await sPage.getByText('Đúng 1/2 câu').first().waitFor();
      await sPage.screenshot({
        path: path.join(output, '08-test-assignment-done.png'),
        fullPage: true,
      });
      const tests = await prisma.studySession.findMany({
        where: { actorId: student.id, kind: 'TEST' },
      });
      assert.equal(tests.length, 1);
      assert.equal(tests[0].status, 'FINALIZED');
      const assessment = await prisma.learningEvent.findMany({
        where: { actorId: student.id, metadata: { path: ['context'], equals: 'ASSESSMENT' } },
      });
      assert.equal(assessment.length, 2);
      const list = await call(
        tPage,
        `/teacher/classes/${klass.publicId}/students/${student.publicId}/assignments`,
      );
      const row = list.body.assignments.find((a) => a.assignmentId === testAssignmentId);
      assert.deepEqual(row.completion, { total: 2, correct: 1, completed: true });
      assert.deepEqual(consoleErrors, []);
    },
  );

  const tErrors = [];
  tPage.on('console', (m) => m.type() === 'error' && tErrors.push(m.text()));
  await step(
    'M8: teacher lesson report shows Learn, Test, mastery and flags the weak item',
    async () => {
      await tPage.reload();
      await tPage.getByRole('button', { name: 'Giao bài', exact: true }).click();
      await tPage
        .getByRole('button', { name: /Lớp M6/ })
        .first()
        .click();
      const panel = tPage.locator('section[aria-label="Báo cáo bài học"]');
      await panel.getByLabel('Khóa học').selectOption({ label: 'Tiếng Trung M6' });
      await panel.getByLabel('Chương').selectOption({ label: 'Chương 1' });
      await panel.getByLabel('Bài học').selectOption({ label: 'Bài 1 · Chào hỏi' });
      const students = panel.getByRole('table', { name: 'Học viên' });
      await students.getByText('student.learn@example.invalid').waitFor();
      await students.getByText('1/1 hoàn thành').waitFor();
      await students.getByText(/Gần nhất 1\/2/).waitFor();
      // The item answered wrongly in the Test is the one that must be flagged.
      const wrong = await prisma.answerSession.findFirst({
        where: {
          actorId: student.id,
          studySession: { kind: 'TEST' },
          submissions: { some: { correct: false } },
        },
        include: { learningItem: true },
      });
      const weakRow = panel
        .getByRole('table', { name: 'Mục từ' })
        .getByRole('row', { name: new RegExp(wrong.learningItem.simplified) });
      await weakRow.getByText('Cần ôn').waitFor();
      assert.equal(await weakRow.getByRole('checkbox').isChecked(), true);
      await tPage.screenshot({ path: path.join(output, '09-teacher-report.png'), fullPage: true });
    },
  );

  await step(
    'M8: teacher assigns targeted Learn on the weak item; the student studies only that item',
    async () => {
      const panel = tPage.locator('section[aria-label="Báo cáo bài học"]');
      const selected = await panel
        .getByRole('checkbox')
        .evaluateAll((els) => els.filter((e) => e.checked).length);
      await panel
        .getByRole('button', { name: new RegExp(`Giao ôn tập Learn \\(${selected} mục\\)`) })
        .click();
      await panel.getByText(`Đã giao ôn tập Learn ${selected} mục cho 1 học viên.`).waitFor();
      const focus = await prisma.lessonAssignment.findFirst({
        where: { studentId: student.id, activityKind: 'LEARN', cycle: 2 },
      });
      assert.ok(focus && Array.isArray(focus.activityConfig.focusItemIds));

      await sPage.reload();
      await sPage.getByText('Bài được giao', { exact: true }).first().click();
      await sPage.getByText('Lần giao 2').first().waitFor();
      await sPage.getByRole('button', { name: 'Bắt đầu Learn' }).click();
      for (let i = 0; i < 10; i++) {
        const done = sPage.getByRole('heading', { name: 'Hoàn thành!' });
        const question = sPage.locator('.learn__question');
        await Promise.race([done.waitFor(), question.waitFor()]);
        if (await done.isVisible()) break;
        const latest = await prisma.answerSession.findFirst({
          where: { actorId: student.id, studySession: { kind: 'LEARN' } },
          orderBy: { createdAt: 'desc' },
        });
        if (await sPage.getByText('Gõ chữ Hán cho nghĩa sau').isVisible()) {
          await sPage.getByLabel('Câu trả lời của bạn').fill(latest.answerKey);
          await sPage.getByRole('button', { name: 'Kiểm tra' }).click();
        } else {
          await sPage.getByRole('button', { name: latest.answerKey, exact: true }).click();
        }
        await sPage.getByText('Chính xác!').waitFor();
        await sPage.getByRole('button', { name: 'Tiếp tục' }).click();
        await sPage.getByText('Chính xác!').waitFor({ state: 'hidden' });
      }
      await sPage.getByText(`Đã thuộc ${selected}/${selected} mục`).waitFor();
      const focused = await prisma.studySession.findFirst({
        where: { actorId: student.id, assignmentId: focus.id },
      });
      assert.equal(focused.status, 'COMPLETED');
      assert.equal(focused.itemSnapshot.length, selected);
      await sPage.getByRole('button', { name: 'Xong' }).click();
    },
  );

  await step('M8: student lesson progress shows mastery and the Test score', async () => {
    await sPage.getByRole('button', { name: 'Tiến độ bài học' }).first().click();
    await sPage.getByText('Đúng 1/2 (50%)').waitFor();
    await sPage.getByText(/Đã hoàn thành \d+ phiên/).waitFor();
    await sPage.screenshot({ path: path.join(output, '10-student-progress.png'), fullPage: true });
    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(tErrors, []);
  });

  const testCount = () =>
    prisma.studySession.count({ where: { actorId: student.id, kind: 'TEST' } });
  const openAssignments = async () => {
    await sPage.reload();
    await sPage.getByText('Bài được giao', { exact: true }).first().click();
  };

  await step(
    'review fix F1: "Xem kết quả kiểm tra" reopens the graded Test, no new attempt',
    async () => {
      await openAssignments();
      await sPage.getByRole('button', { name: 'Xem kết quả kiểm tra' }).click();
      await sPage.getByText('Điểm: 1/2 (50%)').waitFor();
      await sPage.getByText('Đáp án:').first().waitFor();
      assert.equal(await testCount(), 1);
      await sPage.screenshot({ path: path.join(output, '11-reopen-result.png'), fullPage: true });
      await sPage.getByRole('button', { name: 'Xong' }).click();
    },
  );

  let newTestQuestions;
  await step(
    'review fix F2: out-of-order draft saves cannot leave an older choice in the database',
    async () => {
      const res = await call(tPage, `/teacher/classes/${klass.publicId}/assignments`, 'POST', {
        studentId: student.publicId,
        lessonId: lesson.publicId,
        activity: 'TEST',
        repeat: true,
        testConfig: { questionCount: 2, formats: ['MULTIPLE_CHOICE', 'TYPING'] },
      });
      assert.equal(res.status, 201);
      await openAssignments();
      await sPage.getByRole('button', { name: 'Làm bài kiểm tra' }).click();
      await sPage.getByRole('button', { name: 'Nộp bài kiểm tra' }).waitFor();
      assert.equal(await testCount(), 2);
      const latest = await prisma.studySession.findFirst({
        where: { actorId: student.id, kind: 'TEST', status: 'ACTIVE' },
      });
      newTestQuestions = await prisma.answerSession.findMany({
        where: { studySessionId: latest.id },
        orderBy: { position: 'asc' },
      });
      const mcq = newTestQuestions.find((q) => q.format === 'MULTIPLE_CHOICE');
      const [first, second] = mcq.options;

      // Hold the FIRST draft request on the wire; release it only later.
      let release;
      const gate = new Promise((resolve) => (release = resolve));
      let held = false;
      const sent = [];
      await sPage.route('**/draft', async (route) => {
        sent.push(JSON.parse(route.request().postData() || '{}').answer);
        if (!held) {
          held = true;
          await gate;
        }
        await route.continue();
      });
      await sPage.getByRole('radio', { name: first, exact: true }).click();
      await sPage.getByRole('radio', { name: second, exact: true }).click();
      await sPage.waitForTimeout(400);
      // The newer choice waits for the older request instead of racing it.
      assert.deepEqual(sent, [first]);
      release();
      await sPage.getByText('Đã lưu mọi câu trả lời.').waitFor();
      assert.deepEqual(sent, [first, second]);
      await sPage.unroute('**/draft');
      const stored = await prisma.answerSession.findUniqueOrThrow({ where: { id: mcq.id } });
      assert.equal(stored.draftAnswer, second);
      await sPage
        .getByRole('radio', { name: second, exact: true })
        .and(sPage.locator('[aria-checked="true"]'))
        .waitFor();
      await sPage.screenshot({ path: path.join(output, '12-draft-order.png'), fullPage: true });
    },
  );

  await step(
    'review fix F3: a reload while the answer box still has focus keeps the typed text',
    async () => {
      const typing = newTestQuestions.find((q) => q.format === 'TYPING');
      const box = sPage.getByLabel(`Câu trả lời câu ${typing.position + 1}`);
      await box.click();
      await box.pressSequentially('你好');
      // Reload immediately: no blur, inside the autosave pause.
      await sPage.reload();
      await sPage.getByText('Bài được giao', { exact: true }).first().click();
      await sPage.getByRole('button', { name: 'Làm bài kiểm tra' }).click();
      await sPage.getByLabel(`Câu trả lời câu ${typing.position + 1}`).waitFor();
      assert.equal(
        await sPage.getByLabel(`Câu trả lời câu ${typing.position + 1}`).inputValue(),
        '你好',
      );
      await sPage.getByText('Đã lưu mọi câu trả lời.').waitFor();
      const stored = await prisma.answerSession.findUniqueOrThrow({ where: { id: typing.id } });
      assert.equal(stored.draftAnswer, '你好');
      assert.equal(await testCount(), 2);
      await sPage.screenshot({ path: path.join(output, '13-reload-typing.png'), fullPage: true });
      assert.deepEqual(consoleErrors, []);
    },
  );

  await step(
    're-review M-1: reopening in the same tab shows an answer changed on another device',
    async () => {
      const typing = newTestQuestions.find((q) => q.format === 'TYPING');
      const label = `Câu trả lời câu ${typing.position + 1}`;
      // Leave the Test screen without reloading (the tab keeps its draft saver).
      await sPage.getByRole('button', { name: '← Quay lại' }).click();
      const session = await prisma.studySession.findFirst({
        where: { actorId: student.id, kind: 'TEST', status: 'ACTIVE' },
      });
      // "Another device": the same student saves a different draft through the API.
      const res = await call(
        sPage,
        `/student/study/tests/${session.publicId}/questions/${typing.publicId}/draft`,
        'POST',
        { answer: '再见' },
      );
      assert.equal(res.status, 200);
      await sPage.getByText('Bài được giao', { exact: true }).first().click();
      await sPage.getByRole('button', { name: 'Làm bài kiểm tra' }).click();
      await sPage.getByLabel(label).waitFor();
      assert.equal(await sPage.getByLabel(label).inputValue(), '再见');
      await sPage.getByText('Đã lưu mọi câu trả lời.').waitFor();
      const stored = await prisma.answerSession.findUniqueOrThrow({ where: { id: typing.id } });
      assert.equal(stored.draftAnswer, '再见');
      assert.equal(await testCount(), 2);
      assert.deepEqual(consoleErrors, []);
    },
  );

  await step(
    'release audit MEDIUM-1: the submit confirmation shows the answers the server will grade',
    async () => {
      const typing = newTestQuestions.find((q) => q.format === 'TYPING');
      const label = `Câu trả lời câu ${typing.position + 1}`;
      const session = await prisma.studySession.findFirst({
        where: { actorId: student.id, kind: 'TEST', status: 'ACTIVE' },
      });
      // The Test stays open here while "another device" changes this answer.
      const res = await call(
        sPage,
        `/student/study/tests/${session.publicId}/questions/${typing.publicId}/draft`,
        'POST',
        { answer: '谢谢' },
      );
      assert.equal(res.status, 200);
      assert.equal(await sPage.getByLabel(label).inputValue(), '再见');
      await sPage.getByRole('button', { name: 'Nộp bài kiểm tra' }).click();
      await sPage.getByRole('alertdialog', { name: 'Xác nhận nộp bài' }).waitFor();
      assert.equal(await sPage.getByLabel(label).inputValue(), '谢谢');
      await sPage.getByRole('button', { name: 'Tiếp tục làm' }).click();
      const stored = await prisma.answerSession.findUniqueOrThrow({ where: { id: typing.id } });
      assert.equal(stored.draftAnswer, '谢谢');
      assert.equal(await testCount(), 2);
      assert.deepEqual(consoleErrors, []);
    },
  );
}

main()
  .then(() => {
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results }, null, 2));
    console.log('LEARN-M6 ALL PASS');
  })
  .catch((error) => {
    console.error('LEARN-M6 FAIL:', error && error.message);
    fs.writeFileSync(
      path.join(output, 'results.json'),
      JSON.stringify({ results, failure: String(error && error.message) }, null, 2),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close().catch(() => {});
    vite?.kill();
    await app?.close().catch(() => {});
    await prisma?.$disconnect().catch(() => {});
  });
