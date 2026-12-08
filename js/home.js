/*
  一线 · One Line — homepage helpers.
  · Secondary links appear once their chapter reaches the middle of the screen.
  · On touch screens, tapping the quote shows its refresh control for a few seconds.
  · The three latest notes come from /blog/posts.json; the published rows stay if it can't load.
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

  var list = document.getElementById('home-blog-list');
  if (!list || !window.siteData) return;

  function row(post) {
    var li = document.createElement('li');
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

  window.siteData.posts().then(function (posts) {
    var recent = posts
      .filter(function (p) { return p.path && p.path.indexOf('/blog/posts/') === 0; })
      .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); })
      .slice(0, 3);
    if (!recent.length) return;
    var rows = recent.map(row);
    var same = rows.length === list.children.length && rows.every(function (r, i) {
      var old = list.children[i].querySelector('a');
      var neu = r.querySelector('a');
      return old && old.getAttribute('href') === neu.getAttribute('href') && old.textContent === neu.textContent;
    });
    if (!same) list.replaceChildren.apply(list, rows);
  }).catch(function () { /* the published rows remain */ });
})();
