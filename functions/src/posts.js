import {randomUUID} from 'node:crypto';
import {check, Problem, articlePattern, keyPattern, field} from './common.js';
import {readLegacy, applyLegacy} from './legacy.js';

const json = data => Buffer.from(JSON.stringify(data,null,2) + '\n');
const byteLimit = 7 * 1024 * 1024;
const revision = /^[a-f0-9]{40}$/;
function paths(id) {
  const match = typeof id === 'string' && id.length <= 110 && id.match(articlePattern);
  check(match && id !== 'column-exam-clock', 'Choose a unique URL using lowercase letters, numbers and hyphens.');
  const [,section,slug] = match;
  const dir = 'content/' + section + '/' + slug;
  const path = '/' + section + '/posts/' + slug + '/';
  return {section,slug,path,legacy:path.slice(1)+'index.html',catalog:section+'/posts.json',
    meta:dir+'/metadata.json',source:dir+'/index.md'};
}

async function load(repo, id, ref) {
  const p = paths(id);
  const entries = JSON.parse(await repo.read(p.catalog,ref));
  const entry = entries.find(post => post.path === p.path);
  if (entry) {
    const html = await repo.read(p.legacy,ref);
    check(html, 'Missing article.',404);
    return {format:'html',entries,meta:entry,html};
  }
  const meta = await repo.read(p.meta,ref);
  if (!meta) return null;
  return {format:'markdown',meta:JSON.parse(meta), markdown:await repo.read(p.source,ref)};
}

async function list(repo, ref) {
  const entries = [];
  const files = await repo.files(ref);
  for (const section of ['blog','column']) {
    const catalog = JSON.parse(await repo.read(section+'/posts.json',ref));
    for (const row of catalog) {
      if (!row.path.startsWith('/'+section+'/posts/') || row.path === '/column/posts/exam-clock/') continue;
      entries.push({...row,id:section+'-'+row.path.split('/')[3],format:'html'});
    }
  }
  const metadata = files.filter(path => /^content\/(blog|column)\/[a-z0-9-]+\/metadata\.json$/.test(path));
  for (let i = 0; i < metadata.length; i += 5) {
    entries.push(...await Promise.all(metadata.slice(i,i+5).map(async file => {
      const [,section,slug] = file.split('/');
      const id = section+'-'+slug;
      return {...JSON.parse(await repo.read(file,ref)),id,path:paths(id).path,format:'markdown'};
    })));
  }
  return {items:entries.sort((a,b) => b.date.localeCompare(a.date)), ref};
}

function validateMeta(data) {
  const date = field(data.date,10,true);
  check(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date),'Invalid publication date.');
  const title = field(data.title,220,true);
  const category = field(data.category || '',100);
  check(!/[\r\n]/.test(title + category),'Use a single line for title and category.');
  return {date,title,summary:field(data.summary || '',1500),category,
    lang:data.lang === 'zh-CN' ? 'zh-CN':'en',commentsEnabled:data.commentsEnabled !== false,
    updatedAt:new Date().toISOString()};
}

function upload(file) {
  const ext = field(file.name,255,true).split('.').pop().toLowerCase();
  const header = {jpg:'ffd8ff',jpeg:'ffd8ff',png:'89504e470d0a1a0a',webp:'52494646',gif:'47494638',pdf:'255044462d',docx:'504b0304'};
  check(Object.hasOwn(header,ext) && typeof file.data === 'string', 'Unsupported attachment.');
  const data = Buffer.from(file.data, 'base64');
  check(data.length <= byteLimit && data.subarray(0,8).toString('hex').startsWith(header[ext]) &&
    (ext !== 'webp' || data.subarray(8,12).toString() === 'WEBP'), 'Invalid file type or size.');
  return {name:randomUUID()+'.'+ext, data:data.toString('base64')};
}

export async function drafts(store, action, body) {
  if (action === 'list') {
    const all = await store.get('drafts') || {};
    return {items:Object.entries(all).map(([key,row]) => ({key,title:row.data?.title || 'Untitled',time:row.time,version:row.version}))
      .sort((a,b) => b.time-a.time)};
  }
  const key = body.key;
  check(typeof key === 'string' && keyPattern.test(key),'Invalid draft ID.');
  const path = 'drafts/'+key;
  if (action === 'upload') {
    const file = upload(body);
    await store.change('uploads/'+key+'/'+file.name.replace('.', '_'), () => ({...file,time:Date.now()}));
    return {url:'/assets/uploads/'+file.name};
  }
  if (action === 'get') {
    const row = await store.get(path);
    check(row,'Draft unavailable.',404);
    return {...row, data:JSON.parse(row.data.serialized), files:Object.values(await store.get('uploads/'+key) || {})};
  }
  if (action === 'delete') {
    if (body.version != null) {
      const changed = await store.change(path, old => old?.version === body.version ? null : old);
      check(!changed,'This draft was edited elsewhere. Reload before discarding it.',409);
    } else {
      await store.move(path,null);
    }
    await store.move('uploads/'+key,null);
    return {ok:true};
  }
  check(action === 'save' && body.data && typeof body.data.title === 'string','Invalid draft.');
  // Store plain JSON as text so neither Markdown nor arbitrary block IDs become RTDB keys.
  const serialized = JSON.stringify(body.data);
  check(Buffer.byteLength(serialized) < 1500000, 'Draft too large.');
  const row = await store.change(path, old => {
    if ((old?.version || 0) !== (body.version || 0)) return;
    return {time:Date.now(),version:(old?.version || 0)+1,data:{title:body.data.title.slice(0,220),serialized}};
  });
  check(row,'This draft was edited elsewhere. Reload before continuing.',409);
  return {time:row.time,version:row.version};
}

