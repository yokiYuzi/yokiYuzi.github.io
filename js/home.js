/*
  一线 · One Line — homepage helpers.
  · Secondary links appear once their chapter reaches the middle of the screen.
  · On touch screens, tapping the quote shows its refresh control for a few seconds.
  · Refresh each list from its catalog. Keep the published rows if the request fails.
*/
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';

  var chapters = Array.prototype.slice.call(document.querySelectorAll('.chapter'));
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { entry.target.classList.toggle('is-near', entry.isIntersecting); });
    }, { rootMargin: '-35% 0px -35% 0px' });
    chapters.forEach(function (chapter) { io.observe(chapter); });
  } else {
    chapters.forEach(function (chapter) { chapter.classList.add('is-near'); });
  }

  var quote = document.querySelector('.hero-quote');
  var touchTimer = 0;
  if (quote) {
    quote.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      quote.classList.add('is-touched');
      clearTimeout(touchTimer);
      touchTimer = setTimeout(function () { quote.classList.remove('is-touched'); }, 4000);
    });
  }

  function row(post) {
    var li = document.createElement('li');
    if (post.path.indexOf('/column/') === 0) li.lang = 'zh-CN';
    var a = document.createElement('a');
    a.className = 'row row--dated';
    a.href = post.path;
    var time = document.createElement('time');
    time.dateTime = post.date || '';
    time.textContent = (post.date || '').replace(/-/g, '.');
    var title = document.createElement('span');
    title.className = 'row-title';
    title.textContent = post.title || 'Untitled';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(NS, 'use');
    use.setAttribute('href', '#i-chevron-right');
    svg.appendChild(use);
    a.append(time, title, svg);
    li.appendChild(a);
    return li;
  }

  function latest(section, posts) {
    var list = document.getElementById('home-' + section + '-list');
    if (!list || !Array.isArray(posts)) return;
    var seen = new Set();
    var prefix = '/' + section + '/posts/';
    var recent = posts
      .filter(function (p) {
        return p && typeof p.path === 'string' && p.path.indexOf(prefix) === 0 &&
          p.path !== '/column/posts/exam-clock/' && p.title && typeof p.date === 'string';
      })
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); })
      .filter(function (p) {
        if (seen.has(p.path)) return false;
        seen.add(p.path);
        return true;
      })
      .slice(0, 3);
    if (!recent.length) return;
    var rows = recent.map(row);
    var same = rows.length === list.children.length && rows.every(function (r, i) {
      var old = list.children[i].querySelector('a');
      var neu = r.querySelector('a');
      return old && old.getAttribute('href') === neu.getAttribute('href') && old.textContent === neu.textContent;
    });
    if (!same) list.replaceChildren.apply(list, rows);
  }

  if (window.siteData) {
    window.siteData.posts().then(function (posts) { latest('blog', posts); })
      .catch(function () { /* the published rows remain */ });
  }
  if (window.fetch) {
    fetch('/column/posts.json').then(function (response) {
      if (response.ok) return response.json();
    }).then(function (posts) { latest('column', posts); })
      .catch(function () { /* the published rows remain */ });
  }
})();
