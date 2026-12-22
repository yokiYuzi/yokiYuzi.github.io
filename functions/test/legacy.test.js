import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readLegacy, applyLegacy } from '../src/legacy.js';

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const fixture = `<!doctype html><html><head><title>Short title | Chang Wang</title>
<meta name="description" content="A description">
<meta property="og:title" content="Long title">
<script type="application/ld+json">{"@type":"BlogPosting","headline":"Long title"}</script></head>
<body><article class="post-body">
<div class="post-header"><h1>Different title</h1>
<p class="meta">Report date: <time datetime="2026-01-01">2026-01-01</time> · Posted 2026-01-03</p></div>
<p>Hello</p><p>World</p>
<h2 id="results">Results</h2>
<p>Math $x < 3$</p>
<nav>Previous</nav>
</article></body></html>`;

// Use the current catalog so removing or withdrawing a post cannot break CI.
for (const section of ['blog', 'column']) {
  const entries = JSON.parse(read(section + '/posts.json'));
  for (const { path } of entries) {
    if (path === '#' || path === '/column/posts/exam-clock/') continue;
    test('lossless read and isolated edits to ' + path, () => {
      const html = read(path.slice(1) + 'index.html');
      const blocks = readLegacy(html);
      assert.ok(blocks.length);
      assert.equal(new Set(blocks.map(b => b.id)).size, blocks.length);
      assert.equal(applyLegacy(html, { blocks }), html);
      for (const block of blocks) {
        assert.ok(block.label);
        assert.doesNotMatch(block.html, /<(?:script|style|nav|figure|svg)\b|LIVE_PHOTOS_START|class="(?:essay-gallery|homework-report)"/i);
      }
      const added = '<p>Updated &amp; checked.</p>';
      const updated = applyLegacy(html, { blocks: blocks.map(b => ({ id: b.id, html: b.html + added })) });
      assert.equal(updated.split(added).length, blocks.length + 1);
      if (blocks[0].id === 'errata') {
        assert.equal(blocks.length, 1);
        const before = blocks[0].html;
        assert.equal(readLegacy(updated)[0].html, before + added);
        assert.equal(applyLegacy(updated, { blocks: [{id: 'errata', html: before}] }), html);
      } else {
        assert.equal(updated.replaceAll(added, ''), html);
      }
      const dated = applyLegacy(html, { date: '2030-02-09' });
      assert.match(dated, /2030-02-09|02-09-2030/);
    });
  }
}

test('only selected ranges change and metadata is escaped for its output context', () => {
  const [first] = readLegacy(fixture);
  const change = '<p>Edited &amp; safe.</p><p><a href="/blog/">Home</a></p>';
  assert.equal(applyLegacy(fixture, {blocks: [{id:first.id, html:change}]}), fixture.replace(first.html, change));
  const title = 'A "title" & </script>';
  const edited = applyLegacy(fixture, { title, summary:'"hello" <description>', date:'2027-04-22' });
  assert.match(edited, /<h1>A &quot;title&quot; &amp; &lt;\/script&gt;<\/h1>/);
  assert.ok(edited.includes('content="&quot;hello&quot; &lt;description&gt;"'));
  assert.ok(edited.includes('Posted 2027-04-22'));
  assert.ok(edited.includes('<time datetime="2026-01-01">2026-01-01</time>'));
  assert.equal(edited.split('</script>').length, 2);
  const json = edited.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1];
  assert.equal(JSON.parse(json).headline, title);
});

const essay = `<article>
  <div class="essay-heading"><nav class="essay-toc" aria-label="图集目录">
    <a class="highlight" href="#wings"> 翅膀 &#38; 长腿 </a>
    <a href="#wings"><em>翅膀 &amp; 长腿</em></a>
    <a href="#cormorant">鸬鹚图</a>
    <a href="#live-title">动态瞬间</a>
    <a href="#other">动态瞬间</a>
  </nav></div>
  <section id="wings" aria-labelledby="birds-title">
    <div class="essay-section-heading"><h2 id="birds-title">翅膀 &amp; <i>长腿</i></h2></div>
    <p>正文</p>
  </section>
  <section id="cormorant" aria-labelledby="painting"><h2 id="painting">想起徐悲鸿的《鸬鹚图》</h2></section>
  <h3 id="live-title">动态瞬间</h3>
  <nav><a href="#live-title">动态瞬间</a></nav>
</article>`;

test('essay contents follow renamed headings by section label or direct ID and keep custom links', () => {
  const edits = readLegacy(essay).map(({ id, html }) => ({ id, html: html
    .replace('翅膀 &amp; <i>长腿</i>', '羽翅 &amp; <i>&lt;飞鸟&gt;</i>')
    .replace('想起徐悲鸿的', '再看徐悲鸿的')
    .replace('动态瞬间', '湖畔光景') }));
  const expected = essay
    .replace(' 翅膀 &#38; 长腿 ', ' 羽翅 &amp; &lt;飞鸟&gt; ')
    .replace('翅膀 &amp; <i>长腿</i>', '羽翅 &amp; <i>&lt;飞鸟&gt;</i>')
    .replace('想起徐悲鸿的', '再看徐悲鸿的')
    .replace('href="#live-title">动态瞬间', 'href="#live-title">湖畔光景')
    .replace('id="live-title">动态瞬间', 'id="live-title">湖畔光景');
  assert.equal(applyLegacy(essay, { blocks: edits }), expected);
});

test('prose and formatting edits leave essay contents byte-for-byte intact', () => {
  const edits = readLegacy(essay).map(({ id, html }) => ({ id, html: html
    .replace('正文', '新正文')
    .replace('<i>长腿</i>', '<strong>长腿</strong>') }));
  assert.equal(applyLegacy(essay, { blocks: edits }),
    essay.replace('正文', '新正文').replace('<i>长腿</i>', '<strong>长腿</strong>'));
});

test('blocks reject invalid markup, links, repeated identifiers and protected structure changes', () => {
  const [first, second] = readLegacy(fixture);
  const edit = (html, id = first.id) => applyLegacy(fixture, { blocks:[{ id, html }] });
  for (const html of [
    '<script>bad()</script>', '<img src="/picture.png" onerror="bad()">',
    '<p style="display:none">Text</p>', '<svg></svg>', '<iframe></iframe>',
    '</article><p>Text</p>', '<p>Text</p></div>', '<div><p>Unclosed</div>',
    '<a href="javascript:bad()">Link</a>', '<a href="java&#x73;cript:bad()">Link</a>',
    '<a href="//example.com">Link</a>', '<img src="data:text/html,html">',
    '<img alt="</article>" src="a.png">', '<p class="post-header">Header</p>',
  ]) assert.throws(() => edit(html), err => err.status === 400);
  assert.throws(() => edit('<p>Changed</p>', 'unknown'));
  assert.throws(() => edit('<h2>Missing anchor</h2>', second.id));
  assert.throws(() => applyLegacy(fixture, {blocks:[first, first]}));
  assert.throws(() => applyLegacy(fixture, {date:'2026-02-31'}));
  assert.throws(() => readLegacy('<main>No article</main>'));
  assert.ok(edit('<p><a href="https://example.org/">Link</a> <img src="../photo.jpg" alt="Photo"></p>'));
});
