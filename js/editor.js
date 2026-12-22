import {api,byId as $,start,status,link,deployment,preview} from './studio.js';

const query = new URLSearchParams(location.search);
const fields = ['title','section','slug','category','summary','date','lang'];
const initial = new Date();
initial.setMinutes(initial.getMinutes() - initial.getTimezoneOffset());
const key = query.get('draft') || crypto.randomUUID();
const attachments = new Map();
let state = {section:'blog',date:initial.toISOString().slice(0,10),lang:'en',format:'markdown'};
let version = 0, timer, pending = Promise.resolve(), localKey;
let editor, legacy, loaded = false, dirty = false, edits = 0, uploading = false, publishing = false;
const dark = () => getComputedStyle(document.documentElement).colorScheme === 'dark';

function notice(text,failed=false) {
  $('notice').hidden = !text;
  $('notice').classList.toggle('failed',failed);
  $('notice').textContent = text;
}
// Blobs only live in this tab. Save and publish deterministic site paths.
function withAttachments(markdown, local) {
  for (const [url,blob] of attachments) {
    markdown = local ? markdown.replaceAll(url,blob) : markdown.replaceAll(blob,url);
  }
  return markdown;
}
function data() {
  const draft = {...state,commentsEnabled:$('allow').checked};
  for (const name of fields) draft[name] = $(name).value;
  if (legacy) draft.blocks = legacy.getBlocks();
  else draft.markdown = withAttachments(editor.getValue(),false);
  return draft;
}
function info() {
  const title = $('section').value === 'column' ? 'Column' : 'Blog';
  $('settings').textContent = [title,$('category').value,$('date').value].filter(Boolean).join('  ·  ')+'  ▾';
  $('target').textContent = '/'+$('section').value+'/posts/'+($('slug').value || '…')+'/';
  if (!loaded) return;
  const text = legacy ? $('source').value.replace(/<[^>]+>/g,'') : editor.getValue();
  const count = text.replace(/!?\[[^\]]*\]\([^)]+\)/g,' ').replace(/\p{Script=Han}/gu,' $& ').match(/[\p{L}\p{N}]+/gu)?.length || 0;
  $('words').textContent = count + (count === 1 ? ' word':' words');
}
function changed() {
  if (!loaded || publishing) return;
  dirty = true;
  edits++;
  $('saved').textContent = 'Unsaved';
  info();
  clearTimeout(timer);
  timer = setTimeout(() => save().catch(() => {}),1200);
}
function save() {
  clearTimeout(timer);
  const snapshot = data();
  const current = edits;
  try { sessionStorage.setItem(localKey,JSON.stringify({data:snapshot,version})); } catch {}
  pending = pending.catch(() => {}).then(async () => {
    $('saved').textContent = 'Saving…';
    const saved = await api('drafts/save',{key,version,data:snapshot});
    version = saved.version;
    history.replaceState(null,'','/write/?draft='+key);
    if (current === edits) {
      dirty = false;
      sessionStorage.removeItem(localKey);
      $('saved').textContent = 'Saved';
    }
  }).catch(error => {
    $('saved').textContent = 'Save failed';
    notice(error.message,true);
    throw error;
  });
  return pending;
}

function toolbar() {
  const math = {
    name:'math',tip:'Math formula',
    icon:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 4V2H3l5 6-5 6h10v-2" stroke="currentColor" fill="none" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    click:() => editor.insertValue('$'+(editor.getSelection() || 'x^2')+'$',true)
  };
  const extra = ['strike','list','ordered-list','quote','line','code','inline-code','table','undo','redo','edit-mode','both'];
  if (matchMedia('(max-width:760px)').matches) {
    return ['headings','bold','italic','link',math,{name:'more',toolbar:extra}];
  }
  return ['headings','bold','italic','strike','link','|','list','ordered-list','quote','line',
    'code','inline-code','table',math,'|','undo','redo','edit-mode','both'];
}

