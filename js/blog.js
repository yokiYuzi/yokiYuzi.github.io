/* Render the subject notebook and chronological archive from the same catalog. */
(function () {
  'use strict';
  const notebook = document.getElementById('category-list');
  const archive = document.getElementById('arc-container');
  const catalog = notebook || archive;
  if (!catalog) return;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function dateLabel(date, className) {
    const time = element('time', className, date);
    time.dateTime = date;
    return time;
  }

  function noteCount(count) {
    return count + (count === 1 ? ' note' : ' notes');
  }

  function newestFirst(a, b) {
    return (b.date || '').localeCompare(a.date || '');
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

  function subjectRow(post) {
    const row = element('article', 'post-row');
    if (post.date) row.append(dateLabel(post.date, 'post-row-date'));
    const copy = element('div', 'post-row-copy');
    const title = element('h3', 'post-row-title');
    if (post.path && post.path !== '#') {
      const link = element('a', 'post-row-link', post.title || 'Untitled');
      link.href = post.path;
      title.append(link);
    } else {
      copy.append(element('p', 'badge-soon', 'Coming soon'));
      title.textContent = post.title || 'Untitled';
    }
    copy.append(title);
    if (post.summary) copy.append(element('p', 'post-row-summary', post.summary));
    row.append(copy);
    return row;
  }

  function subjectSection(name, posts, index) {
    const section = element('section', 'category-block');
    section.id = 'cat-' + index;
    const heading = element('h2', 'cat-heading');
    const expandable = posts.length > 1;
    const header = element(expandable ? 'button' : 'span', 'cat-header');
    header.append(element('span', 'cat-name', name), element('span', 'cat-count', noteCount(posts.length)));
    heading.append(header);
    const preview = element('div', 'cat-preview');
    preview.append(subjectRow(posts[0]));
    section.append(heading, preview);
    if (!expandable) return section;

    const mark = element('span', 'cat-toggle-label', '+');
    mark.setAttribute('aria-hidden', 'true');
    header.append(mark);
    const extras = element('div', 'cat-extras');
    extras.id = 'extras-' + index;
    extras.hidden = true;
    posts.slice(1).forEach(function (post) { extras.append(subjectRow(post)); });
    const footer = element('div', 'cat-expand-footer');
    const remaining = posts.length - 1;
    const closedLabel = 'Show ' + remaining + (remaining === 1 ? ' more note' : ' more notes');
    const toggle = element('button', 'cat-expand-btn', closedLabel);
    footer.append(toggle);
    section.append(extras, footer);

    [header, toggle].forEach(function (button) {
      button.type = 'button';
      button.setAttribute('aria-controls', extras.id);
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', function () {
        const opening = extras.hidden;
        extras.hidden = !opening;
        header.setAttribute('aria-expanded', String(opening));
        toggle.setAttribute('aria-expanded', String(opening));
        mark.textContent = opening ? '−' : '+';
        toggle.textContent = opening ? 'Show fewer notes' : closedLabel;
        if (!opening && button === toggle) header.focus();
      });
    });
    return section;
  }

  function archiveSection(year, posts) {
    const section = element('section', 'arc-year-block');
    const header = element('div', 'arc-year-header');
    header.append(element('h2', 'arc-year-label', year), element('p', 'arc-year-count', noteCount(posts.length)));
    const rows = element('ul', 'arc-posts');
    posts.forEach(function (post) {
      const item = document.createElement('li');
      const link = element('a', 'arc-post-row');
      link.href = post.path;
      if (post.date) link.append(dateLabel(post.date, 'arc-post-date'));
      const title = element('span', 'arc-post-title', post.title || 'Untitled');
      link.append(title);
      if (post.category) link.append(element('span', 'arc-post-cat', post.category));
      item.append(link);
      rows.append(item);
    });
    section.append(header, rows);
    return section;
  }

  const status = notebook && notebook.querySelector('[role="status"]');
  if (status) {
    status.hidden = false;
    status.textContent = 'Loading the notebook…';
  }
  fetch('/blog/posts.json')
    .then(function (response) {
      if (!response.ok) throw new Error('Catalog unavailable');
      return response.json();
    })
    .then(function (posts) {
      const content = document.createDocumentFragment();
      const entries = notebook ? posts : posts.filter(function (post) {
        return post.path && post.path !== '#';
      }).sort(newestFirst);
      if (!entries.length) content.append(element('p', 'catalog-fallback', 'No notes have been published yet.'));

      if (notebook) {
        // Keep the order in the catalog while ordering each subject's notes by date.
        const subjects = groupPosts(entries, function (post) { return post.category || 'General'; });
        let index = 0;
        subjects.forEach(function (notes, name) {
          content.append(subjectSection(name, notes.sort(newestFirst), index));
          index += 1;
        });
      } else {
        const years = groupPosts(entries, function (post) { return (post.date || '').slice(0, 4) || 'Undated'; });
        years.forEach(function (notes, year) { content.append(archiveSection(year, notes)); });
      }
      catalog.replaceChildren(content);
      const counter = document.getElementById(notebook ? 'blog-count' : 'archive-count');
      counter.querySelector('.num').textContent = String(entries.length);
    })
    .catch(function () {
      if (status) status.textContent = 'The notebook could not be loaded.';
    });
})();