export async function posts(repo, store, action, body) {
  if (action === 'status') {
    check(revision.test(body.sha),'Invalid revision.');
    return {status:await repo.status(body.sha)};
  }
  const ref = await repo.head();
  if (action === 'list') return list(repo,ref);
  const {id} = body;
  const p = paths(id);
  if (action === 'get') {
    const at = body.at || ref;
    check(revision.test(at), 'Invalid version.');
    const current = await load(repo,id,at);
    check(current, 'Article unavailable.',404);
    const {meta,format,html,markdown} = current;
    const lang = meta.lang || (/lang="zh/i.test(html?.slice(0,240)) ? 'zh-CN':'en');
    return {...meta,id,lang,ref,format,section:p.section,slug:p.slug,
      ...(html ? {blocks:readLegacy(html)} : {markdown})};
  }
  const current = await load(repo,id,ref);
  const legacy = current?.format === 'html';
  if (action === 'history') return {items:await repo.history(legacy ? p.legacy : p.source)};
  check(['publish','withdraw','restore','delete'].includes(action),'Unknown action.',404);
  const edit = !body.create;
  if (edit) {
    check(body.ref === ref, 'The repository has changed. Reload and compare your draft.',409);
    check(current,'Article unavailable.',404);
  } else {
    check(action === 'publish' && !current && !(await repo.read(p.legacy,ref)), 'This URL already exists.',409);
    // A deleted article's private moderation queue and discussion must never attach to a new post.
    const past = await Promise.all([repo.history(p.legacy),repo.history(p.source)]);
    check(past.every(rows => !rows.length),'This URL was previously used. Choose another one.',409);
  }
  const changes = {};
  const meta = {...current?.meta};
  if (action === 'delete') {
    check(!/^blog-ecg762-hw1[012]$/.test(id),'This report is tied to the Word original. Withdraw it instead.');
    check(body.confirm === id, 'Confirm deletion with the article ID.');
    if (legacy) {
      changes[p.legacy] = null;
      changes[p.catalog] = json(current.entries.filter(row => row.path !== p.path));
    } else {
      changes[p.source] = changes[p.meta] = null;
    }
  } else {
    if (action === 'publish') {
      Object.assign(meta,validateMeta(body));
      if (legacy) {
        const patch = {blocks:body.blocks || []};
        for (const key of ['title','summary','date']) if (meta[key] !== current.meta[key]) patch[key] = meta[key];
        try {
          const html = applyLegacy(current.html,patch);
          if (html !== current.html) changes[p.legacy] = Buffer.from(html);
        } catch (err) { throw new Problem(400,err.message); }
      } else {
        check(typeof body.markdown === 'string' && body.markdown.trim() &&
          Buffer.byteLength(body.markdown) < 950000, 'Enter article text (up to 950 KB).');
        changes[p.source] = Buffer.from(body.markdown);
      }
      if (body.key) {
        check(typeof body.key === 'string' && keyPattern.test(body.key), 'Invalid draft.');
        const files = await store.get('uploads/'+body.key) || {};
        const text = legacy ? JSON.stringify(body.blocks || []) : body.markdown;
        let size = 0;
        for (const file of Object.values(files)) {
          const path = 'assets/uploads/'+file.name;
          if (!text.includes('/'+path)) continue;
          changes[path] = Buffer.from(file.data,'base64');
          size += changes[path].length;
        }
        check(size <= 15*1024*1024,'Publish at most 15 MB of new attachments at once.');
      }
    } else {
      meta.hidden = action === 'withdraw';
      meta.updatedAt = new Date().toISOString();
    }
    if (legacy) changes[p.catalog] = json(current.entries.map(row => row.path === p.path ? meta : row));
    else changes[p.meta] = json(meta);
  }
  const sha = await repo.commit(ref,changes,action+' '+id);
  return {sha, path:p.path, hidden:action === 'delete' || !!meta.hidden,
    ...(action !== 'delete' && {updatedAt:meta.updatedAt})};
}
