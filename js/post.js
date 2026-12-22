/*
  一线 · One Line — articles.

  · Inline math flows with the text (pages.css). An expression whose unbreakable part is wider than
    the column is marked .is-wide, so it scrolls on its own instead of pushing the page sideways.
  · Anything that scrolls sideways (display math, wide inline math, tables) fades at the edge that
    hides more, so a cut-off formula reads as "keep going".
  · Long articles (three or more sections) get a contents list in columns 10–12 at ≥1280px. It
    appears once the reader reaches the text and marks the section being read.
  KaTeX renders from deferred scripts, so the work starts on window load.
*/
(function () {
  'use strict';

  var body = document.querySelector('.post-body');
  if (!body) return;
  var main = document.querySelector('.page-main');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------ math */
  function fitInlineMath() {
    var list = body.querySelectorAll(':not(.katex-display) > .katex');
    for (var i = 0; i < list.length; i++) {
      var k = list[i];
      k.classList.remove('is-wide');
      var parent = k.parentElement;
      while (parent && getComputedStyle(parent).display === 'inline') parent = parent.parentElement;
      if (!parent) continue;
      var room = parent.clientWidth;
      // KaTeX may break between its .base groups; only a group wider than the line is a problem.
      var bases = k.querySelectorAll('.katex-html > .base, .katex-html > .katex-base');
      for (var j = 0; j < bases.length; j++) {
        if (bases[j].getBoundingClientRect().width > room + 1) { k.classList.add('is-wide'); break; }
      }
    }
  }

  function scrollState(el) {
    var max = el.scrollWidth - el.clientWidth;
    if (max <= 1) { el.classList.remove('is-scrollable'); el.removeAttribute('data-scroll'); return; }
    el.classList.add('is-scrollable');
    var x = el.scrollLeft;
    el.setAttribute('data-scroll', x <= 1 ? 'start' : x >= max - 1 ? 'end' : 'middle');
  }

  var scrollers = [];
  function watchScrollers() {
    scrollers = Array.prototype.slice.call(body.querySelectorAll('.katex-display, .katex.is-wide, .table-scroll'));
    scrollers.forEach(function (el) {
      if (!el.__oneLine) {
        el.__oneLine = true;
        el.addEventListener('scroll', function () { scrollState(el); }, { passive: true });
      }
      scrollState(el);
    });
  }

  /* ------------------------------------------------ contents */
  var toc = null, links = [], heads = [], header = body.querySelector('.post-header') || body.querySelector('h1');

  function slug(text, i) {
    var s = text.toLowerCase().replace(/[^\w一-鿿]+/g, '-').replace(/^-+|-+$/g, '');
    return 'section-' + (s || i);
  }

  function buildContents() {
    heads = Array.prototype.slice.call(body.querySelectorAll('h2')).filter(function (h) {
      return !h.closest('.post-header, .toc, .toc-box, .post-pager');
    });
    if (heads.length < 3 || !main) return;
    toc = document.createElement('aside');
    toc.className = 'post-toc';
    toc.setAttribute('aria-label', 'Contents');
    var inner = document.createElement('div');
    inner.className = 'post-toc-inner';
    var title = document.createElement('p');
    title.className = 'post-toc-title';
    title.textContent = document.documentElement.lang.indexOf('zh') === 0 ? '目录' : 'Contents';
    var ol = document.createElement('ol');
    heads.forEach(function (h, i) {
      if (!h.id) h.id = slug(h.textContent, i);
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = '#' + h.id;
      // Headings may hold rendered math: keep KaTeX's MathML text, drop its TeX source and layout copy.
      var clone = h.cloneNode(true);
      Array.prototype.forEach.call(clone.querySelectorAll('.katex-html, annotation, svg'), function (n) { n.remove(); });
      a.textContent = clone.textContent.replace(/\s+/g, ' ').trim();
      li.appendChild(a);
      ol.appendChild(li);
      links.push(a);
    });
    inner.append(title, ol);
    toc.appendChild(inner);
    main.appendChild(toc);
  }

  var ticking = false;
  function onScroll() {
    if (ticking || !toc) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var line = (document.querySelector('.site-nav') || { offsetHeight: 56 }).offsetHeight + 96;
      var start = header ? header.getBoundingClientRect().bottom : 0;
      toc.classList.toggle('is-visible', start < line);
      var current = -1;
      for (var i = 0; i < heads.length; i++) {
        if (heads[i].getBoundingClientRect().top <= line + 8) current = i; else break;
      }
      // At the very end the last section counts as read even if its heading never reaches the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = heads.length - 1;
      links.forEach(function (a, i) {
        if (i === current) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    });
  }

  /* ------------------------------------------------ start */
  var resizeTimer = 0;
  function layout() { fitInlineMath(); watchScrollers(); }

  function start() {
    const corrections = body.querySelector('.report-errata');
    if (corrections && window.renderMathInElement) {
      window.renderMathInElement(corrections,{throwOnError:false, delimiters:[
        {left:'$$',right:'$$',display:true},{left:'\\[',right:'\\]',display:true},
        {left:'$',right:'$',display:false},{left:'\\(',right:'\\)',display:false}
      ]});
    }
    layout();
    buildContents();
    if (toc) {
      window.addEventListener('scroll', onScroll, { passive: true });
      if (reduce) toc.querySelector('.post-toc-inner').style.transition = 'none';
      onScroll();
    }
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { layout(); onScroll(); }, 150);
    });
    // Web fonts can change widths after the first measure.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
