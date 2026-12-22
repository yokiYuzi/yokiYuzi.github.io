import config from '/vendor/config.js';

// Only the loopback preview serves a role selector. The production API ignores this header.
export const preview = config.preview === true && location.hostname === '127.0.0.1' && config.api === '/api';
export const configured = !!(preview || (config.firebase && config.api));
let credentials = null, account, client, sequence = 0;
const listeners = new Set();
const roleKey = 'preview-role';

export function onAuth(callback) {
  listeners.add(callback);
  if (account !== undefined) callback(account);
  return () => listeners.delete(callback);
}

export async function api(path, data = {}) {
  if (!configured) throw Error('Account services are not connected.');
  const headers = {'Content-Type':'application/json'};
  if (credentials) headers.Authorization = 'Bearer ' + await credentials.getIdToken();
  if (preview && sessionStorage.getItem(roleKey)) headers['X-Preview-Role'] = sessionStorage.getItem(roleKey);
  const response = await fetch(config.api + '/' + path, {
    method:'POST', headers, body:JSON.stringify(data), signal:AbortSignal.timeout(65000),
    credentials:'omit', redirect:'error'
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(result.error || 'Service unavailable.'),{
    status:response.status, retryAfter:result.retryAfter
  });
  return result;
}

async function session(user) {
  const run = ++sequence;
  credentials = user;
  let next = null;
  try {
    if (user || (preview && sessionStorage.getItem(roleKey))) next = (await api('session')).user;
  } catch { if (run === sequence) { credentials = null; notice('Could not verify your account. Sign in again.'); } }
  if (run !== sequence) return;
  account = next;
  for (const fn of listeners) fn(next);
}

function dialog(title, message, options = []) {
  const modal = document.createElement('dialog');
  modal.className = 'account-dialog';
  const head = document.createElement('h2');
  head.textContent = title;
  modal.setAttribute('aria-label', title);
  const copy = document.createElement('p');
  copy.textContent = message;
  modal.append(head,copy);
  const choices = document.createElement('div');
  modal.append(choices);
  for (const [value,text] of [...options,['',options.length ? 'Cancel' : 'Close']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = () => modal.close(value);
    choices.append(button);
  }
  document.body.append(modal);
  modal.showModal();
  return new Promise(resolve => modal.onclose = () => { modal.remove(); resolve(modal.returnValue); });
}
function notice(text) { return dialog('Account',text); }

export async function signIn() {
  if (!configured) return notice('Sign-in has not been configured yet. You can still read all published articles.');
  if (preview) {
    const role = await dialog('Local preview', 'Only this test site is affected. Changes disappear when the preview stops.',
      [['owner','Author'],['reader','Reader']]);
    if (role) {
      sessionStorage.setItem(roleKey,role);
      await session(null);
    }
    return;
  }
  try { await client.login(); }
  catch (err) {
    if (!['auth/popup-closed-by-user','auth/cancelled-popup-request'].includes(err.code))
      await notice('GitHub sign-in failed. Allow pop-ups and try again.');
  }
}

async function signOut() {
  if (preview) {
    sessionStorage.removeItem(roleKey);
    return session(null);
  }
  await client.logout();
}

function navigation() {
  const tools = document.querySelector('.nav-tools');
  if (!tools || !configured) return;
  const slot = document.createElement('div');
  slot.className = 'account-slot';
  const control = document.createElement('button');
  control.className = 'icon-button';
  control.type = 'button';
  const menu = document.createElement('div');
  menu.id = 'account-menu';
  menu.hidden = true;
  control.setAttribute('aria-controls',menu.id);
  slot.append(control,menu);
  tools.prepend(slot);
  function toggle(open) {
    menu.hidden = !open;
    control.setAttribute('aria-expanded',String(open));
  }
  function item(text,href,action) {
    const node = document.createElement(href ? 'a' : 'button');
    if (href) node.href = href;
    node.textContent = text;
    node.onclick = () => {toggle(false); if (action) action();};
    menu.append(node);
  }
  control.onclick = () => toggle(menu.hidden);
  document.addEventListener('pointerdown', e => {if (!slot.contains(e.target)) toggle(false);});
  slot.addEventListener('focusout', e => {if (!slot.contains(e.relatedTarget)) toggle(false);});
  slot.addEventListener('keydown', e => {
    if (e.key === 'Escape') {toggle(false); control.focus();}
  });
  onAuth(user => {
    toggle(false);
    control.setAttribute('aria-label',user ? 'Account' : 'Sign in');
    control.title = user?.name || 'Sign in';
    menu.replaceChildren();
    document.querySelector('.edit-article')?.remove();
    if (!user) {
      control.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path stroke-linecap="round" d="M5 20v-1a7 5 0 0 1 14 0v1"/></svg>';
      item(preview ? 'Local sign in' : 'Sign in with GitHub',null,signIn);
      return;
    }
    control.textContent = Array.from(user.name)[0].toUpperCase();
    const name = document.createElement('strong');
    name.textContent = user.name;
    menu.append(name);
    if (user.owner) {
      item('Write a post','/write/');
      item('Manage posts','/admin/');
      item('Drafts','/admin/#drafts');
      item('Moderation','/admin/#moderation');
      const match = location.pathname.match(/^\/(blog|column)\/posts\/([a-z0-9-]+)\/(?:index\.html)?$/);
      const article = document.querySelector('main > article');
      if (match && article) {
        const edit = document.createElement('a');
        edit.className = 'link link--small edit-article';
        edit.href = '/write/?id='+match[1]+'-'+match[2];
        edit.textContent = 'Edit';
        article.before(edit);
      }
    }
    item('My comments','/admin/#mine');
    item('Sign out',null,signOut);
  });
}
navigation();
if (!configured || preview) session(null);
else import('/vendor/firebase-client.js').then(({connect}) => {
  client = connect(config.firebase,session);
}).catch(() => {session(null); notice('Sign-in is temporarily unavailable.');});
