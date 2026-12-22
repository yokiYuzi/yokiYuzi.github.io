import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));
const note = {
  id: 'first', name: 'Lin', ts: 123456789, message: 'A note.', likes: 0, liked: false,
  registered: true, mine: false, author: false
};
const page = (...items) => ({ items, total: items.length, next: null });

async function render(t, { api, login = !!api, account = null, guestbook = false, lang = 'en', fetch } = {}) {
  const html = guestbook ? read('guestbook/index.html')
    : `<html lang="${lang}"><body><article></article><section id="comments" data-article-id="blog-example"></section></body></html>`;
  const { window } = new JSDOM(html, { url: 'https://site.test/', runScripts: 'outside-only' });
  t.after(() => window.close());
  const find = selector => window.document.querySelector(selector);
  const action = text => [...window.document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
  const calls = [];
  let auth;
  Object.assign(window, {
    fetch: fetch || (() => { throw Error('Unexpected network access'); }),
    configured: login,
    commentsConfigured: !!api,
    api: async (path, data) => {
      calls.push([path, structuredClone(data)]);
      return api(path, data);
    },
    onAuth: listener => { auth = listener; listener(account); },
    signIn: async () => auth({ uid: 'member', owner: false, name: 'Lin' }),
    confirm: () => true
  });
  // Run the browser module against the stubbed authentication and API boundary.
  const component = read('js/comments.js').replace(/^import .+;$/m, '').replace('export function', 'function');
  const boot = guestbook ? find('script[type="module"]:not([src])').textContent.replace(/^\s*import .+;$/m, '') : '';
  window.eval(component + '\n' + boot);
  await tick();
  return { find, action, window, calls, auth };
}

test('unconfigured articles offer a Guestbook link without sending messages to the old database', async t => {
  const { find } = await render(t, { lang: 'zh-CN' });
  assert.equal(find('#comments h2').textContent, '留言');
  assert.equal(find('#comments a').getAttribute('href'), '/guestbook/');
  assert.equal(find('#comments form'), null);
});

for (const guestbook of [false, true]) {
  const articleId = guestbook ? 'guestbook' : 'blog-example';
  test(`${articleId} accepts API-only guest comments without prompting for sign-in or using the old database`, async t => {
    let directRequests = 0;
    const { find, calls } = await render(t, {
      guestbook, login: false,
      fetch() { directRequests++; throw Error('Unexpected direct request'); },
      api(path, data) {
        if (path === 'comments/list') return page();
        if (path === 'comments/add' && data.message === 'Hello') {
          return { item: { ...note, registered: false, name: 'Anonymous', message: data.message } };
        }
        throw Object.assign(Error('Rejected'), { status: 401 });
      }
    });
    assert.equal(find('#gb-login').hidden, true);
    assert.equal(find('#submit-btn').disabled, false);
    assert.equal(calls[0][0], 'comments/list');
    assert.equal(calls[0][1].articleId, articleId);
    find('#gb-msg').value = 'Hello';
    find('#submit-btn').click();
    await tick();
    assert.deepEqual(calls[1], ['comments/add', {
      articleId, name: '', anonymous: false, message: 'Hello', parentId: null
    }]);
    assert.equal(find('.msg-name').textContent, 'Anonymous');
    find('#gb-msg').value = 'Unsent';
    find('#submit-btn').click();
    await tick();
    assert.match(find('#submit-status').textContent, /try again/i);
    assert.doesNotMatch(find('#submit-status').textContent, /sign in/i);
    assert.equal(find('#gb-msg').value, 'Unsent');
    assert.equal(directRequests, 0);
  });
}

test('guest can reply without signing in, page using the exact cursor, and like a comment', async t => {
  const cursor = { key: 'first', value: 123456789 };
  const text = '<img src=x onerror="void 0">';
  const { find, action, calls } = await render(t, {
    api(path, data) {
      if (path === 'comments/list') {
        if (!data.cursor) return { items: [{ ...note, name: text, message: text }], next: cursor, total: 2 };
        return { ...page({ ...note, id: 'older', parentId: 'parent', parentName: text, parentMessage: text }), total: 2 };
      }
      if (path === 'comments/like') return { liked: data.liked, likes: 1 };
      if (path === 'comments/add') return { item: note };
      throw Error('Unexpected API path');
    }
  });
  assert.equal(find('.msg-body').textContent, text);
  assert.equal(action('Edit'), undefined);
  assert.equal(action('Hide'), undefined);
  assert.equal(action('Delete'), undefined);
  find('#load-more-btn').click();
  await tick();
  assert.deepEqual(calls.at(-1)[1].cursor, cursor);
  assert.equal(find('#msg-list').children.length, 2);
  assert.equal(find('#comments img'), null);
  assert.ok(find('.comment-quote').textContent.includes(text));
  find('.like-btn').click();
  await tick();
  assert.equal(find('.like-btn').getAttribute('aria-pressed'), 'true');
  action('Reply').click();
  find('#gb-msg').value = '  Reply  ';
  find('#submit-btn').click();
  await tick();
  assert.deepEqual(calls.find(([path]) => path === 'comments/add')[1], {
    name: '', message: 'Reply', articleId: 'blog-example', anonymous: false, parentId: 'first'
  });
  assert.equal(find('#gb-msg').value, '');
  assert.equal(find('.comment-reply').hidden, true);
  assert.equal(find('article').children.length, 0);
});

test('login keeps the draft, editing belongs to the writer, moderation belongs to the owner', async t => {
  const { find, action, calls, auth } = await render(t, {
    api: path => path === 'comments/list' ? page({ ...note, mine: true }, { ...note, id: 'other' }) : { ok: true }
  });
  assert.equal(find('#gb-login').hidden, false);
  find('#gb-msg').value = 'Draft';
  find('#gb-login').click();
  await tick();
  assert.equal(find('#gb-name').value, 'Lin');
  assert.equal(find('#gb-name').readOnly, true);
  assert.equal(action('Hide'), undefined);
  action('Edit').click();
  find('.comment-edit textarea').value = 'Correction';
  action('Save').click();
  await tick();
  assert.equal(find('.msg-body').textContent, 'Correction');
  assert.equal(find('#gb-msg').value, 'Draft');
  assert.deepEqual(calls.at(-1), ['comments/edit', { id: 'first', message: 'Correction', articleId: 'blog-example' }]);
  find('#gb-anon').click();
  find('#submit-btn').click();
  await tick();
  const added = calls.find(([path]) => path === 'comments/add')[1];
  assert.equal(added.anonymous, true);
  assert.equal(added.name, '');
  auth({ uid: 'author', name: 'Chang', owner: true });
  await tick();
  action('Hide').click();
  await tick();
  action('Delete').click();
  await tick();
  assert.ok(calls.some(([path]) => path === 'comments/hide'));
  assert.ok(calls.some(([path]) => path === 'comments/delete'));
});

test('configured Guestbook never writes directly on rate limit and preserves an unsent message', async t => {
  let requests = 0;
  const { find, calls } = await render(t, {
    guestbook: true, fetch() { requests++; throw new Error('Unexpected network access'); },
    api: path => {
      if (path === 'comments/list') return page();
      throw Object.assign(new Error('Slow down'), { status: 429, retryAfter: 15 });
    }
  });
  find('#gb-msg').value = 'Try again';
  find('#submit-btn').click();
  await tick();
  assert.equal(find('#gb-msg').value, 'Try again');
  assert.equal(calls[1][1].articleId, 'guestbook');
  assert.match(find('#submit-status').textContent, /15s/);
  find('#submit-btn').click();
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(requests, 0);
});

test('legacy Guestbook reads old notes safely, requires no sign-in, and excludes location by default', async t => {
  const log = [];
  const { find, action } = await render(t, {
    guestbook: true, fetch: async (url, init) => {
      log.push([url, init]);
      const data = init.method === 'GET'
        ? { first: { ...note, name: '<u>A</u>', city: '<i>x</i>', country: 'US', author: true }, bad: null }
        : { name: 'new' };
      return { ok: true, json: () => data };
    }
  });
  assert.equal(find('.comment-name u, .msg-meta i, .comment-author'), null);
  assert.equal(find('.msg-name')?.textContent, '<u>A</u>');
  assert.equal(action('Reply'), undefined);
  find('#gb-anon').click();
  assert.equal(find('#gb-name').disabled, true);
  find('#gb-msg').value = 'From a visitor';
  find('#submit-btn').click();
  await tick();
  assert.equal(log.length, 2);
  assert.match(log[1][0], /\/guestbook\.json$/);
  const body = JSON.parse(log[1][1].body);
  assert.equal(body.name, 'Anonymous');
  assert.equal(body.city, null);
  assert.equal(find('#msg-count').textContent, '2');
});
