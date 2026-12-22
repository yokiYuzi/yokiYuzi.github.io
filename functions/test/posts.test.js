import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatch, asError } from '../src/api.js';
import { memoryStore } from '../../scripts/memory.mjs';

const owner = { uid: 'author', name: 'Chang', owner: true };
const reader = { uid: 'reader', name: 'Lin', owner: false };
const visitor = { uid: null, owner: false };
const post = {
  id: 'blog-notes', title: '笔记', summary: 'Short summary', category: 'Research',
  date: '2026-12-21', lang: 'zh-CN', markdown: '## 引言\n\n$x^2$'
};
const key = 'draft_1';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRxcAAAAASUVORK5CYII=';
const report = '<div class="homework-report"><p>Original Word report</p></div>';
const oldPath = 'blog/posts/old/index.html';
const reportPath = 'blog/posts/ecg762-hw12/index.html';
const legacy = content => '<!DOCTYPE html><html lang="en"><head><title>Old | Chang Wang</title></head>' +
  '<body><article class="post-body"><div class="post-header"><h1>Old</h1></div>' +
  content + '<nav class="post-pager">Next</nav></article></body></html>';

// Each commit produces a new snapshot. Older revisions stay readable.
function fixture() {
  const store = memoryStore();
  const commits = [];
  const initial = 'a'.repeat(40);
  const catalog = ['old','ecg762-hw12'].map(slug => ({
    title: 'Old', date: post.date, summary: '', path: '/blog/posts/' + slug + '/'
  }));
  const history = new Map([[initial, {
    'blog/posts.json': JSON.stringify([...catalog, { title: 'Soon', path: '#' }]),
    'column/posts.json': JSON.stringify([{ title: 'Clock', path: '/column/posts/exam-clock/' }]),
    [oldPath]: legacy('<h2 id="intro">Introduction</h2><p>Original text</p>'),
    [reportPath]: legacy(report)
  }]]);
  const head = () => commits.at(-1)?.sha ?? initial;
  const snapshot = () => history.get(head());
  const repository = () => ({
    head,
    files: ref => Object.keys(history.get(ref)),
    read: (path, ref) => history.get(ref)[path]?.toString() ?? null,
    commit(ref, changes, title) {
      assert.equal(ref, head());
      const sha = String(commits.length + 1).padStart(40, '0');
      const next = { ...snapshot() };
      for (const [path, value] of Object.entries(changes)) {
        if (value === null) delete next[path];
        else {
          assert.ok(Buffer.isBuffer(value));
          next[path] = value;
        }
      }
      history.set(sha, next);
      commits.push({ sha, changes, title });
      return sha;
    },
    status: sha => history.has(sha) ? 'published' : 'pending',
    history: path => commits.filter(row => path in row.changes).map(({ sha, title }) => ({ sha, title }))
  });
  const run = (route, body = {}) => dispatch({ actor: owner, store, repository }, route, body);
  return { run, commits, head, snapshot, store };
}

test('only an authenticated owner can access drafts, uploads, publication or history', async () => {
  for (const actor of [reader, visitor, { uid: null, owner: true }]) {
    const ctx = { actor, store: null, repository: () => assert.fail('Unexpected repository access') };
    for (const route of [
      'drafts/save', 'drafts/upload', 'drafts/list', 'drafts/get', 'drafts/delete',
      'posts/get', 'posts/list', 'posts/history', 'posts/status', 'posts/publish',
      'posts/restore', 'posts/withdraw', 'posts/delete'
    ]) {
      await assert.rejects(dispatch(ctx, route, { ...post, owner: true, uid: owner.uid }),
        { status: actor.uid ? 403 : 401 });
    }
  }
  assert.deepEqual((await dispatch({ actor: visitor }, 'session', {})).user, null);
  assert.deepEqual((await dispatch({ actor: owner }, 'session', {})).user, owner);
  assert.doesNotMatch(asError(new Error('private details')).error, /private details/);
});

test('draft saves use optimistic versions and keep uploads private until publication', async () => {
  const { run, commits, store } = fixture();
  const data = { ...post, blocks: [{ id: 'part-1', html: '<p>Example</p>' }] };
  const first = await run('drafts/save', { key, data });
  assert.equal(first.version, 1);
  await run('drafts/upload', { key, name: 'note.png', data: png });
  const latest = { ...data, title: 'Second draft' };
  const second = await run('drafts/save', { key, version: first.version, data: latest });
  assert.equal(second.version, 2);
  await assert.rejects(run('drafts/save', { key, version: first.version, data }), { status: 409 });
  const draft = await run('drafts/get', { key });
  assert.deepEqual(draft.data, latest);
  assert.equal(draft.files[0].data, png);
  assert.equal((await run('drafts/list')).items[0].title, latest.title);
  assert.equal(commits.length, 0);
  await assert.rejects(run('drafts/delete', { key, version:first.version }), { status:409 });
  assert.equal((await run('drafts/get', { key })).version, second.version);
  await run('drafts/delete', { key, version:second.version });
  await assert.rejects(run('drafts/get', { key }), { status: 404 });
  assert.equal(await store.get('uploads/' + key), null);
});

