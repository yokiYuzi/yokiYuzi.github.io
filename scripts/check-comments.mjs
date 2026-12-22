// Run with an isolated "npm run preview" server. No requests to the live site.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const base = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:' + (Number(process.env.PORT) || 4173));
assert.ok(base.protocol === 'http:' && base.hostname === '127.0.0.1' &&
  base.href === base.origin + '/', 'PREVIEW_URL must be a loopback preview origin');
const config = await fetch(new URL('/vendor/config.js', base), { redirect: 'error' });
assert.ok(config.ok);
assert.match(await config.text(), /\bpreview\s*:\s*true\b/, 'Start the local preview first');
const executablePath = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => p && existsSync(p));
assert.ok(executablePath, 'Set CHROME_PATH to a local Chrome or Chromium executable');
const screenshots = process.env.SHOTS || mkdtempSync(join(tmpdir(), 'one-line-comments-'));
mkdirSync(screenshots, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const context = await browser.newContext({ baseURL: base.origin, serviceWorkers: 'block',
    reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  let ready = false;
  const errors = [];
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    const local = url.origin === base.origin;
    const allowed = request.method() === 'GET' || (ready && request.method() === 'POST' &&
      /^\/api\/(session|comments\/(list|add|like|edit|delete|hide|hidden|restore|mine))$/.test(url.pathname));
    if (local && allowed) return route.continue();
    errors.push('Unexpected request to ' + url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.type() === 'confirm' ? d.accept() : d.dismiss());
  const $ = selector => page.locator(selector);
  const action = (root, name) => root.getByRole('button', { name, exact: true });
  const card = text => $('.msg-card').filter({ has: $('.msg-body').filter({ hasText: text }) });
  const blog = '/blog/posts/following-the-card/';
  const stamp = Date.now().toString(36);
  const guest = 'A visitor’s note ' + stamp + ' <em>plain text</em>';
  const response = 'Thanks for sharing ' + stamp;
  const edited = 'A correction ' + stamp;
  const note = 'A Guestbook note ' + stamp;

  // Verify the actual client mode before enabling even local POST requests.
  await page.goto('/');
  assert.equal(await page.evaluate(async () => (await import('/js/auth.js')).preview), true);
  ready = true;

  async function open(path) {
    await page.goto(path);
    await page.waitForFunction(() => /^\d+$/.test(document.getElementById('msg-count')?.textContent));
  }
  async function login(role) {
    await $('#gb-login').click();
    await action(page.getByRole('dialog', { name: 'Local preview' }), role).click();
    await $('#gb-login').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !!document.getElementById('msg-count').textContent);
  }
  async function logout() {
    await $('.account-slot > button').click();
    await action($('#account-menu'), 'Sign out').click();
    await $('#gb-login').waitFor();
    await $('.edit-article').waitFor({ state: 'detached' });
  }
  async function post(text) {
    await $('#gb-msg').fill(text);
    const submit = async () => {
      const result = page.waitForResponse(r => r.url() === base.origin + '/api/comments/add');
      await $('#submit-btn').click();
      return result;
    };
    let result = await submit();
    if (result.status() === 429) {
      // A previous run may still be inside the local server's posting interval.
      const { retryAfter } = await result.json();
      assert.ok(retryAfter > 0 && retryAfter <= 16);
      await new Promise(resolve => setTimeout(resolve, retryAfter * 1000 + 100));
      result = await submit();
    }
    assert.ok(result.ok(), await result.text());
    await card(text).waitFor();
    assert.equal(await $('#gb-msg').inputValue(), '');
    return (await result.json()).item;
  }
  async function inspect(width, theme) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
    await page.emulateMedia({ colorScheme: theme });
    await $('#comments').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const stats = await page.evaluate(() => {
      const root = document.getElementById('comments');
      return {
        scheme: getComputedStyle(document.documentElement).colorScheme,
        overflow: document.documentElement.scrollWidth > innerWidth + 1 || root.scrollWidth > root.clientWidth + 1,
        column: document.querySelector('main > article').clientWidth === root.clientWidth,
        buttons: [...root.querySelectorAll('button')].filter(el => el.getClientRects().length)
          .every(el => el.getBoundingClientRect().height >= 32)
      };
    });
    assert.deepEqual(stats, { scheme: theme, overflow: false, column: true, buttons: true });
    await $('#comments').screenshot({ path: join(screenshots, 'comments-' + width + '-' + theme + '.png') });
  }

  await open(blog);
  const first = await post(guest);
  assert.equal(first.registered, false);
  assert.equal(await card(guest).locator('.msg-body em').count(), 0);
  await page.reload();
  await card(guest).waitFor();
  await card(guest).locator('.like-btn').click();
  await card(guest).locator('.like-btn[aria-pressed="true"]').waitFor();
  await open('/column/posts/gongben-lun/');
  assert.equal(await $('#comments-title').textContent(), '留言');
  assert.equal(await card(guest).count(), 0);
  await open(blog);
  await login('Reader');
  assert.equal(await $('.edit-article').count(), 0);
  await action(card(guest), 'Reply').click();
  const member = await post(response);
  assert.equal(member.parentId, first.id);
  assert.equal(member.registered, true);
  assert.ok((await card(response).locator('.comment-quote').textContent()).includes(guest));
  await action(card(response), 'Edit').click();
  await card(response).locator('textarea').fill(edited);
  await action(card(response), 'Save').click();
  await card(edited).waitFor();
  assert.equal(await action(card(guest), 'Delete').count(), 0);
  for (const width of [390, 1440]) {
    for (const theme of ['light', 'dark']) await inspect(width, theme);
  }
  await page.goto('/admin/#mine');
  await $('#results').getByText(edited, { exact: true }).waitFor();
  assert.equal(await $('#new-post').isVisible(), false);
  await open(blog);
  await logout();
  await card(edited).waitFor();
  assert.equal(await action(card(edited), 'Edit').count(), 0);
  await login('Author');
  await $('.edit-article').waitFor();
  await action(card(guest), 'Hide').click();
  await card(edited).getByText('Original comment unavailable').waitFor();
  assert.equal(await card(guest).count(), 0);
  await page.goto('/admin/#moderation');
  const hidden = $('.studio-row').filter({ hasText: guest });
  await action(hidden, 'Restore').click();
  await hidden.waitFor({ state: 'detached' });
  await open(blog);
  await card(guest).waitFor();
  await action(card(guest), 'Delete').click();
  await card(edited).getByText('Original comment unavailable').waitFor();
  await action(card(edited), 'Delete').click();
  await card(edited).waitFor({ state: 'detached' });
  await open('/guestbook/');
  assert.equal(await card(guest).count(), 0);
  assert.equal((await post(note)).author, true);
  await card(note).locator('.comment-author').waitFor();
  await action(card(note), 'Delete').click();
  await card(note).waitFor({ state: 'detached' });
  await logout();
  assert.deepEqual(errors, []);
  console.log('Comment checks passed. Screenshots saved in', screenshots);
} finally {
  await browser.close();
}
