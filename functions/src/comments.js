import { createHash } from 'node:crypto';
import { Problem, check, field, articlePattern, keyPattern } from './common.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const active = row => row && typeof row.message === 'string' && !row.hidden;
const trim = (text, max) => typeof text === 'string' ? text.slice(0,max) : '';

// The public projection never exposes UIDs, voter identities or rate-limit keys.
function project(id, row, actor, voter, parent) {
  return {
    id, name: trim(row.name,40) || 'Anonymous', message: trim(row.message,1000),
    ts: Number(row.ts) || 0, likes: Number(row.likes) || 0, liked: !!row.votes?.[voter],
    author: !!actor.ownerId && row.uid === actor.ownerId, registered: !!row.uid,
    mine: !!actor.uid && row.uid === actor.uid, parentId: row.parentId || null,
    parentName: active(parent) ? parent.name : '', parentMessage: active(parent) ? trim(parent.message,180) : '',
    city: trim(row.city,80), country: trim(row.country,80),
    country_code: /^[A-Z]{2}$/.test(row.country_code) ? row.country_code : ''
  };
}

async function limit(store, actor, kind, message = '') {
  const now = Date.now();
  const path = 'limits/' + kind + '/' + actor.rateKey;
  const minDelay = kind === 'post' ? 15000 : 400;
  const signature = hash(message);
  let wait = 0;
  await store.change(path, old => {
    const elapsed = now - (old?.time || 0);
    const span = old?.signature === signature && message ? 180000 : minDelay;
    if (elapsed < span) { wait = Math.ceil((span - elapsed)/1000); return; }
    wait = 0;
    return {time: now, signature};
  });
  if (wait) throw new Problem(429, 'Please wait before trying again.', wait);
}

