import {api,onAuth,signIn,configured,preview} from './auth.js';
import {monitorPublication} from './publication.js';
export {api,preview};
export const byId = id => document.getElementById(id);
export function node(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}
export function link(title,url) {
  const el = node('a',title,'link link--small');
  el.href = url;
  return el;
}
export function action(label,fn) {
  const button = node('button',label,'studio-action');
  button.onclick = async () => {
    button.disabled = true;
    try { await fn(); } catch (error) { status(error.message,true); }
    finally { button.disabled = false; }
  };
  return button;
}
export function status(text,failed=false) {
  const block = byId('status');
  block.classList.toggle('failed',failed);
  block.textContent = text;
  block.hidden = !text;
}
export function start(init,authorOnly=true) {
  let active;
  onAuth(async user => {
    if (active && active !== user?.uid) return location.reload();
    if (!configured) {
      status('This workspace is currently unavailable.');
      byId('status').append(' ',link('Visit the Guestbook','/guestbook/'));
    } else if (!user) {
      status('Sign in to continue.');
      byId('status').append(' ',action(preview ? 'Local sign in' : 'Sign in with GitHub',signIn));
    } else if (authorOnly && !user.owner) {
      status('Only the site author can edit articles.');
      byId('status').append(' ',link('My comments','/admin/#mine'));
    } else {
      active = user.uid;
      try { await init(user); } catch (error) { status(error.message,true); }
    }
  });
}
export async function deployment(sha, change, post = {}) {
  status(preview ? 'Building local preview…' : 'Submitted. Building the site. This can take a few minutes.');
  if (!preview) {
    const progress = link('Check progress','https://github.com/yokiYuzi/yokiYuzi.github.io/actions');
    progress.target = '_blank';
    progress.rel = 'noopener';
    byId('status').append(' ',progress);
  }
  const result = await monitorPublication({...post,sha},
    async revision => (await api('posts/status',{sha:revision})).status,
    state => status(preview ? 'Checking local preview…' : state === 'cancelled' ?
      'Build cancelled. Checking for your changes in a later deployment…' : 'Deployed. Checking the live site…'),
    () => new Promise(resolve => setTimeout(resolve,10000)));
  await change(result);
}
