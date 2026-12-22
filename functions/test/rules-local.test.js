import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getDatabase} from 'firebase-admin/database';
import {firebaseStore} from '../src/store.js';
import {comments} from '../src/comments.js';
import {drafts} from '../src/posts.js';

// Never read credentials or connect to a production project, even if invoked by CI.
const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
test('Realtime Database emulator enforces publication boundaries and supports server transactions',
  {skip:!host, timeout:20000}, async t => {
    assert.match(host,/^127\.0\.0\.1:\d+$/);
    const ns = 'demo-one-line-'+Date.now();
    const root = 'http://'+host;
    const request = (path,body,admin=false) => fetch(root+'/'+path+'.json?ns='+ns,{
      method:body === undefined ? 'GET':'PUT', redirect:'error',
      headers:{'Content-Type':'application/json',...(admin ? {Authorization:'Bearer owner'}:{})},
      body:JSON.stringify(body)
    });
    const rules = JSON.parse(readFileSync(new URL('../../database.rules.json',import.meta.url),'utf8'));
    const setup = await request('.settings/rules',rules,true);
    assert.ok(setup.ok,await setup.text());
    const app = initializeApp({projectId:ns,databaseURL:root+'?ns='+ns,
      credential:{getAccessToken:async () => ({access_token:'owner',expires_in:3600})}},ns);
    t.after(() => deleteApp(app));
    const db = getDatabase(app);
    const store = firebaseStore(db);
    for (const path of ['','comments/blog-note','guestbook','drafts','limits','hidden','uploads','myComments']) {
      assert.ok([401,403].includes((await request(path)).status),path);
      assert.ok([401,403].includes((await request(path,{message:'text'})).status),path);
    }
    assert.ok((await request('total',1)).ok);
    assert.ok(!(await request('total',32)).ok);
    assert.ok((await request('locations/US_1_2',{lat:1,lon:2,city:'City',country:'Country',
      country_code:'US',count:1,last_visit:Date.now()})).ok);
    assert.ok((await request('locations/US_1_2/count',2)).ok);
    assert.ok((await request('locations/US_1_2/last_visit',Date.now())).ok);
    assert.ok(!(await request('locations/US_1_2/city','changed')).ok);

    const author = {uid:'admin',owner:true,ownerId:'admin',name:'Chang',rateKey:'admin'};
    const guest = {uid:null,owner:false,ownerId:'admin',name:null,rateKey:'guest'};
    const call = (actor,action,args) => comments(store,async () => ({'blog-note':true}),actor,action,
      {articleId:'blog-note',...args});
    const {item} = await call(guest,'add',{message:'Guest'});
    assert.ok((await request('comments/blog-note/'+item.id,undefined,true)).ok);
    await assert.rejects(call(guest,'add',{message:'Guest'}),{status:429});
    await call(author,'add',{message:'Author',parentId:item.id});
    assert.equal((await call(author,'like',{id:item.id,liked:true})).likes,1);
    for (let i=0;i<10;i++) await call({...guest,rateKey:'other'+i},'add',{message:'More'});
    const list = await call(guest,'list');
    const rest = await call(guest,'list',{cursor:list.next});
    assert.equal(list.items.length,10);
    assert.equal(rest.items.length,2);
    assert.equal(rest.items[0].parentMessage,'Guest');
    await call(author,'hide',{id:item.id});
    assert.equal((await call(guest,'list')).total,11);
    await call(author,'restore',{id:item.id});
    assert.equal((await call(guest,'list')).total,12);
    const draft = {key:'demo',data:{title:'Title',markdown:'$x$'}};
    await drafts(store,'save',draft);
    const saves = await Promise.allSettled([1,2].map(() => drafts(store,'save',{...draft,version:1})));
    assert.equal(saves.filter(s => s.status === 'fulfilled').length,1);
    assert.equal((await drafts(store,'get',draft)).version,2);
    await drafts(store,'delete',{key:'demo',version:2});
    await assert.rejects(drafts(store,'get',draft),{status:404});
  });