function cleanMessage(value) {
  const message = field(value,1000,true);
  check((message.match(/https?:\/\//gi) || []).length <= 3, 'Please include at most three links.');
  return message;
}

export async function comments(store, manifest, actor, action, body) {
  const {articleId, id} = body;
  const mine = actor.uid && 'myComments/'+hash(actor.uid);
  if (action === 'mine') {
    check(mine,'Sign in to view your comments.',401);
    const live = await manifest();
    const refs = Object.entries(await store.get(mine) || {}).filter(([,row]) =>
      row.articleId === 'guestbook' || live[row.articleId]).sort(([,a],[,b]) => b.ts-a.ts);
    const offset = Number.isInteger(body.offset) && body.offset > 0 ? body.offset : 0;
    const rows = await Promise.all(refs.slice(offset,offset+20).map(async ([id,{articleId}]) => {
      const path = articleId === 'guestbook' ? 'guestbook' : 'comments/'+articleId;
      const row = await store.get(path+'/'+id);
      if (row?.uid !== actor.uid) return null;
      return {id,articleId,message:row.message,ts:row.ts};
    }));
    return {items:rows.filter(Boolean),more:refs.length > offset+20};
  }
  if (action === 'hidden') {
    check(actor.owner,'Author only.',403);
    const rows = Object.entries(await store.get('hidden') || {});
    return {items:rows.flatMap(([articleId,group]) => Object.entries(group).map(([id,row]) =>
      ({articleId,id,name:row.name,message:row.message,ts:row.ts})))};
  }
  const guest = articleId === 'guestbook';
  check(guest || (typeof articleId === 'string' && articlePattern.test(articleId) &&
    articleId.length <= 120 && (await manifest())[articleId] === true), 'Comments unavailable.',404);
  const root = guest ? 'guestbook' : 'comments/' + articleId;
  const voter = actor.uid ? hash('account:' + actor.uid) : actor.rateKey;
  const view = async (key,row) => project(key, row, actor, voter, row.parentId && keyPattern.test(row.parentId)
    ? await store.get(root + '/' + row.parentId) : null);
  const countKey = 'counts/' + articleId;

  if (action === 'list') {
    const sort = body.sort === 'top' ? 'likes' : 'ts';
    const cursor = body.cursor;
    if (cursor) check(typeof cursor.key === 'string' && keyPattern.test(cursor.key) &&
      Number.isFinite(cursor.value), 'Invalid cursor.');
    const [page, count] = await Promise.all([store.page(root,sort,cursor,11), store.get(countKey)]);
    let total = count;
    // Bootstrap the pre-existing Guestbook counter only once.
    if (guest && total == null) {
      const size = Object.values(await store.get(root) || {}).filter(active).length;
      total = await store.change(countKey, n => n ?? size);
    }
    const items = await Promise.all(page.slice(0,10).map(([key,row]) => view(key,row)));
    const last = page[9];
    return {items, total: total || items.length, next: page.length > 10 ?
      {key:last[0], value:Number(last[1][sort]) || 0} : null};
  }

  if (action === 'add') {
    const message = cleanMessage(body.message);
    const uid = body.anonymous ? null : actor.uid;
    const name = body.anonymous ? 'Anonymous' : uid ? actor.name :
      field(body.name ?? '',40) || 'Anonymous';
    const parentId = body.parentId || null;
    if (parentId) check(typeof parentId === 'string' && keyPattern.test(parentId) &&
      active(await store.get(root + '/' + parentId)), 'Original comment unavailable.',404);
    await limit(store, actor, 'post', message.toLowerCase());
    const item = {message, name, ts:Date.now(), likes:0};
    if (uid) item.uid = uid;
    if (parentId) item.parentId = parentId;
    if (guest && /^[A-Z]{2}$/.test(body.country_code)) {
      item.country_code = body.country_code;
      item.city = trim(body.city,80); item.country = trim(body.country,80);
    }
    if (guest && (await store.get(countKey)) == null) {
      const size = Object.values(await store.get(root) || {}).filter(active).length;
      await store.change(countKey,n => n ?? size);
    }
    const key = await store.add(root, item);
    if (uid) await store.change(mine+'/'+key, () => ({articleId,ts:item.ts}));
    await store.change(countKey, n => (n || 0)+1);
    return {item:await view(key, item)};
  }

  check(typeof id === 'string' && keyPattern.test(id), 'Invalid comment.');
  const path = root + '/' + id;
  check(['edit','like','delete','hide','restore'].includes(action), 'Unknown action.',404);
  if (action === 'like') {
    check(typeof body.liked === 'boolean','Invalid vote.');
    await limit(store,actor,'vote');
  }
  if (action === 'hide' || action === 'restore') check(actor.owner,'Author only.',403);
  // Keep moderated messages outside the public thread. Deleted messages are not recoverable.
  if (action === 'restore') {
    const old = await store.get('hidden/' + articleId + '/' + id);
    check(old, 'Comment not found.',404);
    await store.move('hidden/' + articleId + '/' + id,path,old);
    await store.change(countKey, n => (n || 0)+1);
    return {ok:true};
  }
  const existing = await store.get(path);
  check(existing, 'Comment not found.',404);
  if (action !== 'like') {
    check((actor.owner && action !== 'edit') || (actor.uid && actor.uid === existing.uid), 'Access denied.',403);
    if (action === 'hide' || action === 'delete') {
      await store.move(path, action === 'hide' ? 'hidden/' + articleId + '/' + id : null,existing);
      if (action === 'delete' && existing.uid) await store.move('myComments/'+hash(existing.uid)+'/'+id,null);
      await store.change(countKey, n => Math.max(0,(n || 0)-1));
      return {ok:true};
    }
    const message = cleanMessage(body.message);
    await store.change(path, row => row ? {...row,message,editedAt:Date.now()} : undefined);
    return {ok:true};
  }
  const updated = await store.change(path, row => {
    if (!row) return;
    const votes = {...row.votes};
    const delta = Number(body.liked) - Number(!!votes[voter]);
    if (body.liked) votes[voter] = true;
    else delete votes[voter];
    return {...row,votes,likes:Math.max(0, (Number(row.likes)||0)+delta)};
  });
  check(updated,'Comment not found.',404);
  return {likes:updated.likes,liked:!!updated.votes?.[voter]};
}
