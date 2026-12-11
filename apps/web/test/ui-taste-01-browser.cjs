'use strict';
/*
 * UI-TASTE-01: presentation contract for the shared design system, checked in a real browser
 * against the local disposable core stack (scripts/core-realstack, synthetic *.core accounts).
 * It never writes data: it only logs in, navigates and reads computed styles.
 *
 *   UITASTE_ORIGIN         default http://127.0.0.1:5198 (must be a loopback address)
 *   UITASTE_PASSWORD_FILE  file holding the synthetic demo password (never printed)
 *   UITASTE_EVIDENCE_DIR   screenshots + results.json (default .core-demo/ui-taste-01-<ts>)
 */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../../..');
// HANNGU-01: `/` is the public home; the sign-in link opens the login form or the workspace.
const origin = process.env.UITASTE_ORIGIN || 'http://127.0.0.1:5198';
const loginUrl = origin + '/#dang-nhap';
const host = new URL(origin).hostname;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(host))
  throw new Error('UI-TASTE-01 harness runs only against a loopback stack');
const passwordFile = process.env.UITASTE_PASSWORD_FILE;
if (!passwordFile) throw new Error('UITASTE_PASSWORD_FILE is required');
const password = fs.readFileSync(passwordFile, 'utf8').trim();
const out =
  process.env.UITASTE_EVIDENCE_DIR || path.join(root, '.core-demo', 'ui-taste-01-' + Date.now());
fs.mkdirSync(out, { recursive: true });

const widths = [320, 390, 768, 1024, 1440];
const roles = ['student.core', 'teacher.core', 'admin.core'];
const results = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, action) {
  await action();
  results.push({ name, status: 'PASS' });
  console.log('UITASTE PASS: ' + name);
}

// Each synthetic account logs in through the form once; later contexts reuse its session
// cookies, so the run stays under the API's login rate limit.
const sessions = new Map();
async function login(page, who) {
  const saved = sessions.get(who);
  if (saved) {
    await page.context().addCookies(saved);
    await page.goto(loginUrl);
  } else {
    await page.goto(loginUrl);
    await page.getByLabel('Tên đăng nhập', { exact: true }).fill(`${who}@example.invalid`);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  }
  await page.locator('.ink-student-sidebar, .tw-sidebar').first().waitFor();
  if (!saved) sessions.set(who, await page.context().cookies());
  await pause(600);
}

const overflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Smallest visible, enabled control box on the page (buttons, inputs, selects).
const smallControls = (page) =>
  page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll(
      'button, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select',
    )) {
      if (el.disabled) continue;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (!r.width || !r.height || s.visibility === 'hidden') continue;
      if (el.closest('[hidden], [inert]')) continue;
      if (r.height < 44 - 0.5)
        bad.push(
          `${(el.textContent || el.getAttribute('aria-label') || el.name || el.tagName).trim().slice(0, 30)} ${Math.round(r.height)}px`,
        );
    }
    return bad;
  });

// WCAG relative-luminance contrast between an element's text and its nearest painted background.
const contrastOf = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let bg = null;
    for (let n = el; n && !bg; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c.length >= 3 && (c.length === 3 || c[3] > 0.9)) bg = c;
    }
    bg = bg || [255, 255, 255];
    const fg = parse(getComputedStyle(el).color);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  }, selector);

