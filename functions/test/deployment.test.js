import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

// Exercise the same SDK discovery used by the CLI with no real credentials.
function discover(env) {
  return spawnSync(process.execPath, ['--input-type=module','-e', `
    import {api} from './src/index.js';
    const {httpsTrigger,secretEnvironmentVariables,maxInstances} = api.__endpoint;
    console.log(JSON.stringify({
      invoker:httpsTrigger.invoker,
      secrets:secretEnvironmentVariables.map(s=>s.key).sort(),
      maxInstances
    }));
  `], {env,encoding:'utf8',cwd:new URL('../',import.meta.url)});
}

test('comments can deploy without a publishing key and support a private rollout', () => {
  for (const [env,invoker] of [[{},'public'], [{PRIVATE_ROLLOUT:'true'},'private']]) {
    const result=discover(env);
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{invoker:[invoker],secrets:['COMMENT_SALT'],maxInstances:1});
  }
});

test('partial publisher configuration cannot silently grant access', () => {
  const partial=discover({GITHUB_APP_ID:'77'});
  assert.notEqual(partial.status,0);
  assert.match(partial.stderr,/requires both GitHub/);
  const full=discover({GITHUB_APP_ID:'77',GITHUB_INSTALLATION_ID:'12',OWNER_UID:'owner'});
  assert.equal(full.status,0,full.stderr);
  assert.deepEqual(JSON.parse(full.stdout).secrets,['COMMENT_SALT','GITHUB_PRIVATE_KEY']);
});
