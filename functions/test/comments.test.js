import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comments } from '../src/comments.js';
import { memoryStore } from '../../scripts/memory.mjs';

const articleId = 'blog-example';
const manifest = async () => ({ [articleId]: true, 'column-example': true, 'blog-closed': false });
const visitor = { uid: null, name: '', owner: false, ownerId: 'owner', rateKey: 'network-a' };
const reader = { ...visitor, uid: 'account', name: 'Lin', rateKey: 'network-b' };
const author = { ...visitor, uid: 'owner', name: 'Chang', owner: true, rateKey: 'network-c' };

function setup() {
  const store = memoryStore();
  const run = (actor, action, data = {}) => comments(store, manifest, actor, action, { articleId, ...data });
  return { store, run };
}

test('article identity and public projection are controlled by the server', async () => {
  const { run } = setup();
  const { item } = await run(visitor, 'add', {
    message: '  Public feedback  ', uid: 'owner', author: true, registered: true,
    likes: 999, country_code: 'US', city: 'Denver'
  });
  assert.equal(item.message, 'Public feedback');
  assert.equal(item.name, 'Anonymous');
  assert.equal(item.registered, false);
  assert.equal(item.author, false);
  assert.equal(item.likes, 0);
  assert.equal(item.city, '');
  const signed = await run(reader, 'add', { name: 'Claimed name', message: 'Signed' });
  assert.equal(signed.item.name, reader.name);
  assert.equal(signed.item.mine, true);
  const published = await run(author, 'add', { message: 'Thanks' });
  assert.equal(published.item.author, true);
  const page = await run(visitor, 'list');
  assert.equal(page.total, 3);
  for (const row of page.items) {
    assert.equal(row.mine, false);
    for (const key of ['uid', 'votes', 'rateKey']) assert.ok(!(key in row));
  }
  assert.equal((await run(visitor, 'list', { articleId: 'column-example' })).total, 0);
});

test('signed-in readers can choose an anonymous identity with no stored account link', async () => {
  const { run, store } = setup();
  const { item } = await run(author, 'add', { message: 'A note', anonymous: true, name: 'Chang' });
  assert.equal(item.name, 'Anonymous');
  assert.equal(item.author, false);
  assert.equal(item.registered, false);
  assert.equal(item.mine, false);
  assert.equal((await store.get('comments/' + articleId + '/' + item.id)).uid, undefined);
});

test('replies stay in their article, and hidden or deleted text is omitted from quotations', async () => {
  const { run } = setup();
  const { item } = await run(visitor, 'add', { name: 'Ada', message: 'Hello' });
  const id = item.id;
  const reply = { parentId: id, message: 'Welcome' };
  await assert.rejects(run(reader, 'add', { ...reply, articleId: 'column-example' }), { status: 404 });
  const response = await run(reader, 'add', reply);
  assert.equal(response.item.parentName, 'Ada');
  assert.equal(response.item.parentMessage, 'Hello');
  await assert.rejects(run(reader, 'hide', { id }), { status: 403 });
  await run(author, 'hide', { id });
  const hidden = await run(visitor, 'list');
  assert.equal(hidden.total, 1);
  assert.equal(hidden.items[0].parentMessage, '');
  await assert.rejects(run(reader, 'restore', { id }), { status: 403 });
  await run(author, 'restore', { id });
  assert.equal((await run(visitor, 'list')).total, 2);
  await run(author, 'delete', { id });
  assert.equal((await run(visitor, 'list')).items[0].parentMessage, '');
  await assert.rejects(run(author, 'restore', { id }), { status: 404 });
});

test('only the signed-in writer can edit their message', async () => {
  const { run } = setup();
  const { item } = await run(reader, 'add', { message: 'Original' });
  const edit = { id: item.id, message: 'Revision' };
  for (const other of [visitor, author, { ...reader, uid: 'other' }]) {
    await assert.rejects(run(other, 'edit', edit), { status: 403 });
  }
  await assert.rejects(run(visitor, 'delete', edit), { status: 403 });
  await run(reader, 'edit', edit);
  assert.equal((await run(visitor, 'list')).items[0].message, 'Revision');
  await run(reader, 'delete', edit);
  assert.equal((await run(visitor, 'list')).total, 0);
});