(async () => {
  const browser = await chromium.launch({
    channel: process.env.UITASTE_BROWSER_CHANNEL || 'chrome',
    headless: true,
  });
  try {
    await step('one token set: --c-accent defined, legacy theme variables gone', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(loginUrl);
      await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      const vars = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        return {
          accent: s.getPropertyValue('--c-accent').trim(),
          legacy: ['--clp-accent', '--ink-red', '--cultural-coral'].filter((v) =>
            s.getPropertyValue(v).trim(),
          ),
        };
      });
      assert.equal(vars.accent.toLowerCase(), '#b63c35');
      assert.deepEqual(vars.legacy, []);
      await ctx.close();
    });

    await step('login: no overflow at every width, controls ≥44px, AA contrast', async () => {
      for (const width of widths) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: 'vi-VN' });
        const page = await ctx.newPage();
        await page.goto(loginUrl);
        await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
        await pause(300);
        assert.ok((await overflow(page)) <= 0, `login overflows at ${width}px`);
        assert.deepEqual(await smallControls(page), [], `small login controls at ${width}px`);
        if (width === 390 || width === 1440)
          await page.screenshot({ path: path.join(out, `login-${width}.png`), fullPage: true });
        await ctx.close();
      }
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(loginUrl);
      await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      for (const sel of ['body', 'h2', 'label', '.clp-button']) {
        const ratio = await contrastOf(page, sel);
        assert.ok(ratio && ratio >= 4.5, `${sel} contrast ${ratio}`);
      }
      await ctx.close();
    });

    await step('keyboard focus is visible (3px ring) and the skip link appears', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(loginUrl);
      await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      await page.keyboard.press('Tab');
      const skip = await page.evaluate(() => {
        const el = document.activeElement;
        const r = el.getBoundingClientRect();
        return { cls: el.className, top: r.top, outline: getComputedStyle(el).outlineWidth };
      });
      assert.match(String(skip.cls), /clp-skip-link/);
      assert.ok(skip.top >= 0, 'skip link becomes visible on focus');
      await page.getByLabel('Tên đăng nhập', { exact: true }).focus();
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => ({
        type: document.activeElement.getAttribute('type'),
        width: getComputedStyle(document.activeElement).outlineWidth,
      }));
      assert.deepEqual(ring, { type: 'password', width: '3px' });
      await page.screenshot({ path: path.join(out, 'focus-ring.png') });
      await ctx.close();
    });

    for (const role of roles) {
      await step(`${role}: home has no overflow at 320/390/768/1024/1440`, async () => {
        for (const width of widths) {
          const ctx = await browser.newContext({
            viewport: { width, height: 900 },
            locale: 'vi-VN',
          });
          const page = await ctx.newPage();
          await login(page, role);
          assert.ok((await overflow(page)) <= 0, `${role} overflows at ${width}px`);
          await page.screenshot({
            path: path.join(out, `${role.replace('.core', '')}-home-${width}.png`),
            fullPage: true,
          });
          if (width === 390) {
            const small = await smallControls(page);
            assert.deepEqual(small, [], `${role} small controls at 390px`);
          }
          await ctx.close();
        }
      });
    }

    await step('mobile menu: aria-expanded, inert content, Escape returns focus', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        locale: 'vi-VN',
      });
      const page = await ctx.newPage();
      await login(page, 'student.core');
      const toggle = page.locator('.ink-menu-toggle');
      const nav = page.getByRole('navigation', { name: 'Điều hướng học viên' });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(await nav.isVisible(), false);
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.equal(await nav.isVisible(), true);
      assert.equal(await page.locator('.ink-student-content').getAttribute('inert'), '');
      assert.ok((await overflow(page)) <= 0);
      await page.screenshot({ path: path.join(out, 'mobile-menu-open.png') });
      await page.keyboard.press('Escape');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      assert.equal(
        await page.evaluate(() => document.activeElement.classList.contains('ink-menu-toggle')),
        true,
      );
      assert.equal(await page.locator('.ink-student-content').getAttribute('inert'), null);
      // While open, the page behind neither scrolls nor keeps focusable header controls.
      await toggle.click();
      assert.equal(
        await page.evaluate(() => getComputedStyle(document.documentElement).overflow),
        'hidden',
      );
      // Choosing a destination closes the menu and focus lands on the visible menu button.
      await nav.getByRole('button', { name: 'Tiến độ', exact: true }).click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await pause(100);
      assert.equal(
        await page.evaluate(() => document.activeElement.classList.contains('ink-menu-toggle')),
        true,
        'focus returns to the menu button after choosing a destination',
      );
      assert.notEqual(
        await page.evaluate(() => getComputedStyle(document.documentElement).overflow),
        'hidden',
      );
      await ctx.close();
    });

    await step('desktop: aria-current follows tabs and in-shell overlays', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      const page = await ctx.newPage();
      await login(page, 'student.core');
      const nav = page.getByRole('navigation', { name: 'Điều hướng học viên' });
      const current = () =>
        nav.evaluate((n) =>
          [...n.querySelectorAll('[aria-current="page"]')].map((b) => b.textContent.trim()),
        );
      assert.equal(await page.locator('.ink-menu-toggle').isVisible(), false);
      await nav.getByRole('button', { name: 'Tiến độ', exact: true }).click();
      assert.deepEqual(await current(), ['Tiến độ']);
      await nav.getByRole('button', { name: 'Từ điển', exact: true }).click();
      await page.locator('.dict-page').waitFor();
      assert.deepEqual(await current(), ['Từ điển']);
      assert.equal(await nav.isVisible(), true, 'dictionary keeps the workspace sidebar');
      await page.screenshot({ path: path.join(out, 'desktop-dictionary-in-shell.png') });
      await nav.getByRole('button', { name: 'Tiến độ', exact: true }).click();
      assert.equal(await page.locator('.dict-page').count(), 0);
      assert.deepEqual(await current(), ['Tiến độ']);
      await ctx.close();
    });
    await step('student overlays and tools: no overflow, controls ≥44px at 390', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        locale: 'vi-VN',
      });
      const page = await ctx.newPage();
      await login(page, 'student.core');
      const nav = page.getByRole('navigation', { name: 'Điều hướng học viên' });
      for (const [label, ready] of [
        ['Từ điển', '.dict-page'],
        ['Flashcard ôn tập', 'main h2, main h1'],
        ['Công cụ học tập', '.learning-tools, main h1'],
        ['Tiến độ', 'main h2, main h1'],
      ]) {
        await page.locator('.ink-menu-toggle').click();
        await nav.getByRole('button', { name: label, exact: true }).click();
        await page.locator(ready).first().waitFor();
        await pause(500);
        assert.ok((await overflow(page)) <= 0, label + ' overflows at 390px');
        assert.deepEqual(await smallControls(page), [], label + ' small controls at 390px');
        await page.screenshot({
          path: path.join(out, 'student-390-' + label.replace(/W+/g, '-') + '.png'),
          fullPage: true,
        });
      }
      await ctx.close();
    });

    await step('logout with learning tools open returns to the login form', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      const page = await ctx.newPage();
      await login(page, 'student.core');
      const nav = page.getByRole('navigation', { name: 'Điều hướng học viên' });
      await nav.getByRole('button', { name: 'Công cụ học tập', exact: true }).click();
      await page.getByRole('heading', { name: 'Công cụ học tập', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
      await page.getByRole('heading', { name: 'Đăng nhập', exact: true }).waitFor();
      assert.equal(await page.getByLabel('Mật khẩu', { exact: true }).isVisible(), true);
      sessions.delete('student.core');
      assert.equal(
        await page.getByRole('heading', { name: 'Công cụ học tập', exact: true }).count(),
        0,
      );
      await ctx.close();
    });

    await step('teacher: choosing the page under an overlay only closes the overlay', async () => {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
      });
      const page = await ctx.newPage();
      const dialogs = [];
      page.on('dialog', (d) => {
        dialogs.push(d.message());
        void d.dismiss();
      });
      await login(page, 'teacher.core');
      const nav = page.getByRole('navigation', { name: 'Điều hướng giáo viên' });
      await nav.getByRole('button', { name: 'Khóa học & bài học', exact: true }).click();
      await page.getByRole('button', { name: 'Chọn khóa học →' }).first().click();
      await page.getByRole('button', { name: 'Mở chương →' }).first().waitFor();
      await nav.getByRole('button', { name: 'Từ điển', exact: true }).click();
      await page.locator('.dict-page').waitFor();
      await nav.getByRole('button', { name: 'Khóa học & bài học', exact: true }).click();
      assert.equal(await page.locator('.dict-page').count(), 0);
      // The selected course is still open: the curriculum was not reset.
      await page.getByRole('button', { name: 'Mở chương →' }).first().waitFor({ timeout: 3000 });
      assert.deepEqual(dialogs, []);
      await ctx.close();
    });
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  }
  console.log(`UITASTE ${results.length} checks passed; evidence ${out}`);
})().catch((error) => {
  console.error('UITASTE FAIL:', error.message);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  process.exitCode = 1;
});
