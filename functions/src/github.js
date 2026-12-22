import { createAppAuth } from '@octokit/auth-app';
import { Problem, check } from './common.js';

const name = 'yokiYuzi.github.io';
const repository = 'yokiYuzi/' + name;
const branch = 'master';
const api = 'https://api.github.com';
const rest = api + '/repos/' + repository;
const revision = /^[0-9a-f]{40}$/;
const paths = [
  /^(blog|column)\/posts\.json$/,
  /^(blog|column)\/posts\/[a-z0-9]+(?:-[a-z0-9]+)*\/index\.html$/,
  /^content\/(blog|column)\/[a-z0-9]+(?:-[a-z0-9]+)*\/(index\.md|metadata\.json)$/,
  /^assets\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|webp|png|gif|pdf|docx)$/
];
const mutation = `mutation Publish($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid } }
}`;

function validPath(path) {
  check(typeof path === 'string' && paths.some(pattern => pattern.test(path)), 'Invalid content path.');
  return path;
}

function sha(value, status = 400) {
  check(typeof value === 'string' && revision.test(value), 'Invalid repository revision.', status);
  return value;
}

function conflict() {
  return new Problem(409, 'The repository has changed. Reload and compare your draft.');
}

export function githubRepository({ appId, installationId, privateKey },
                                 { createAuth = createAppAuth, request = fetch } = {}) {
  let auth;
  async function github(route, { input, raw = false } = {}) {
    const url = input ? api + '/graphql' : rest + route;
    let response;
    try {
      auth ??= createAuth({ appId, installationId, privateKey: privateKey.replace(/\\n/g, '\n') });
      const { token } = await auth({ type: 'installation', repositoryNames: [name] });
      response = await request(url, {
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'User-Agent': 'One-Line-Publisher',
          'X-GitHub-Api-Version': '2026-03-10',
          ...(input && { 'Content-Type': 'application/json' })
        },
        ...(input && { method: 'POST', body: JSON.stringify({ query: mutation, variables: { input } }) }),
        redirect: 'error',
        signal: AbortSignal.timeout(30000)
      });
    } catch {
      // Authentication errors can contain signed request metadata. Keep them out of HTTP errors and logs.
      throw new Problem(502, 'Unable to reach GitHub. Check the app installation and try again.');
    }
    if (raw && response.status === 404) return null;
    if (input && response.status === 409) throw conflict();
    check(response.ok, 'GitHub request failed (' + response.status + ').', 502);
    try {
      return raw ? await response.text() : await response.json();
    } catch {
      throw new Problem(502, 'Could not read the GitHub response.');
    }
  }

  return {
    async head() {
      const data = await github('/git/ref/heads/' + branch);
      return sha(data.object?.sha, 502);
    },
    async files(ref) {
      const data = await github('/git/trees/' + sha(ref) + '?recursive=1');
      check(!data.truncated && Array.isArray(data.tree), 'GitHub returned an incomplete file list.', 502);
      return data.tree.filter(item => item.type === 'blob').map(item => item.path);
    },
    async read(path, ref) {
      return github('/contents/' + validPath(path) + '?ref=' + sha(ref), { raw: true });
    },
    async commit(expectedHead, changes, title) {
      const additions = [], deletions = [];
      for (const [path, contents] of Object.entries(changes)) {
        validPath(path);
        check(contents === null || Buffer.isBuffer(contents), 'Invalid file contents.');
        if (contents === null) deletions.push({ path });
        else additions.push({ path, contents: contents.toString('base64') });
      }
      check(additions.length || deletions.length, 'No changes to publish.');
      const result = await github('/graphql', { input: {
        branch: { repositoryNameWithOwner: repository, branchName: branch },
        expectedHeadOid: sha(expectedHead),
        message: { headline: title },
        fileChanges: { additions, deletions }
      } });
      if (result.errors?.length) {
        if (result.errors.some(error => ['STALE_DATA', 'CONFLICT'].includes(error.type) ||
          /expected (?:branch|head)|expectedHeadOid|head (?:has )?changed/i.test(error.message))) {
          throw conflict();
        }
        throw new Problem(502, 'GitHub rejected the commit. Check branch protection and app permissions.');
      }
      return sha(result.data?.createCommitOnBranch?.commit?.oid, 502);
    },
    async status(id) {
      const params = new URLSearchParams({ branch, head_sha: sha(id), per_page: '1' });
      const data = await github('/actions/workflows/pages.yml/runs?' + params);
      const run = data.workflow_runs?.[0];
      if (!run || run.status !== 'completed') return 'pending';
      // A later push can replace a queued Pages run while keeping its article changes.
      if (run.conclusion === 'cancelled') return 'cancelled';
      return run.conclusion === 'success' ? 'published' : 'failed';
    },
    async history(path) {
      const params = new URLSearchParams({ sha: branch, path: validPath(path), per_page: '20' });
      const rows = await github('/commits?' + params);
      return rows.map(({ sha, commit }) => ({
        sha, title: commit.message.split(/\r?\n/, 1)[0], date: commit.committer.date
      }));
    }
  };
}