function loadVditor() {
  return new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/vditor/dist/index.min.js';
    script.onerror = () => reject(Error('Could not load the writing tools.'));
    script.onload = () => {
      const timeout = setTimeout(() => reject(Error('Editor failed to start. Reload this page.')),15000);
      editor = new window.Vditor('markdown',{
        cdn:'/vendor/vditor',lang:'en_US',mode:'ir',theme:dark() ? 'dark':'classic',
        value:withAttachments(state.markdown || '',true), placeholder:'Start writing…',cache:{enable:false},
        preview:{mode:'editor',markdown:{sanitize:true},math:{engine:'KaTeX'},theme:{current:dark()?'dark':'light'}},
        toolbar:toolbar(),
        upload:{multiple:true,handler:upload},
        input:changed,
        after() { clearTimeout(timeout); resolve(); }
      });
    };
    document.head.append(script);
  });
}
function remember(url,base64) {
  const bytes = Uint8Array.from(atob(base64),x => x.charCodeAt(0));
  const extension = url.split('.').pop();
  const type = extension === 'pdf' ? 'application/pdf' : extension === 'docx' ? 'application/octet-stream'
    : 'image/'+(extension === 'jpg' ? 'jpeg' : extension);
  attachments.set(url,URL.createObjectURL(new Blob([bytes],{type})));
}
async function upload(files) {
  if (uploading || publishing) return null;
  uploading = true;
  $('publish').disabled = true;
  try {
    for (const file of files) {
      if (file.size > 7*1024*1024) throw Error('Choose a file smaller than 7 MB.');
      $('file-state').textContent = 'Uploading '+file.name+'…';
      const base64 = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(Error('Could not read the file.'));
        reader.readAsDataURL(file);
      });
      const {url} = await api('drafts/upload',{key,name:file.name,data:base64});
      remember(url,base64);
      const image = !/\.(pdf|docx)$/i.test(url);
      const label = file.name.replace(/[^\p{L}\p{N} ._-]/gu,'');
      if (legacy) legacy.insert(url,label,image);
      else {
        editor.focus();
        editor.insertValue((image?'!':'')+'['+label+']('+attachments.get(url)+')\n',true);
      }
      changed();
      $('file-state').textContent = 'Attached '+file.name+' · Visible in Preview';
    }
    await save();
  } catch (error) { $('file-state').textContent = error.message; }
  finally { $('file').value = ''; uploading = false; $('publish').disabled = false; }
  return null;
}
async function togglePreview() {
  const open = $('proof').hidden;
  if (open) {
    if (legacy) {
      $('legacy-preview').hidden = false;
      $('rendered').hidden = true;
      legacy.preview();
      $('proof-label').textContent = $('blocks').selectedOptions[0].textContent;
    } else {
      const {render} = await import('/vendor/markdown.js');
      const content = document.createElement('template');
      content.innerHTML = render(withAttachments(editor.getValue(),false));
      for (const el of content.content.querySelectorAll('img, a')) {
        const attr = el.tagName === 'IMG' ? 'src':'href';
        const local = attachments.get(el.getAttribute(attr));
        if (local) el.setAttribute(attr,local);
        if (attr === 'href') { el.target = '_blank'; el.rel = 'noopener'; }
      }
      $('rendered').replaceChildren(content.content);
    }
  }
  $('proof').hidden = !open;
  $('writing').hidden = open;
  $('preview').textContent = open ? 'Edit' : 'Preview';
  $('preview').setAttribute('aria-pressed',String(open));
}

