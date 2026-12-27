import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const page = path => new JSDOM(read(path), { runScripts: 'outside-only' }).window;
const tick = () => new Promise(resolve => setImmediate(resolve));

function loadCatalogScripts(window) {
  window.matchMedia = () => ({ matches: false });
  for (const script of window.document.scripts) {
    const path = script.getAttribute('src');
    if (/^\/js\/(nav|home|column|blog)\.js$/.test(path)) window.eval(read(path.slice(1)));
  }
}

async function restorePage(window) {
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  await tick();
}

test('the retired guide has no remaining entry points', () => {
  for (const path of ['index.html', 'blog/index.html', 'archives/index.html',
    'visitors/index.html', 'guestbook/index.html', 'css/pages.css']) {
    assert.doesNotMatch(read(path),
      /knowledge-(?:guide|panel)|agent-feedback|guestbook-api|AI visitor check-in|Open knowledge/i, path);
  }
});

test('homepage preserves four chapters and links three essays independently of JavaScript', async () => {
  const window = page('index.html');
  const { document } = window;
  const chapters = [...document.querySelectorAll('[data-chapter]')];
  assert.deepEqual(chapters.map(el => el.id), ['about', 'research', 'column', 'elsewhere']);
  for (const chapter of chapters) assert.ok(chapter.querySelector('[data-chapter-copy]'));
  assert.equal(document.querySelectorAll('main a[href="/column/"]').length, 1);
  const links = () => [...document.querySelectorAll('#home-column-list a')].map(a => a.getAttribute('href'));
  const initial = links();
  assert.equal(new Set(initial).size, 3);
  assert.ok(!initial.includes('/column/posts/exam-clock/'));
  window.fetch = async () => { throw new Error('offline'); };
  loadCatalogScripts(window);
  await tick();
  assert.deepEqual(links(), initial);
  const catalog = ['oldest', 'third', 'second', 'first', 'first', 'exam-clock']
    .map((slug, index) => ({ path: '/column/posts/' + slug + '/', title: slug, date: '2026-01-0' + (index + 1) }));
  window.fetch = async () => ({ ok: true, json: () => catalog });
  await restorePage(window);
  assert.deepEqual(links(), ['first', 'second', 'third'].map(slug => '/column/posts/' + slug + '/'));
  window.close();
});

test('selected research links directly to paper questions and survives catalog refreshes', async () => {
  const window = page('index.html');
  const { document } = window;
  const papers = JSON.parse(read('content/papers.json'));
  const list = document.querySelector('#home-research-list');
  const original = list.innerHTML;
  const links = [...list.querySelectorAll('a')];
  assert.equal(links.length, 3);
  assert.equal(new Set(links.map(link => link.getAttribute('href'))).size, 3);
  for (const link of links) {
    const slug = link.getAttribute('href').match(/^\/resume\/papers\/([a-z0-9-]+)\/$/)?.[1];
    assert.ok(papers[slug]);
    assert.ok(link.querySelector('.paper-name').textContent.trim());
    assert.equal(link.querySelector('.row-title').textContent, papers[slug].question);
  }
  assert.ok(document.querySelector('#research a[href="/resume/#publications"]'));
  assert.ok(document.querySelector('nav a[href="/blog/"]'));
  const calls = [];
  window.fetch = async url => {
    calls.push(url);
    return { ok: true, json: () => [] };
  };
  loadCatalogScripts(window);
  await restorePage(window);
  assert.deepEqual(calls, ['/column/posts.json', '/column/posts.json']);
  assert.equal(list.innerHTML, original);
  window.close();
});

for (const [path, selector, section] of [
  ['index.html', '#home-column-list', 'column'],
  ['column/index.html', '#column-list', 'column'],
  ['blog/index.html', '#category-list', 'blog'],
  ['archives/index.html', '#arc-container', 'blog']
]) {
  test(selector + ' keeps offline links and refreshes article versions on Back', async () => {
    const window = page(path);
    const links = () => [...window.document.querySelectorAll(selector + ' a')].map(a => a.getAttribute('href'));
    const initial = links();
    assert.ok(initial.length);
    const calls = [];
    const article = '/' + section + '/posts/example/';
    const older = '/' + section + '/posts/older/';
    let updatedAt;
    window.fetch = async (url, options) => {
      if (url !== '/' + section + '/posts.json') return { ok: true, json: () => [] };
      calls.push(options?.cache);
      if (!updatedAt) throw Error('offline');
      return { ok: true, json: () => [
        { path: article, title: 'Example', date: '2026-01-02', updatedAt },
        { path: older, title: 'Older', date: '2026-01-01' }
      ] };
    };
    loadCatalogScripts(window);
    await tick();
    assert.deepEqual(links(), initial);
    for (updatedAt of ['2026-12-22T09:37:25.588Z', '2026-12-22T09:37:25.589Z']) {
      await restorePage(window);
      assert.deepEqual(links(), [article + '?v=' + Date.parse(updatedAt), older]);
    }
    assert.deepEqual(calls, ['no-store', 'no-store', 'no-store']);
    window.close();
  });
}

