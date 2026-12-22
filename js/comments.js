/* One Line — single-article discussions and the site-wide Guestbook. */
import { api, configured, commentsConfigured, onAuth, signIn } from './auth.js';

const zh = document.documentElement.lang.startsWith('zh');
const t = (en, cn) => zh ? cn : en;
const anonymous = t('Anonymous', '匿名');
const cancel = t('Cancel', '取消');

function el(tag, css, text) {
  const node = document.createElement(tag);
  if (css) node.className = css;
  if (text != null) node.textContent = text;
  return node;
}

function button(label, click, css = 'comment-link') {
  const control = el('button', css, label);
  control.type = 'button';
  control.addEventListener('click', click);
  return control;
}

function articleForm(section) {
  section.setAttribute('aria-labelledby', 'comments-title');
  const title = el('h2', '', t('Comments', '留言'));
  title.id = 'comments-title';
  if (!commentsConfigured) {
    const note = el('p', 'page-meta', t('Comments are temporarily unavailable. ', '留言暂不可用。'));
    const link = el('a', 'link', t('Visit the Guestbook', '前往全站留言板'));
    link.href = '/guestbook/';
    note.append(link);
    section.append(title, note);
    return;
  }

  // The template only contains site copy. All user content uses textContent.
  const template = document.createElement('template');
  template.innerHTML = `
    <form id="feedback-form" aria-labelledby="comments-title">
      <div class="comment-head">
        <div class="comment-title"><span id="msg-count" class="page-meta"></span></div>
        <button type="button" class="comment-link" id="gb-login" hidden>${t('Sign in', '登录')}</button>
      </div>
      <div class="field">
        <label for="gb-msg" class="visually-hidden">${t('Public comment', '公开留言')}</label>
        <textarea id="gb-msg" rows="3" maxlength="1000" required dir="auto"
          aria-describedby="char-counter" placeholder="${t('Leave a public comment…', '写下你的公开留言…')}"></textarea>
        <div class="char-counter" id="char-counter"></div>
      </div>
      <div class="comment-compose">
        <div class="field">
          <label for="gb-name" class="visually-hidden">${t('Name (optional)', '昵称（选填）')}</label>
          <input id="gb-name" type="text" maxlength="40" autocomplete="nickname" dir="auto"
            placeholder="${t('Name (optional)', '昵称（选填）')}">
        </div>
        <div class="anon-row">
          <input type="checkbox" id="gb-anon">
          <label for="gb-anon">${t('Post anonymously', '匿名留言')}</label>
        </div>
        <button class="submit-btn" id="submit-btn" type="submit" disabled>${t('Post comment', '发布留言')}</button>
      </div>
      <div id="submit-status" role="status" aria-live="polite"></div>
    </form>
    <div id="msg-list"></div>
    <button class="load-more-btn" id="load-more-btn" type="button" hidden>${t('Show more comments', '查看更多留言')}</button>`;
  template.content.querySelector('.comment-title').prepend(title);
  section.append(template.content);
  mount(section, section.dataset.articleId);
}

export function mountGuestbook(legacyGuestbook) {
  mount(document.getElementById('main-content'), 'guestbook', commentsConfigured ? null : legacyGuestbook());
}

function errorText(error) {
  if (error.status === 429) {
    const wait = Math.ceil(Number(error.retryAfter));
    return wait > 0 ? t(`Please try again in ${wait}s.`, `请在 ${wait} 秒后重试。`)
      : t('Please wait a moment and try again.', '操作过于频繁，请稍后再试。');
  }
  if (error.status === 401 && configured) return t('Sign in again to continue.', '登录已过期，请重新登录。');
  if (error.status === 403) return t('You cannot perform this action.', '你无权进行此操作。');
  if (error.status === 404) return t('This item is no longer available.', '内容已不可用。');
  if (error.status === 409) return t('This comment has already been posted.', '这条留言已经发布。');
  return t('Could not complete the request. Please try again.', '请求失败，请稍后重试。');
}