test('only referenced attachments from the current draft enter the same commit as the post', async () => {
  const { run, commits } = fixture();
  const upload = name => run('drafts/upload', { key, name, data: png });
  for (const name of ['bad.pdf','bad.svg','bad.webp']) await assert.rejects(upload(name), { status: 400 });
  const { url } = await upload('photo.PNG');
  assert.match(url, /^\/assets\/uploads\/[a-f0-9-]{36}\.png$/);
  await upload('unused.png');
  const markdown = post.markdown + '\n\n![Photo](' + url + ')';
  const published = await run('posts/publish', { ...post, key, markdown, create: true });
  assert.equal(published.path, '/blog/posts/notes/');
  assert.equal(commits.length, 1);
  const { changes } = commits[0];
  assert.deepEqual(Object.keys(changes).sort(), [
    url.slice(1), 'content/blog/notes/index.md', 'content/blog/notes/metadata.json'
  ]);
  assert.equal(changes[url.slice(1)].toString('base64'), png);
  assert.equal(changes['content/blog/notes/index.md'].toString(), markdown);
  const meta = JSON.parse(changes['content/blog/notes/metadata.json']);
  assert.ok(published.updatedAt);
  assert.equal(published.updatedAt, meta.updatedAt);
  assert.equal(meta.lang, 'zh-CN');
  assert.equal(meta.commentsEnabled, true);
  assert.equal((await run('posts/status', { sha: published.sha })).status, 'published');
});

test('publishing rejects stale changes and preserves separate Blog and Column histories', async () => {
  const { run, head, commits } = fixture();
  const id = 'column-notes';
  const original = await run('posts/publish', { ...post, id, create: true });
  assert.equal(original.path, '/column/posts/notes/');
  await assert.rejects(run('posts/publish', { ...post, id, create: true }), { status: 409 });
  await run('posts/publish', { ...post, create: true });
  await assert.rejects(run('posts/publish', { ...post, id, ref: original.sha }), { status: 409 });
  const edited = { ...post, id, ref: head(), markdown: 'Revision', commentsEnabled: false };
  await run('posts/publish', edited);
  assert.equal(commits.length, 3);
  const present = await run('posts/get', { id });
  assert.equal(present.markdown, 'Revision');
  assert.equal(present.commentsEnabled, false);
  assert.equal((await run('posts/get', { id, at: original.sha })).markdown, post.markdown);
  assert.equal((await run('posts/history', { id })).items.length, 2);
  assert.equal((await run('posts/get', { id: post.id })).markdown, post.markdown);
  const list = await run('posts/list');
  assert.deepEqual(list.items.map(row => row.id).sort(),
    ['blog-ecg762-hw12', 'blog-notes', 'blog-old', 'column-notes']);
});

test('withdraw and restore retain sources, and permanent deletion requires the article ID', async () => {
  const { run, head, snapshot } = fixture();
  await run('posts/publish', { ...post, create: true });
  for (const id of [post.id, 'blog-old']) {
    const source = id === post.id ? 'content/blog/notes/index.md' : oldPath;
    const initial = snapshot()[source];
    assert.equal((await run('posts/withdraw', { id, ref: head() })).hidden, true);
    assert.equal((await run('posts/get', { id })).hidden, true);
    assert.equal((await run('posts/restore', { id, ref: head() })).hidden, false);
    assert.deepEqual(snapshot()[source], initial);
    await assert.rejects(run('posts/delete', { id, ref: head(), confirm: 'different' }), { status: 400 });
    await run('posts/delete', { id, ref: head(), confirm: id });
    assert.equal(snapshot()[source], undefined);
    await assert.rejects(run('posts/get', { id }), { status: 404 });
  }
  assert.equal(snapshot()['content/blog/notes/metadata.json'], undefined);
  await assert.rejects(run('posts/publish', { ...post, create:true }), { status:409 });
  assert.ok(!JSON.parse(snapshot()['blog/posts.json']).some(row => row.path === '/blog/posts/old/'));
});

test('legacy updates preserve the page shell and keep Word report corrections separate', async () => {
  const { run, head, snapshot } = fixture();
  const old = await run('posts/get', { id: 'blog-old' });
  assert.equal(old.format, 'html');
  const original = snapshot()[oldPath];
  const block = old.blocks[0];
  await assert.rejects(run('posts/publish', { ...old, blocks: [{ ...block, html: '<p>Lost anchor</p>' }] }), { status: 400 });
  const html = block.html.replace('Original text', 'Revised text');
  const result = await run('posts/publish', { ...old, blocks: [{ id: block.id, html }] });
  assert.ok(result.updatedAt);
  assert.equal(result.updatedAt, JSON.parse(snapshot()['blog/posts.json'])[0].updatedAt);
  assert.equal(snapshot()[oldPath].toString(), original.replace('Original text', 'Revised text'));
  const id = 'blog-ecg762-hw12';
  const homework = await run('posts/get', { id });
  assert.deepEqual(homework.blocks.map(block => block.id), ['errata']);
  await run('posts/publish', { ...homework, blocks: [{ id: 'errata', html: '<p>Correction</p>' }] });
  const corrected = snapshot()[reportPath].toString();
  assert.ok(corrected.includes(report));
  assert.ok(corrected.indexOf('Correction') > corrected.indexOf(report) + report.length);
  await assert.rejects(run('posts/delete', { id, ref: head(), confirm: id }), { status: 400 });
});

test('invalid dates, duplicate addresses, the exam clock and blank posts never create a commit', async () => {
  const { run, commits } = fixture();
  for (const patch of [{ date: '2026-02-29' }, { id: 'column-exam-clock' }, { title: '' },
    { markdown: '   ' }, { id: 'blog-title with spaces' }]) {
    await assert.rejects(run('posts/publish', { ...post, create: true, ...patch }), { status: 400 });
  }
  await assert.rejects(run('posts/publish', { ...post, id: 'blog-old', create: true }), { status: 409 });
  assert.equal(commits.length, 0);
});