function options(publish) {
  if (!$('slug').value && !$('slug').disabled && $('title').value.trim()) {
    const automatic = $('title').value.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,80).replace(/^-|-$/g,'');
    $('slug').value = automatic || 'note-'+$('date').value+'-'+key.slice(0,6);
    changed();
  }
  $('form-error').textContent = '';
  $('confirm').textContent = !publish ? 'Done' : state.id ? 'Update article' : 'Publish';
  $('confirm').formNoValidate = !publish;
  $('details').onsubmit = async event => {
    event.preventDefault();
    if (!publish) { $('options').close(); return; }
    if (publishing || uploading) return;
    if (!$('title').value.trim() || (!legacy && !editor.getValue().trim())) {
      $('form-error').textContent = 'Enter a title and article text before publishing.';
      return;
    }
    publishing = true;
    $('confirm').disabled = $('close').disabled = true;
    $('confirm').textContent = 'Submitting…';
    let submitted;
    try {
      await save();
      const values = data();
      const id = state.id || values.section+'-'+values.slug;
      if (legacy) {
        values.blocks = values.blocks.filter(b => b.html !== state.original[b.id]).map(({id,html}) => ({id,html}));
        delete values.original;
      }
      submitted = await api('posts/publish',{...values,id,key,create:!state.id});
      $('options').close();
      $('workspace').inert = true;
      dirty = false;
      history.replaceState(null,'','/write/?id='+id);
      await deployment(submitted.sha,async result => {
        if (result === 'published') {
          status(submitted.hidden ? 'Saved as withdrawn.' : preview ? 'Local preview updated.' : 'Published.');
          const url = window.siteData?.postURL?.(submitted) || submitted.path+'?v='+submitted.sha;
          $('status').append(' ',link(submitted.hidden?'Manage posts':'View article',submitted.hidden?'/admin/':url),
            ' · ',link('Edit again','/write/?id='+id));
          await api('drafts/delete',{key,version}).catch(() => {});
        } else {
          status(result === 'failed' ? 'Deployment failed. Your draft is saved.' :
            'Submitted. The live version could not be confirmed. Your draft is saved.',true);
          $('status').append(' ',link('Check deployment','https://github.com/yokiYuzi/yokiYuzi.github.io/actions'),
            ' · ',link('Reopen source','/write/?id='+id));
        }
      },submitted);
    } catch (error) {
      if (submitted) status('Submitted. Could not verify deployment. Check GitHub Actions.',true);
      else {
        $('form-error').textContent = error.message;
        if (error.status === 409) {
          const posts = link('Review posts in a new tab','/admin/#posts');
          posts.target = '_blank';
          posts.rel = 'noopener';
          $('form-error').append(' ',posts);
        }
        publishing = false;
        $('confirm').disabled = $('close').disabled = false;
        $('confirm').textContent = 'Try again';
      }
    }
  };
  info();
  $('options').showModal();
}
function focusMode(on) {
  document.body.classList.toggle('focus-mode',on);
  $('focus').setAttribute('aria-pressed',String(on));
  $('focus').textContent = on ? 'Exit focus':'Focus';
}
function bind() {
  const title = $('title');
  function resizeTitle() {
    title.style.height = 'auto';
    title.style.height = title.scrollHeight+'px';
  }
  title.oninput = () => {
    if (/[\r\n]/.test(title.value)) title.value = title.value.replace(/[\r\n]+/g,' ');
    resizeTitle();
  };
  title.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (legacy) $('blocks').focus();
      else editor.focus();
    }
  };
  resizeTitle();
  document.fonts.ready.then(resizeTitle);
  window.addEventListener('resize',resizeTitle);
  for (const name of [...fields,'allow']) $(name).addEventListener('input',changed);
  $('save').onclick = () => save().catch(() => {});
  $('attach').onclick = () => $('file').click();
  $('file').onchange = () => upload(Array.from($('file').files));
  $('focus').onclick = () => focusMode(!document.body.classList.contains('focus-mode'));
  $('preview').onclick = () => togglePreview().catch(error => notice(error.message,true));
  $('settings').onclick = () => options(false);
  $('close').onclick = () => $('options').close();
  $('publish').onclick = () => options(true);
  $('options').oncancel = e => { if (publishing) e.preventDefault(); };
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape') focusMode(false);
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!publishing) save().catch(() => {});
    }
  });
  window.addEventListener('beforeunload',e => {
    if (dirty || uploading) {e.preventDefault(); e.returnValue = true;}
  });
  function theme() {
    if (!editor) return;
    editor.setTheme(dark()?'dark':'classic',dark()?'dark':'light',undefined,'/vendor/vditor/dist/css/content-theme');
  }
  new MutationObserver(theme).observe(document.documentElement,{attributeFilter:['data-theme']});
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change',theme);
}
start(async user => {
  status('Opening editor…');
  localKey = 'draft:'+user.uid+':'+key;
  const id = query.get('id');
  if (query.has('draft')) {
    const draft = await api('drafts/get',{key});
    state = draft.data;
    version = draft.version;
    for (const f of draft.files) remember('/assets/uploads/'+f.name,f.data);
    const backup = JSON.parse(sessionStorage.getItem(localKey) || 'null');
    if (backup?.version === version && confirm('Recover unsaved changes from this tab?')) {
      state = backup.data;
      dirty = true;
    }
  } else if (id) {
    state = await api('posts/get',{id,at:query.get('at')});
    if (state.blocks) {
      const base = query.has('at') ? await api('posts/get',{id}) : state;
      state.original = Object.fromEntries(base.blocks.map(b => [b.id,b.html]));
    }
    if (query.has('at')) notice('Reviewing an earlier version. Publishing will create a new revision.');
  }
  for (const name of fields) $(name).value = state[name] ?? '';
  $('allow').checked = state.commentsEnabled !== false;
  $('section').disabled = $('slug').disabled = !!state.id;
  $('lang').disabled = state.format === 'html';
  $('publish').textContent = state.id ? 'Update':'Publish';
  $('workspace').hidden = false;
  $('workspace').inert = true;
  if (state.format === 'html') {
    $('markdown').hidden = true;
    $('legacy').hidden = false;
    const {legacyEditor} = await import('./legacy-editor.js');
    legacy = legacyEditor(state.blocks,changed,attachments);
    $('blocks').addEventListener('change',info);
  } else await loadVditor();
  bind();
  $('workspace').inert = false;
  loaded = true;
  info();
  status('');
  $('saved').textContent = state.id ? 'Editing article' : version ? 'Draft' : 'New draft';
  if (dirty) changed();
  if (state.hidden) notice('This post is withdrawn. Publishing edits keeps it off the site until you republish it in Posts.');
  fetch('/blog/posts.json',{cache:'no-store'}).then(response => response.json()).then(rows => {
    for (const text of new Set(rows.map(row => row.category).filter(Boolean))) $('subjects').append(new Option(text,text));
  }).catch(() => {});
});
