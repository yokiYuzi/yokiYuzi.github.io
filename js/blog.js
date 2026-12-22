/* Render the subject notebook and chronological archive from the same catalog, as One Line rows. */
(function () {
  'use strict';
  const notebook = document.getElementById('category-list');
  const archive = document.getElementById('arc-container');
  const catalog = notebook || archive;
  if (!catalog) return;

  const NS = 'http://www.w3.org/2000/svg';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function newestFirst(a, b) {
    return (b.date || '').localeCompare(a.date || '');
  }

  // Match the Blog menu: "ECE · Detection & Estimation Theory" reads as its subject.
  function subjectName(post) {
    const raw = post.category || 'Notes';
    return raw.indexOf(' · ') > -1 ? raw.split(' · ').slice(1).join(' · ') : raw;
  }

  function groupPosts(posts, keyFor) {
    const groups = new Map();
    posts.forEach(function (post) {
      const key = keyFor(post);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(post);
    });
    return groups;
  }

  function chevron() {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', '#i-chevron-right');
    svg.appendChild(use);
    return svg;
  }

  function row(post) {
    const item = document.createElement('li');
    const live = post.path && post.path !== '#';
    const link = element(live ? 'a' : 'div', 'row row--dated' + (live ? '' : ' row--soon'));
    if (live) link.href = window.siteData?.postURL?.(post) || post.path;
    const time = element('time', '', (post.date || (live ? '' : 'Coming soon')).replace(/-/g, '.'));
    if (post.date) time.dateTime = post.date;
    link.append(time, element('span', 'row-title', post.title || 'Untitled'));
    if (live) link.append(chevron());
    item.append(link);
    return item;
  }

  function section(id, title, posts) {
    const block = element('section', 'page-section catalog-group');
    block.id = id;
    const head = element('div', 'section-head');
    const heading = element('h2', '', title);
    heading.id = id + '-title';
    block.setAttribute('aria-labelledby', heading.id);
    head.append(heading);
    const rows = element('ul', 'rows');
    posts.forEach(function (post) { rows.append(row(post)); });
    block.append(head, rows);
    return block;
  }

  const status = notebook && notebook.querySelector('[role="status"]');
  if (status) {
    status.hidden = false;
    status.textContent = 'Loading the notebook…';
  }
  function render(posts) {
    const content = document.createDocumentFragment();
    const entries = notebook ? posts : posts.filter(function (post) {
      return post.path && post.path !== '#';
    }).sort(newestFirst);
    if (!entries.length) content.append(element('p', 'catalog-status', 'No notes have been published yet.'));

    if (notebook) {
      // Keep the order in the catalog while ordering each subject's notes by date.
      let index = 0;
      groupPosts(entries, subjectName).forEach(function (notes, name) {
        content.append(section('cat-' + index, name, notes.sort(newestFirst)));
        index += 1;
      });
    } else {
      groupPosts(entries, function (post) { return (post.date || '').slice(0, 4) || 'Undated'; })
        .forEach(function (notes, year) { content.append(section('year-' + year, year, notes)); });
    }
    catalog.replaceChildren(content);
    const counter = document.getElementById(notebook ? 'blog-count' : 'archive-count');
    // Count only published notes, so Blog and Archive agree.
    const published = entries.filter(function (post) { return post.path && post.path !== '#'; });
    if (counter) counter.querySelector('.num').textContent = String(published.length);
  }
  function failed() {
    if (status) status.textContent = 'The notebook could not be loaded.';
  }
  if (window.siteData?.onPosts) window.siteData.onPosts('blog',render,failed);
  else {
    // A cached page may load this script before the new shared navigation.
    fetch('/blog/posts.json',{cache:'no-store'}).then(response => {
      if (!response.ok) throw Error('Catalog unavailable');
      return response.json();
    }).then(render).catch(failed);
  }
})();
