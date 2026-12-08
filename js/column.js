(function () {
  'use strict';

  var list = document.getElementById('column-list');
  var count = document.getElementById('column-count');
  if (!list || !count) return;

  // Entries use the same title, date, summary, and path fields as the blog catalog.
  fetch('/column/posts.json', { cache: 'no-store' })
    .then(function (response) {
      if (!response.ok) throw new Error('Could not load column');
      return response.json();
    })
    .then(function (posts) {
      if (!Array.isArray(posts)) throw new Error('Invalid column catalog');
      var published = posts.filter(function (post) {
        return post && typeof post.title === 'string' && post.title.trim() &&
          typeof post.path === 'string' && /^\/column\/posts\/[a-z0-9-]+\/$/.test(post.path);
      }).sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || ''));
      });
      if (!published.length) return;

      var NS = 'http://www.w3.org/2000/svg';
      var entries = document.createDocumentFragment();
      published.forEach(function (post) {
        var item = document.createElement('li');
        item.lang = 'zh-CN';
        var link = document.createElement('a');
        link.className = 'row row--dated';
        link.href = post.path;
        var date = document.createElement('time');
        if (typeof post.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(post.date)) {
          date.dateTime = post.date;
          date.textContent = post.date.replace(/-/g, '.');
        }
        var title = document.createElement('span');
        title.className = 'row-title';
        title.textContent = post.title;
        var icon = document.createElementNS(NS, 'svg');
        icon.setAttribute('class', 'icon');
        icon.setAttribute('aria-hidden', 'true');
        var use = document.createElementNS(NS, 'use');
        use.setAttribute('href', '#i-chevron-right');
        icon.appendChild(use);
        link.append(date, title, icon);
        item.appendChild(link);
        entries.appendChild(item);
      });
      list.replaceChildren(entries);
      count.textContent = published.length + (published.length === 1 ? ' entry' : ' entries');
    })
    .catch(function () {
      var message = document.createElement('li');
      message.className = 'catalog-status';
      message.textContent = 'The entry list could not be loaded. Please refresh to try again.';
      list.replaceChildren(message);
      count.textContent = 'Unavailable';
    });
})();
