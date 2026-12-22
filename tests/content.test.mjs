import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const page = path => new JSDOM(read(path), { runScripts: 'outside-only' }).window;
const tick = () => new Promise(resolve => setImmediate(resolve));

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
  assert.deepEqual(chapters.map(el => el.id), ['about', 'notes', 'column', 'elsewhere']);
  for (const chapter of chapters) assert.ok(chapter.querySelector('[data-chapter-copy]'));
  assert.equal(document.querySelectorAll('main a[href="/column/"]').length, 1);
  const links = () => [...document.querySelectorAll('#home-column-list a')].map(a => a.getAttribute('href'));
  const initial = links();
  assert.equal(new Set(initial).size, 3);
  assert.ok(!initial.includes('/column/posts/exam-clock/'));
  const run = () => window.eval(read('js/home.js'));
  window.fetch = async () => { throw new Error('offline'); };
  run();
  await tick();
  assert.deepEqual(links(), initial);
  const catalog = ['oldest', 'third', 'second', 'first', 'first', 'exam-clock']
    .map((slug, index) => ({ path: '/column/posts/' + slug + '/', title: slug, date: '2026-01-0' + (index + 1) }));
  window.fetch = async () => ({ ok: true, json: () => catalog });
  run();
  await tick();
  assert.deepEqual(links(), ['first', 'second', 'third'].map(slug => '/column/posts/' + slug + '/'));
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