test('rate limits protect repeated posts, and likes are idempotent per viewer', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { run } = setup();
  const { item } = await run(visitor, 'add', { message: 'Note' });
  await assert.rejects(run(visitor, 'add', { message: 'Another' }), { status: 429, retryAfter: 15 });
  now += 16000;
  await assert.rejects(run(visitor, 'add', { message: 'note' }), { status: 429, retryAfter: 164 });
  const vote = (actor, liked = true) => run(actor, 'like', { id: item.id, liked });
  assert.deepEqual(await vote(reader), { likes: 1, liked: true });
  await assert.rejects(vote(reader), { status: 429 });
  now += 1000;
  assert.equal((await vote(reader)).likes, 1);
  assert.equal((await vote(visitor)).likes, 2);
  now += 1000;
  assert.deepEqual(await vote(reader, false), { likes: 1, liked: false });
  assert.equal((await run(reader, 'list')).items[0].liked, false);
  assert.equal((await run(visitor, 'list')).items[0].liked, true);
});

test('pagination keeps equal timestamps and like totals in a stable order', async () => {
  const { store, run } = setup();
  const oldIds = [];
  for (let i = 0; i < 21; i++) {
    oldIds.push(await store.add('guestbook', { message: String(i), name: 'Guest', ts: 100, likes: 0 }));
  }
  const id = 'guestbook';
  const { item } = await run(visitor, 'add', {
    articleId: id, message: 'New note', city: 'Paris', country: 'France', country_code: 'FR'
  });
  assert.equal(item.city, 'Paris');
  for (const sort of ['new', 'top']) {
    const all = [];
    let cursor = null;
    do {
      const page = await run(reader, 'list', { articleId: id, sort, cursor });
      assert.equal(page.total, 22);
      assert.ok(page.items.length <= 10);
      all.push(...page.items.map(row => row.id));
      cursor = page.next;
    } while (cursor && all.length <= 22);
    assert.deepEqual(all, [item.id, ...oldIds.slice().reverse()]);
  }
});

test('invalid messages, unavailable articles and malformed cursors are rejected', async () => {
  const { run } = setup();
  for (const data of [
    { message: ' ' }, { message: 'x'.repeat(1001) }, { message: 'hello', name: 'x'.repeat(41) },
    { message: 'https://site.test/ '.repeat(4) }, { message: ['not a string'] }
  ]) await assert.rejects(run(visitor, 'add', data), { status: 400 });
  for (const id of ['blog-missing', 'blog-closed', 'unknown']) {
    await assert.rejects(run(visitor, 'list', { articleId: id }), { status: 404 });
    await assert.rejects(run(visitor, 'add', { articleId: id, message: 'Hello' }), { status: 404 });
  }
  await assert.rejects(run(visitor, 'list', { cursor: { key: 'ok', value: '1' } }), { status: 400 });
});

test('private history follows ownership, anonymous posting and moderation', async () => {
  const { run } = setup();
  await assert.rejects(run(visitor, 'mine'), { status: 401 });
  await assert.rejects(run(reader, 'hidden'), { status: 403 });
  const { item } = await run(reader, 'add', { message: 'Mine' });
  await run(author, 'add', { message: 'Anonymous note', anonymous: true });
  assert.deepEqual((await run(author, 'mine')).items, []);
  assert.deepEqual((await run(reader, 'mine')).items, [
    { id: item.id, articleId, message: 'Mine', ts: item.ts }
  ]);
  const target = { id: item.id };
  await run(author, 'hide', target);
  assert.deepEqual((await run(reader, 'mine')).items, []);
  assert.equal((await run(author, 'hidden')).items[0].id, item.id);
  await run(author, 'restore', target);
  assert.deepEqual((await run(author, 'hidden')).items, []);
  assert.equal((await run(reader, 'mine')).items.length, 1);
  await run(reader, 'delete', target);
  assert.deepEqual((await run(reader, 'mine')).items, []);
});
