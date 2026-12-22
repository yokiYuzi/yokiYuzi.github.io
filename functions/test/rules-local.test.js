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
    const request = (path,body,{admin=false,method=body === undefined ? 'GET':'PUT',query={}}={}) =>
      fetch(root+'/'+path+'.json?'+new URLSearchParams({ns,...query}),{
        method, redirect:'error',
        headers:{'Content-Type':'application/json',...(admin ? {Authorization:'Bearer owner'}:{})},
        body:JSON.stringify(body)
      });
    const denied = async (path,body,options) => {
      const response = await request(path,body,options);
      assert.ok([401,403].includes(response.status),path+' expected permission denied, got '+response.status);
    };
    const readPublic = async path => {
      const response = await request(path);
      assert.equal(response.status,200,path);
      return response.json();
    };
    const rules = JSON.parse(readFileSync(new URL('../../database.rules.json',import.meta.url),'utf8'));
    const setup = await request('.settings/rules',rules,{admin:true});
    assert.ok(setup.ok,await setup.text());
    const app = initializeApp({projectId:ns,databaseURL:root+'?ns='+ns,
      credential:{getAccessToken:async () => ({access_token:'owner',expires_in:3600})}},ns);
    t.after(() => deleteApp(app));
    const db = getDatabase(app);
    const store = firebaseStore(db);
    for (const path of ['','comments/blog-note','guestbook','counts','drafts','limits','hidden','uploads','myComments']) {
      await denied(path);
      await denied(path,{message:'text'});
    }

    // Exercise the same anonymous requests as visitor-tracker.js and the visitor map.
    assert.ok((await request('total',1)).ok);
    assert.ok((await request('total',2)).ok);
    for (const value of [1,2,32,null]) await denied('total',value);
    assert.equal(await readPublic('total'),2);
    const place = {city:'City',country:'Country',country_code:'US'};
    const location = {...place,lat:1,lon:2,count:1,last_visit:Date.now()};
    assert.ok((await request('locations/US_1_2',location)).ok);
    assert.deepEqual(await readPublic('locations/US_1_2'),location);
    assert.ok((await request('locations/US_1_2/count',2)).ok);
    const now = Date.now();
    assert.ok((await request('locations/US_1_2/last_visit',now)).ok);
    await denied('locations/US_1_2/count',4);
    await denied('locations/US_1_2/city','changed');
    await denied('locations/US_1_2/last_visit',now-700000);
    await denied('locations/US_1_2',null);
    await denied('locations/invalid',{...location,lat:91});
    await denied('locations/invalid',{...location,count:2});
    assert.deepEqual(await readPublic('locations'),{US_1_2:{...location,count:2,last_visit:now}});

    const recent = {...place,page:'/blog/note/',ts:now};
    const posted = await request('recents',recent,{method:'POST'});
    assert.ok(posted.ok);
    const {name:key} = await posted.json();
    assert.ok(key);
    await denied('recents/'+key,{...recent,page:'/changed/'});
    await denied('recents/'+key,null);
    for (const invalid of [{ts:now-700000},{ts:now+120000},{country_code:'us'},{page:'x'.repeat(257)},{extra:1}]) {
      await denied('recents',{...recent,...invalid},{method:'POST'});
    }
    assert.deepEqual(await readPublic('recents'),{[key]:recent});

    const author = {uid:'admin',owner:true,ownerId:'admin',name:'Chang',rateKey:'admin'};
    const guest = {uid:null,owner:false,ownerId:'admin',name:null,rateKey:'guest'};
    const call = (actor,action,args) => comments(store,async () => ({'blog-note':true}),actor,action,
      {articleId:'blog-note',...args});
    const {item} = await call(guest,'add',{message:'Guest'});
    assert.ok((await request('comments/blog-note/'+item.id,undefined,{admin:true})).ok);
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

    // Old guestbook entries stay in place. Only the first list initializes the counter.
    const legacy = {
      first:{message:'First',ts:1,likes:4},
      second:{message:'Second',ts:2,likes:0},
      third:{message:'Third',ts:3,likes:2}
    };
    await db.ref('guestbook').set(legacy);
    assert.equal(await store.get('counts/guestbook'),null);
    const newest = await call(guest,'list',{articleId:'guestbook'});
    assert.equal(newest.total,3);
    assert.deepEqual(newest.items.map(row => row.id),['third','second','first']);
    for (const [articleId,total] of [['guestbook',3],['blog-note',12]]) {
      const path = 'counts/'+articleId;
      await denied(path);
      await denied(path,total+1);
      await denied(path,null);
      assert.equal(await store.get(path),total);
      const thread = articleId === 'guestbook' ? 'guestbook' : 'comments/'+articleId;
      for (const sort of ['ts','likes']) {
        await denied(thread,undefined,{query:{orderBy:JSON.stringify(sort),limitToLast:1}});
      }
    }
    const top = await call(guest,'list',{articleId:'guestbook',sort:'top'});
    assert.deepEqual(top.items.map(row => row.id),['first','third','second']);
    assert.equal(top.total,3);
    assert.deepEqual(await store.get('guestbook'),legacy);
    assert.equal(await store.get('counts/guestbook'),3);
    const draft = {key:'demo',data:{title:'Title',markdown:'$x$'}};
    await drafts(store,'save',draft);
    const saves = await Promise.allSettled([1,2].map(() => drafts(store,'save',{...draft,version:1})));
    assert.equal(saves.filter(s => s.status === 'fulfilled').length,1);
    assert.equal((await drafts(store,'get',draft)).version,2);
    await drafts(store,'delete',{key:'demo',version:2});
    await assert.rejects(drafts(store,'get',draft),{status:404});
  });