function submitShortcut(textarea) {
  textarea.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
    e.preventDefault();
    textarea.form.requestSubmit();
  });
}

function invalidMessage(value, limit) {
  if (!value) return t('Please enter a message.', '请输入留言。');
  if (value.length > limit) return t(`Use at most ${limit} characters.`, `留言请控制在 ${limit} 字以内。`);
  if ((value.match(/https?:\/\//gi) || []).length > 3) {
    return t('Please include at most three links.', '每条留言最多可包含三个链接。');
  }
  return '';
}

// Only the Guestbook offers location sharing, and only for a selected note.
async function optionalLocation() {
  for (const url of ['https://ipapi.co/json/', 'https://ipwhois.app/json/']) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) continue;
      const geo = await r.json();
      const country = geo.country_name || geo.country;
      if (typeof geo.city === 'string' && typeof country === 'string' && /^[a-z]{2}$/i.test(geo.country_code)) {
        return { city: geo.city, country, country_code: geo.country_code.toUpperCase() };
      }
    } catch { /* The message may still be posted without a location. */ }
  }
  return {};
}

function displayName(name) {
  return !name || name === 'Anonymous' ? anonymous : name;
}

function messageHeader(item) {
  const header = el('div', 'msg-header');
  const name = displayName(item.name);
  const avatar = el('span', 'msg-avatar', name === anonymous ? '?' : Array.from(name)[0].toUpperCase());
  avatar.setAttribute('aria-hidden', 'true');
  const identity = el('div');
  const title = el('div', 'comment-name');
  title.append(el('bdi', 'msg-name', name));
  const badge = item.author ? t('Author', '作者') : item.registered ? t('Member', '已登录') : t('Guest', '访客');
  title.append(el('span', item.author ? 'comment-author' : 'page-meta', badge));
  const meta = el('div', 'msg-meta');
  const date = new Date(item.ts);
  if (item.ts && Number.isFinite(date.getTime())) {
    const time = el('time', '', date.toLocaleString(zh ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }));
    time.dateTime = date.toISOString();
    meta.append(time);
  }
  if (item.city && item.country) meta.append(el('span', '', ' · ' + item.city + ', ' + item.country));
  identity.append(title, meta);
  header.append(avatar, identity);
  return header;
}

