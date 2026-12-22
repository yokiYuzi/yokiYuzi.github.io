import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Problem } from '../src/common.js';
import { githubRepository } from '../src/github.js';

const head = '1'.repeat(40);
const next = '2'.repeat(40);
const document = 'content/blog/new-post/index.md';
const repository = 'yokiYuzi/yokiYuzi.github.io';
const api = 'https://api.github.com/repos/' + repository;
const error = status => value => value instanceof Problem && value.status === status;

function mock(...responses) {
  const calls = [];
  const tokens = [];
  const repo = githubRepository({ appId: 123, installationId: 456, privateKey: 'no-real-key' }, {
    createAuth: () => async options => {
      tokens.push(options);
      return { token: 'test-installation' };
    },
    request: async (url, options) => {
      calls.push({ url, ...options });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response instanceof Response ? response : Response.json(response);
    }
  });
  return { repo, calls, tokens };
}

test('reads revision, tree, UTF-8 article and history from the fixed repository', async () => {
  const date = '2026-12-22T12:00:00Z';
  const { repo, calls, tokens } = mock(
    { object: { sha: head } },
    { tree: [{ path: 'content', type: 'tree' }, { path: document, type: 'blob' }] },
    new Response('## 笔记'), new Response(null, { status: 404 }),
    [{ sha: next, commit: { message: 'An update\n\nDetails', committer: { date } } }]
  );
  assert.equal(await repo.head(), head);
  assert.deepEqual(await repo.files(head), [document]);
  assert.equal(await repo.read(document, head), '## 笔记');
  assert.equal(await repo.read('column/posts/absent/index.html', head), null);
  assert.deepEqual(await repo.history(document), [{ sha: next, title: 'An update', date }]);
  assert.equal(calls[0].url, api + '/git/ref/heads/master');
  assert.equal(calls[1].url, api + '/git/trees/' + head + '?recursive=1');
  assert.equal(calls[2].url, api + '/contents/' + document + '?ref=' + head);
  assert.equal(calls[2].headers.Accept, 'application/vnd.github.raw+json');
  assert.equal(calls[3].headers.Authorization, 'Bearer test-installation');
  assert.equal(calls[4].url, api + '/commits?sha=master&path=' + encodeURIComponent(document) + '&per_page=20');
  assert.deepEqual(tokens[0], { type: 'installation', repositoryNames: ['yokiYuzi.github.io'] });
});

test('makes one conditional commit for text, binary attachments and deletions', async () => {
  const { repo, calls } = mock({ data: { createCommitOnBranch: { commit: { oid: next } } } });
  const binary = 'assets/uploads/33fbf356-7d29-4142-b12f-9f63f944ee37.webp';
  const changes = {
    [document]: Buffer.from('正文'),
    'content/blog/new-post/metadata.json': Buffer.from('{}'),
    [binary]: Buffer.from([0, 255]),
    'blog/posts.json': Buffer.from('[]'),
    'column/posts/old-post/index.html': null
  };
  assert.equal(await repo.commit(head, changes, 'Publish article'), next);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/graphql');
  assert.equal(calls[0].method, 'POST');
  const { query, variables: { input } } = JSON.parse(calls[0].body);
  assert.match(query, /createCommitOnBranch/);
  assert.deepEqual(input.branch, { repositoryNameWithOwner: repository, branchName: 'master' });
  assert.equal(input.expectedHeadOid, head);
  assert.deepEqual(input.message, { headline: 'Publish article' });
  assert.deepEqual(input.fileChanges.deletions, [{ path: 'column/posts/old-post/index.html' }]);
  assert.equal(input.fileChanges.additions.length, 4);
  for (const { path, contents } of input.fileChanges.additions) {
    assert.deepEqual(Buffer.from(contents, 'base64'), changes[path]);
  }
});

test('rejects invalid paths, revisions and payloads before authentication', async () => {
  const { repo, calls, tokens } = mock();
  for (const path of [
    'blog/../posts.json', 'blog/posts/../../css/index.html', 'blog/posts/a--b/index.html',
    '/blog/posts.json', 'content/column/./index.md', 'content/blog/a/other.md',
    'content/blog/a%2fb/index.md', 'content/blog/a/index.md\n',
    '.github/workflows/pages.yml', 'assets/uploads/photo.png',
    'assets/uploads/33fbf356-7d29-4142-b12f-9f63f944ee37.svg'
  ]) {
    await assert.rejects(repo.commit(head, { [document]: Buffer.from('ok'), [path]: null }, 'Update'), error(400));
  }
  await assert.rejects(repo.commit(head, {}, 'Empty'), error(400));
  await assert.rejects(repo.commit(head, { [document]: 'text' }, 'Invalid'), error(400));
  await assert.rejects(repo.read(document, '?ref=master'), error(400));
  await assert.rejects(repo.history('.env'), error(400));
  assert.equal(calls.length, 0);
  assert.equal(tokens.length, 0);
});

test('reports conflicts without retries and conceals upstream details', async () => {
  const { repo, calls } = mock(
    { errors: [{ type: 'STALE_DATA' }] }, new Response(null, { status: 409 }),
    { errors: [{ type: 'FORBIDDEN', message: 'sensitive information' }] },
    new Error('sensitive information'), new Response(null, { status: 403 }),
    { truncated: true, tree: [] }
  );
  const publish = () => repo.commit(head, { [document]: Buffer.from('new') }, 'Update');
  await assert.rejects(publish(), error(409));
  await assert.rejects(publish(), error(409));
  assert.equal(calls.length, 2);
  const sanitized = value => error(502)(value) && !value.message.includes('sensitive');
  await assert.rejects(publish(), sanitized);
  await assert.rejects(repo.head(), sanitized);
  await assert.rejects(repo.read(document, head), error(502));
  await assert.rejects(repo.files(head), error(502));
});

test('deployment status follows the matched Pages run for this revision', async () => {
  const { repo, calls } = mock(
    { workflow_runs: [] },
    { workflow_runs: [{ status: 'in_progress' }] },
    { workflow_runs: [{ status: 'completed', conclusion: 'success' }] },
    { workflow_runs: [{ status: 'completed', conclusion: 'cancelled' }] },
    { workflow_runs: [{ status: 'completed', conclusion: 'failure' }] }
  );
  for (const state of ['pending', 'pending', 'published', 'cancelled', 'failed']) {
    assert.equal(await repo.status(next), state);
  }
  assert.equal(calls[0].url, api + '/actions/workflows/pages.yml/runs?branch=master&head_sha=' + next + '&per_page=1');
});