test('Blog renders with cached HTML that loads the notebook before the navigation', async () => {
  const window = page('blog/index.html');
  const post = {path:'/blog/posts/example/',title:'Note',date:'2026-01-02'};
  window.fetch = async () => ({ok:true,json:() => [post]});
  window.eval(read('js/blog.js'));
  await tick();
  assert.equal(window.document.querySelector('#category-list .row').getAttribute('href'),post.path);
  window.close();
});

test('the Blog menu refreshes on each open and survives a failed refresh', async () => {
  const window = page('guestbook/index.html');
  const { document } = window;
  const calls = [];
  const post = { path: '/blog/posts/example/', title: 'Note', date: '2026-01-02' };
  window.fetch = async (url, options) => {
    calls.push([url, options?.cache]);
    return { ok: calls.length < 3, json: () => [post] };
  };
  loadCatalogScripts(window);
  const button = document.querySelector('[data-menu-disclosure]');
  async function checkMenu(href) {
    button.click();
    await tick();
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.deepEqual([...document.querySelectorAll('.flyout-post')].map(a => a.getAttribute('href')), [href]);
    button.click();
  }
  await checkMenu(post.path);
  post.updatedAt = '2026-12-22T09:37:25.588Z';
  const versioned = post.path + '?v=' + Date.parse(post.updatedAt);
  await checkMenu(versioned);
  await checkMenu(versioned);
  assert.equal(post.path, '/blog/posts/example/');
  assert.deepEqual(calls, Array(3).fill(['/blog/posts.json', 'no-store']));
  window.close();
});

test('a late request from before Back cannot overwrite a restored list or reopen the menu', async () => {
  const window = page('blog/index.html');
  const { document } = window;
  const response = title => ({ ok: true, json: () => [{ title, path: '/blog/posts/example/' }] });
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  window.fetch = () => pending;
  loadCatalogScripts(window);
  const button = document.querySelector('[data-menu-disclosure]');
  button.click();
  window.fetch = async () => response('Current');
  await restorePage(window);
  finish(response('Old'));
  await tick();
  assert.equal(document.querySelector('#category-list .row-title').textContent, 'Current');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  window.close();
});

test('visitor labels render as text, even with malformed records or a missing map library', async () => {
  const window = page('visitors/index.html');
  const { document } = window;
  const row = { city: '<i>City</i>', country: '<b>Country</b>', country_code: 'XY',
    ts: Date.now(), lat: 32, lon: 20, count: 3 };
  const rows = [row, null, { ...row, city: 'Las Vegas', country_code: 'US' }, { ...row, city: {} }];
  window.fetch = async () => ({ ok: true, json: () => rows });
  const script = [...document.scripts].find(node => node.textContent.includes('function renderCountries'));
  await window.eval(script.textContent);
  const find = selector => document.querySelector(selector);
  assert.equal(find('#total-count').textContent, '3');
  assert.equal(find('.country-name').textContent, row.country);
  assert.equal(find('.recent-loc').textContent, row.city + ', ' + row.country);
  assert.equal(find('.country-flag-img').src, 'https://flagcdn.com/20x15/xy.png');
  assert.match(find('#map-loading').textContent, /unavailable/i);
  window.updateTooltip({ ...row, country_code: '??' }, true);
  assert.equal(find('#tip-city img'), null);
  assert.equal(find('#tip-city').textContent, '🌐' + row.city + ', ' + row.country);
  assert.equal(find('#tip-count').textContent, '3 visits RECENT');
  assert.equal(find('#map-tooltip i, #country-list b, #recent-list i'), null);
  window.close();
});
