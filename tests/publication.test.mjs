import assert from 'node:assert/strict';
import test from 'node:test';
import {monitorPublication, verifyPublication} from '../js/publication.js';

const post = {path:'/column/posts/essay/',sha:'b'.repeat(40),updatedAt:'2026-12-22T09:37:25.588Z'};
const article = post.path+'?v='+Date.parse(post.updatedAt);
const meta = '<meta property="article:modified_time" content="'+post.updatedAt+'">';
const html = '<html><head>'+meta+'</head><body>Revised</body></html>';
const immediately = async () => {};

test('a successful workflow still waits for the public catalog and the exact article version',async t => {
  const responses = [
    new Response('Unavailable',{status:503}),
    Response.json([{...post,updatedAt:'2026-12-20'}]),
    Response.json([post]),new Response('<head></head><body>'+meta+'</body>'),
    Response.json([post]),new Response(html)
  ];
  const requests = t.mock.method(globalThis,'fetch',async () => responses.shift());
  const workflow = t.mock.fn(async () => 'published');
  const checking = t.mock.fn();
  const wait = t.mock.fn(immediately);
  assert.equal(await monitorPublication(post,workflow,checking,wait),'published');
  assert.equal(workflow.mock.callCount(),1);
  assert.equal(checking.mock.callCount(),1);
  assert.equal(wait.mock.callCount(),3);
  const catalog = '/column/posts.json';
  assert.deepEqual(requests.mock.calls.map(call => call.arguments[0]),
    [catalog,catalog,catalog,article,catalog,article]);
  for (const call of requests.mock.calls) assert.equal(call.arguments[1].cache,'no-store');
});

test('a missing page or stale cache never reports success, even after polling expires',async t => {
  t.mock.method(globalThis,'fetch',async url => url === article ?
    new Response('',{status:404}) : Response.json([post]));
  assert.equal(await monitorPublication(post,async () => 'published',immediately,immediately),'unverified');
});

test('pending builds, failures and expired authentication never confirm publication',async t => {
  const requests = t.mock.method(globalThis,'fetch',async () => new Response(html));
  const check = workflow => monitorPublication(post,workflow,immediately,immediately);
  assert.equal(await check(async () => 'pending'),'pending');
  assert.equal(await check(async () => 'failed'),'failed');
  await assert.rejects(check(async () => {throw Object.assign(Error('Sign in'),{status:401});}),/Sign in/);
  assert.equal(requests.mock.callCount(),0);
});

test('an older API receipt uses the deployed revision and recovers after a transient status error',async t => {
  const receipt = {sha:post.sha};
  const responses = ['a'.repeat(40),post.sha+'\n'];
  const requests = t.mock.method(globalThis,'fetch',async () => new Response(responses.shift()));
  assert.equal(await verifyPublication(receipt),false);
  let attempts = 0;
  const workflow = async () => {
    if (!attempts++) throw Error('Transient connection failure');
    return 'published';
  };
  assert.equal(await monitorPublication(receipt,workflow,immediately,immediately),'published');
  assert.equal(attempts,2);
  assert.deepEqual(requests.mock.calls.map(call => call.arguments[0]),['/revision.txt','/revision.txt']);
});

test('withdrawal waits for removal from both catalog and article URL',async t => {
  const hidden = {...post,hidden:true};
  const responses = [
    Response.json([post]),
    Response.json([]),new Response(html),
    Response.json([]),new Response(null,{status:503}),
    Response.json([]),new Response(null,{status:404})
  ];
  const requests = t.mock.method(globalThis,'fetch',async () => responses.shift());
  for (const ready of [false,false,false,true]) assert.equal(await verifyPublication(hidden),ready);
  assert.equal(requests.mock.calls.at(-1).arguments[0],post.path);
  assert.equal(requests.mock.calls.at(-1).arguments[1].method,'HEAD');
});

test('a later deployment can include the exact article from a cancelled build',async t => {
  const responses = [Response.json([]),Response.json([post]),new Response(html)];
  t.mock.method(globalThis,'fetch',async () => responses.shift());
  const workflow = t.mock.fn(async () => 'cancelled');
  const wait = t.mock.fn(immediately);
  assert.equal(await monitorPublication(post,workflow,immediately,wait),'published');
  assert.equal(workflow.mock.callCount(),1);
  assert.equal(wait.mock.callCount(),1);
});
