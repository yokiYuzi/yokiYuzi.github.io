import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const read = name => readFileSync(new URL('../js/' + name + '.js', import.meta.url), 'utf8')
  .replace(/^import .+;$/gm, '').replace(/^export \{.+;$/gm, '').replace(/^export /gm, '');
const auth = read('auth').replace("import('/vendor/firebase-client.js')", 'Promise.resolve({connect})');
const studio = read('studio');

async function setup(t, config, url = 'https://site.test/') {
  const { window } = new JSDOM('<div class="nav-tools"></div><p id="status"></p>', {
    url, runScripts: 'outside-only'
  });
  t.after(() => window.close());
  const calls = [];
  let connections = 0;
  window.config = config;
  window.connect = (_settings, notify) => { connections++; notify(null); return {}; };
  window.fetch = async (url, options) => {
    calls.push({ url, ...options });
    return { ok: true, json: async () => ({}) };
  };
  window.eval(auth + '\n' + studio + '\nwindow.app = {configured, commentsConfigured, preview, api, start};');
  await new Promise(resolve => setImmediate(resolve));
  let opened = false;
  window.app.start(() => { opened = true; });
  assert.equal(opened, false);
  const find = selector => window.document.querySelector(selector);
  return { ...window.app, calls, connections, find };
}

test('API-only settings enable guest requests while hiding account and workspace controls', async t => {
  const app = await setup(t, { api: 'https://api.test' });
  assert.equal(app.commentsConfigured, true);
  assert.equal(app.configured, false);
  assert.equal(app.connections, 0);
  assert.equal(app.find('.account-slot, #status button, dialog'), null);
  assert.doesNotMatch(app.find('#status').textContent, /sign in/i);
  assert.equal(app.calls.length, 0);
  await app.api('comments/list', { articleId: 'blog-example' });
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].url, 'https://api.test/comments/list');
  assert.equal(app.calls[0].credentials, 'omit');
  assert.equal(app.calls[0].headers.Authorization, undefined);
  assert.equal(app.calls[0].headers['X-Preview-Role'], undefined);
});

test('empty settings and non-local preview cannot initiate API or account requests', async t => {
  for (const config of [{}, { api: '/api', preview: true }]) {
    const app = await setup(t, config);
    assert.equal(app.commentsConfigured, false);
    assert.equal(app.configured, false);
    assert.equal(app.preview, false);
    assert.equal(app.find('.account-slot, #status button'), null);
    await assert.rejects(app.api('comments/list'), /not connected/);
    assert.equal(app.calls.length, 0);
  }
});

test('full configuration and loopback preview retain their respective sign-in options', async t => {
  const full = await setup(t, { api: 'https://api.test', firebase: { projectId: 'sample' } });
  const local = await setup(t, { api: '/api', preview: true }, 'http://127.0.0.1:4173/');
  for (const app of [full, local]) {
    assert.equal(app.commentsConfigured, true);
    assert.equal(app.configured, true);
    assert.ok(app.find('.account-slot'));
    assert.equal(app.calls.length, 0);
  }
  assert.equal(full.connections, 1);
  assert.equal(full.find('#status button').textContent, 'Sign in with GitHub');
  assert.equal(local.connections, 0);
  assert.equal(local.find('#status button').textContent, 'Local sign in');
});