function mount(root, articleId, legacy = null) {
  const guestbook = articleId === 'guestbook';
  const request = (action, data) => legacy ? legacy(action, data) : api('comments/' + action, { articleId, ...data });
  const get = id => root.querySelector('#' + id);
  const form = get('feedback-form'), login = get('gb-login'), status = get('submit-status');
  const name = get('gb-name'), anon = get('gb-anon'), message = get('gb-msg'), send = get('submit-btn');
  const list = get('msg-list'), more = get('load-more-btn'), count = get('msg-count');
  const reply = el('div', 'comment-reply');
  const readyLabel = send.textContent.trim();
  const showMore = more.textContent.trim();
  const listStatus = el('div', 'comment-status');
  listStatus.setAttribute('role', 'status');
  list.after(listStatus);
  reply.hidden = true;
  message.closest('.field').before(reply);
  if (!legacy) message.maxLength = 1000;
  let user = null, parentId = null, cursor = null, sort = 'new', version = 0;
  let posting = false, retryAt = 0;
  const visible = new Set();

  function feedback(text, css = '') {
    status.className = css;
    status.textContent = text;
  }

  function updateName() {
    name.disabled = posting || anon.checked;
    name.readOnly = !!user;
    if (user) name.value = anon.checked ? '' : user.name;
  }

  function counter() {
    const n = message.value.length;
    get('char-counter').textContent = n + ' / ' + message.maxLength;
    get('char-counter').classList.toggle('warn', n > message.maxLength * .9);
  }

  function setReply(item) {
    parentId = item?.id || null;
    reply.hidden = !item;
    send.textContent = item ? t('Post reply', '发送回复') : readyLabel;
    if (item) {
      reply.replaceChildren(el('span', '', t('Replying to ', '回复 ') + displayName(item.name)),
        button(cancel, () => { setReply(null); message.focus(); }));
      message.focus();
      form.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function renderItem(item) {
    const card = el('div', 'msg-card');
    const body = el('p', 'msg-body', item.message);
    body.dir = 'auto';
    card.append(messageHeader(item));
    if (item.parentId) {
      const quote = el('div', 'comment-quote');
      if (item.parentMessage) {
        quote.append(el('bdi', '', displayName(item.parentName)), ' · ', item.parentMessage);
      } else quote.textContent = t('Original comment unavailable', '原留言已不可用');
      card.append(quote);
    }

    const actions = el('div', 'comment-actions');
    const error = el('p', 'comment-error');
    error.setAttribute('role', 'status');
    card.append(body, actions, error);

    const like = button('', async () => {
      like.disabled = true;
      error.textContent = '';
      try {
        const result = await request('like', { id: item.id, liked: !item.liked });
        item.liked = result.liked;
        item.likes = result.likes;
        updateLike();
      } catch (e) { error.textContent = errorText(e); }
      finally { like.disabled = false; }
    }, 'like-btn');
    function updateLike() {
      like.classList.toggle('liked', !!item.liked);
      like.setAttribute('aria-pressed', String(!!item.liked));
      like.textContent = (item.liked ? t('Liked', '已赞') : t('Like', '赞')) + ' · ' + item.likes;
    }
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(item.id)) like.id = 'like-' + item.id;
    updateLike();
    actions.append(like);
    if (!legacy) actions.append(button(t('Reply', '回复'), () => { if (!posting) setReply(item); }));

    function edit() {
      const editor = el('form', 'field comment-edit');
      const input = el('textarea');
      input.setAttribute('aria-label', t('Edit comment', '编辑留言'));
      input.dir = 'auto';
      input.maxLength = message.maxLength;
      input.required = true;
      input.value = item.message;
      submitShortcut(input);
      const save = el('button', 'comment-link', t('Save', '保存'));
      save.type = 'submit';
      const discard = button(cancel, close);
      editor.append(input, save, discard);
      body.hidden = actions.hidden = true;
      body.after(editor);
      input.focus();
      function close() {
        editor.remove();
        body.hidden = actions.hidden = false;
        error.textContent = '';
        editButton.focus();
      }
      editor.addEventListener('submit', async e => {
        e.preventDefault();
        if (save.disabled) return;
        const text = input.value.trim();
        error.textContent = invalidMessage(text, input.maxLength);
        if (error.textContent) { input.focus(); return; }
        input.disabled = discard.disabled = save.disabled = true;
        try {
          await request('edit', { id: item.id, message: text });
          item.message = body.textContent = text;
          close();
        } catch (e) {
          error.textContent = errorText(e);
          input.disabled = discard.disabled = save.disabled = false;
        }
      });
    }
    const editButton = button(t('Edit', '编辑'), edit);
    if (user && item.mine) actions.append(editButton);

    function moderation(action, label, question) {
      const control = button(label, async () => {
        if (!window.confirm(question)) return;
        control.disabled = true;
        try {
          await request(action, { id: item.id });
          if (parentId === item.id) setReply(null);
          await load();
        } catch (e) { error.textContent = errorText(e); }
        finally { control.disabled = false; }
      });
      actions.append(control);
    }
    if (user?.owner) moderation('hide', t('Hide', '隐藏'), t('Hide this comment from readers?', '隐藏这条留言？'));
    if (user && (item.mine || user.owner)) {
      moderation('delete', t('Delete', '删除'), t('Permanently delete this comment?', '永久删除这条留言？'));
    }
    return card;
  }

  async function load(append = false) {
    const stamp = ++version;
    if (!append) {
      cursor = null;
      visible.clear();
      list.replaceChildren();
      count.textContent = '';
    }
    more.hidden = true;
    listStatus.textContent = t('Loading…', '加载中…');
    try {
      const result = await request('list', { cursor, ...(guestbook ? { sort } : {}) });
      if (stamp !== version) return;
      const cards = result.items.filter(item => !visible.has(item.id)).map(item => {
        visible.add(item.id);
        return renderItem(item);
      });
      list.append(...cards);
      cursor = result.next;
      count.textContent = String(result.total);
      listStatus.textContent = result.total === 0 ? t('No messages yet.', '还没有留言。') : '';
      more.textContent = showMore;
      more.hidden = !cursor;
    } catch (e) {
      if (stamp !== version) return;
      listStatus.textContent = errorText(e);
      more.textContent = t('Try again', '重试');
      more.hidden = false;
    }
  }

  function setSort(value) {
    sort = value;
    for (const key of ['new', 'top']) {
      get('sort-' + key).classList.toggle('active', sort === key);
      get('sort-' + key).setAttribute('aria-pressed', String(sort === key));
    }
  }

  if (configured) login.addEventListener('click', async () => {
    login.disabled = true;
    try { await signIn(); }
    catch { feedback(t('Unable to sign in. You can still post as a guest.', '登录失败，你仍可作为访客留言。'), 'err'); }
    finally { login.disabled = false; }
  });
  anon.addEventListener('change', updateName);
  message.addEventListener('input', counter);
  submitShortcut(message);
  counter();
  more.addEventListener('click', () => load(!!cursor));
  if (guestbook) {
    for (const key of ['new', 'top']) get('sort-' + key).addEventListener('click', () => { setSort(key); load(); });
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (send.disabled) return;
    const text = message.value.trim();
    const problem = invalidMessage(text, message.maxLength);
    if (problem) {
      feedback(problem, 'err');
      message.focus();
      return;
    }
    if (retryAt > Date.now()) {
      feedback(errorText({ status: 429, retryAfter: (retryAt - Date.now()) / 1000 }), 'err');
      return;
    }
    const payload = { name: anon.checked ? '' : name.value.trim(), anonymous: anon.checked, message: text, parentId };
    const account = user;
    const location = get('gb-share-location');
    const controls = [...form.elements];
    posting = true;
    controls.forEach(control => { control.disabled = true; });
    feedback(t('Posting…', '发送中…'), 'wait');
    try {
      if (location?.checked) Object.assign(payload, await optionalLocation());
      if (user !== account) {
        feedback(t('Your account changed. Check your name and post again.', '账号已切换，请确认署名后重新发布。'), 'err');
        return;
      }
      const { item } = await request('add', payload);
      message.value = '';
      if (location) location.checked = false;
      counter();
      setReply(null);
      feedback(t('Your message has been posted.', '已发布留言。'), 'ok');
      if (item && user === account && sort === 'new' && count.textContent) {
        visible.add(item.id);
        list.prepend(renderItem(item));
        count.textContent = String(Number(count.textContent) + 1);
        if (visible.size === 1) listStatus.textContent = '';
      } else {
        if (guestbook) setSort('new');
        await load();
      }
    } catch (err) {
      if (err.status === 429 && err.retryAfter > 0) retryAt = Date.now() + err.retryAfter * 1000;
      feedback(errorText(err), 'err');
    } finally {
      posting = false;
      controls.forEach(control => { control.disabled = false; });
      updateName();
    }
  });

  function sessionChanged(account) {
    user = account;
    login.hidden = !configured || !!user;
    anon.closest('.anon-row').hidden = !guestbook && !user;
    if (!user) {
      name.value = '';
      anon.checked = false;
    }
    send.disabled = posting;
    updateName();
    load();
  }
  if (legacy) sessionChanged(null);
  else onAuth(sessionChanged);
}

const section = document.querySelector('#comments[data-article-id]');
if (section) articleForm(section);
