import {api,byId,node,action,link,status,start,deployment,preview} from './studio.js';
import {matchesCatalog} from './publication.js';

const results = byId('results');
const search = byId('search');
const tabs = [...byId('tabs').children];
let tab, items, ref, run = 0, offset = 0, more, owner;
const publication = new Map();

// Posts comes from Git immediately. The public catalogs change only after Pages deploys.
async function trackCatalog(section, expected, attempts=45) {
  if (expected !== run) return;
  const posts = items.filter(item => item.updatedAt && item.path.startsWith('/'+section+'/'));
  if (!posts.length) return;
  let catalog;
  try { catalog = await window.siteData.posts(section); }
  catch { /* Keep editing available when the public catalog is unreachable. */ }
  if (expected !== run) return;
  let pending = false;
  for (const post of posts) {
    const ready = matchesCatalog(post,catalog);
    pending ||= !ready;
    const label = ready ? '' : !catalog ? ' · Unable to check site' :
      attempts > 1 ? ' · Awaiting deployment' : ' · Check GitHub Actions';
    publication.set(post.id,label);
    const marker = byId('publication-'+post.id);
    if (marker) marker.textContent = label;
    const open = byId('open-'+post.id);
    if (open) open.hidden = !ready;
  }
  if (pending && attempts > 1) setTimeout(() => trackCatalog(section,expected,attempts-1),10000);
}

function row(title,description,buttons) {
  const item = node('div','','studio-row');
  const text = node('div','');
  text.append(node('div',title,'studio-name'),node('span',description,'page-meta'));
  const buttonsBox = node('div','','studio-controls');
  buttonsBox.append(...buttons);
  item.append(text,buttonsBox);
  return item;
}
function date(ts) {return new Date(ts).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
function thread(id) {
  return id === 'guestbook' ? '/guestbook/' : '/'+id.replace('-','/posts/')+'/#comments';
}
function render(item) {
  if (tab === 'drafts') {
    return row(item.title,date(item.time),[link('Continue','/write/?draft='+item.key), action('Discard',async () => {
      if (!confirm('Permanently discard this draft and its unpublished files?')) return;
      await api('drafts/delete',{key:item.key,version:item.version});
      await load();
    })]);
  }
  if (tab === 'mine' || tab === 'moderation') {
    const buttons = [link('View discussion',thread(item.articleId))];
    if (tab === 'moderation') buttons.push(action('Restore',async () => {
      await api('comments/restore',{articleId:item.articleId,id:item.id});
      await load();
    }));
    return row(item.message,[item.name,date(item.ts),item.articleId].filter(Boolean).join(' · '),buttons);
  }
  const edit = '/write/?id='+item.id;
  const section = item.id.startsWith('column-') ? 'Column' : 'Blog';
  const main = row(item.title,[item.date,item.category || section].join(' · '),[
    link('Edit',edit),action('More',() => {extra.hidden = !extra.hidden;})
  ]);
  const extra = node('div','','studio-more');
  extra.hidden = true;
  if (!item.hidden) {
    const open = link('Open',window.siteData?.postURL?.(item) || item.path);
    if (item.updatedAt) {
      const label = publication.get(item.id) ?? ' · Checking site…';
      const marker = node('span',label);
      marker.id = 'publication-'+item.id;
      main.querySelector('.page-meta').append(marker);
      open.id = 'open-'+item.id;
      open.hidden = !!label;
    }
    extra.append(open);
  }
  extra.append(action('History',async () => {
    const {items:versions} = await api('posts/history',{id:item.id});
    const panel = node('div','','versions');
    for (const v of versions) panel.append(link(date(v.date)+' · '+v.title,edit+'&at='+v.sha));
    if (!versions.length) panel.textContent = 'No earlier version available.';
    main.querySelector('.versions')?.remove();
    extra.append(panel);
  }));
  async function update(operation) {
    const data = {id:item.id,ref};
    if (operation === 'delete') {
      data.confirm = prompt('Delete the source and remove the page on the next deployment? Type '+item.id+' to confirm.');
      if (data.confirm !== item.id) return;
    } else if (!confirm(operation === 'restore' ? 'Republish this article?' : 'Remove this page from the published site? Its source and comments will be kept.')) return;
    const result = await api('posts/'+operation,data);
    await load();
    await deployment(result.sha,state => status(state === 'published' ? (preview ? 'Local preview updated.' : 'Site updated.') :
      state === 'failed' ? 'Deployment failed. Check GitHub Actions.' : 'Could not confirm the live version.',state !== 'published'),result);
  }
  extra.append(action(item.hidden ? 'Republish':'Withdraw',() => update(item.hidden ? 'restore':'withdraw')));
  if (item.hidden && !/^blog-ecg762-hw1[012]$/.test(item.id)) extra.append(action('Delete',() => update('delete')));
  main.append(extra);
  return main;
}
function display() {
  const query = search.value.trim().toLowerCase();
  const rows = items.filter(item => [item.title,item.date,item.category,item.message,item.articleId]
    .join(' ').toLowerCase().includes(query));
  results.replaceChildren(...rows.map(render));
  if (!rows.length) results.append(node('p','No entries found.','studio-hint'));
  if (tab === 'mine' && more) results.append(action('More comments',async () => {
    const data = await api('comments/mine',{offset:offset+20});
    if (tab !== 'mine') return;
    offset += 20;
    items.push(...data.items);
    more = data.more;
    display();
  }));
}
async function load() {
  const expected = ++run;
  tab = owner ? location.hash.slice(1) : 'mine';
  if (!tabs.some(a => a.hash === '#'+tab)) tab = 'posts';
  for (const a of tabs) {
    if (a.hash === '#'+tab) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  byId('page-title').textContent = tabs.find(a => a.hasAttribute('aria-current')).textContent;
  byId('panel').hidden = true;
  status('Loading…');
  const request = {drafts:'drafts/list',mine:'comments/mine',moderation:'comments/hidden'}[tab] || 'posts/list';
  const data = await api(request);
  if (expected !== run) return;
  items = data.items;
  offset = 0;
  more = data.more;
  ref = data.ref;
  if (request === 'posts/list') items = items.filter(item => !!item.hidden === (tab === 'withdrawn'));
  search.value = '';
  search.hidden = items.length < 4;
  search.placeholder = request === 'posts/list' ? 'Search by title, category or date' : 'Search entries';
  byId('panel').hidden = false;
  status('');
  publication.clear();
  display();
  if (tab === 'posts') {
    for (const section of ['blog','column']) trackCatalog(section,expected);
  }
}
start(async user => {
  owner = user.owner;
  byId('tabs').hidden = byId('new-post').hidden = !owner;
  window.addEventListener('hashchange',() => load().catch(e => status(e.message,true)));
  window.addEventListener('pageshow',event => {
    if (event.persisted) load().catch(e => status(e.message,true));
  });
  search.oninput = display;
  await load();
},false);
