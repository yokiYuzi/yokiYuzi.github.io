(function () {
  'use strict';
  var root = document.documentElement;
  var mode = document.querySelector('.veil-mode');
  if (mode) {
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    var night = root.classList.contains('veil-night');
    mode.setAttribute('aria-pressed', String(night));
    mode.addEventListener('click', function () {
      night = !night;
      root.classList.toggle('veil-night', night);
      mode.setAttribute('aria-pressed', String(night));
      if (themeMeta) themeMeta.content = night ? '#071E1A' : '#FAF8F2';
      try { localStorage.setItem('veil-night', night ? '1' : '0'); } catch (_) { /* The switch still works for this visit. */ }
      document.dispatchEvent(new CustomEvent('jade:theme', { detail: { night: night } }));
    });
  }

  var list = document.getElementById('home-blog-list');
  if (!list) return;
  fetch('/blog/posts.json')
    .then(function (response) { if (!response.ok) throw new Error('Posts unavailable'); return response.json(); })
    .then(function (posts) {
      var recent = posts.filter(function (post) { return post.path && post.path.indexOf('/blog/posts/') === 0; })
        .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).slice(0, 3);
      if (!recent.length) return;
      var fragment = document.createDocumentFragment();
      recent.forEach(function (post) {
        var li = document.createElement('li'); li.className = 'home-post';
        var link = document.createElement('a'); link.href = post.path;
        var date = document.createElement('time'); date.dateTime = post.date || ''; date.textContent = (post.date || '').replace(/-/g, '.');
        var copy = document.createElement('div');
        var category = document.createElement('span'); category.className = 'post-category'; category.textContent = post.category || 'Notes';
        var title = document.createElement('h3'); title.textContent = post.title || 'Untitled';
        var summary = document.createElement('p'); summary.textContent = post.summary || '';
        var arrow = document.createElement('span'); arrow.className = 'post-arrow'; arrow.setAttribute('aria-hidden', 'true'); arrow.textContent = '↗';
        copy.append(category, title, summary); link.append(date, copy, arrow); li.appendChild(link); fragment.appendChild(li);
      });
      // Keep the initial links and keyboard focus when the published HTML is current.
      var rows = Array.from(fragment.children);
      if (rows.length !== list.children.length || rows.some(function (row, index) {
        return !row.isEqualNode(list.children[index]);
      })) list.replaceChildren(fragment);
    })
    .catch(function () { /* The crawlable article links remain available offline. */ });
})();
