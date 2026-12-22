/*
  一线 · One Line — navigation.

  Desktop: Blog opens a two-level menu, subjects → notes.
    · open delay   150 ms of rest on Blog before the menu opens
    · close delay  300 ms after the pointer leaves before it closes
    · safe triangle  while the pointer travels from the open subject toward its notes, a triangle
      joins the pointer (where it left the subject) to the top and bottom ends of the notes
      column's near edge. Inside it the notes stay open and subjects crossed on the way are
      skipped. Resting inside it for 400 ms hands over to the subject under the pointer;
      leaving it hands over after 80 ms.
    Add ?triangle to the address to see the triangle.
  Keyboard: a disclosure button appears when Blog has focus. Arrow keys move between subjects,
  → or Tab enters the notes, Esc closes.
  Small screens: a full-screen sheet.
*/
(function () {
  'use strict';

  var OPEN_DELAY = 150;
  var CLOSE_DELAY = 300;
  var SWITCH_DELAY = 80;
  var AIM_TIMEOUT = 400;
  var MAX_POSTS = 7;
  var NS = 'http://www.w3.org/2000/svg';

  var root = document.documentElement;
  var nav = document.querySelector('[data-nav]');
  if (!nav) return;

  /* ------------------------------------------------ shared article catalogs */
  async function loadPosts(section = 'blog') {
    const response = await fetch('/' + section + '/posts.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Catalog unavailable');
    const posts = await response.json();
    if (!Array.isArray(posts)) throw new Error('Invalid catalog');
    return posts;
  }

  // Returning with Back can restore the entire page without rerunning its scripts.
  function onPosts(section, render, failed) {
    let latest = 0;
    async function refresh() {
      const request = ++latest;
      try {
        const posts = await loadPosts(section);
        if (request === latest) render(posts);
      } catch (error) {
        if (request === latest && failed) failed(error);
      }
    }
    refresh();
    window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  function postURL(post) {
    const version = Date.parse(post.updatedAt);
    return Number.isFinite(version) ? post.path + '?v=' + version : post.path;
  }
  window.siteData = { posts: loadPosts, onPosts, postURL };

  function groupPosts(posts) {
    var byName = Object.create(null), groups = [];
    posts.forEach(function (p) {
      if (!p.path || p.path.indexOf('/blog/posts/') !== 0) return;
      var raw = p.category || 'Notes';
      var name = raw.indexOf(' · ') > -1 ? raw.split(' · ').slice(1).join(' · ') : raw;
      if (!byName[name]) { byName[name] = { name: name, posts: [], latest: '' }; groups.push(byName[name]); }
      byName[name].posts.push(p);
      if ((p.date || '') > byName[name].latest) byName[name].latest = p.date || '';
    });
    groups.forEach(function (g) { g.posts.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }); });
    groups.sort(function (a, b) { return b.latest.localeCompare(a.latest); });
    return groups;
  }

  // Inside a subject the course code is already known: "ECG 762 HW12 — Neyman–Pearson…" reads as
  // "HW12 · Neyman–Pearson…", so the part that tells notes apart survives the ellipsis.
  function shortTitle(title) {
    var m = /^[A-Z]{2,5}\s?\d{3}[A-Z]?\s+(.+?)\s+[—–]\s+(.+)$/.exec(title);
    return m ? m[1] + ' · ' + m[2] : title;
  }

  /* ------------------------------------------------ desktop flyout */
  var trigger = nav.querySelector('[data-menu-trigger]');
  var item = trigger && trigger.closest('li');
  var disclosure = nav.querySelector('[data-menu-disclosure]');
  var flyout = document.querySelector('[data-flyout]');
  var scrim = document.querySelector('[data-scrim]');
  var hoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  var wideQuery = window.matchMedia('(min-width: 1024px)');

  var tabs = [], panels = [], active = -1, built = false, isOpen = false, hovering = false;
  var openTimer = 0, closeTimer = 0, switchTimer = 0, aimTimer = 0, apex = null;
  var aimDebug = /[?&]triangle\b/.test(location.search) ? makeAimDebug() : null;

  function build(groups) {
    const subject = tabs[active]?.textContent;
    flyout.replaceChildren();
    tabs = [];
    panels = [];
    active = -1;
    built = groups.length > 0;
    if (!built) return;
    var list = document.createElement('div');
    list.className = 'flyout-tabs';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-orientation', 'vertical');
    list.setAttribute('aria-label', 'Subjects');
    flyout.appendChild(list);

    groups.forEach(function (g, i) {
      var tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'flyout-tab';
      tab.id = 'flyout-tab-' + i;
      tab.tabIndex = -1;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', 'false');
      tab.setAttribute('aria-controls', 'flyout-panel-' + i);
      tab.textContent = g.name;
      tab.addEventListener('click', function () { activate(i); });
      list.appendChild(tab);
      tabs.push(tab);

      var panel = document.createElement('div');
      panel.className = 'flyout-panel';
      panel.id = 'flyout-panel-' + i;
      panel.hidden = true;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      var ul = document.createElement('ul');
      ul.className = 'flyout-posts';
      g.posts.slice(0, MAX_POSTS).forEach(function (p) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.className = 'flyout-post';
        a.href = postURL(p);
        a.title = p.title || '';
        a.textContent = shortTitle(p.title || 'Untitled');
        li.appendChild(a);
        ul.appendChild(li);
      });
      panel.appendChild(ul);
      var all = document.createElement('a');
      all.className = 'link link--small flyout-all';
      all.href = '/blog/';
      all.textContent = 'All notes';
      panel.appendChild(all);
      flyout.appendChild(panel);
      panels.push(panel);
    });
    activate(Math.max(0, groups.findIndex(group => group.name === subject)));
  }

  let menuRequest = 0;
  async function ready() {
    const request = ++menuRequest;
    try {
      const posts = await loadPosts();
      if (request === menuRequest) build(groupPosts(posts));
    } catch { /* Keep the previous menu when offline. */ }
    return request === menuRequest && built;
  }

  function activate(i) {
    clearTimeout(switchTimer);
    clearTimeout(aimTimer);
    if (i === active || !tabs[i]) return;
    if (active > -1) {
      tabs[active].setAttribute('aria-selected', 'false');
      tabs[active].tabIndex = -1;
      panels[active].hidden = true;
    }
    active = i;
    tabs[i].setAttribute('aria-selected', 'true');
    tabs[i].tabIndex = 0;
    panels[i].hidden = false;
    apex = null;
    drawAim(null);
  }

  function open(focusTab) {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    if (!built) return;
    if (!isOpen) {
      isOpen = true;
      flyout.classList.add('is-open');
      if (scrim) scrim.classList.add('is-on');
      item.classList.add('is-open');
      if (disclosure) disclosure.setAttribute('aria-expanded', 'true');
    }
    if (focusTab && tabs[active]) tabs[active].focus();
  }

  function close(returnFocus) {
    menuRequest++;
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    clearTimeout(switchTimer);
    clearTimeout(aimTimer);
    apex = null;
    drawAim(null);
    if (!isOpen) return;
    isOpen = false;
    flyout.classList.remove('is-open');
    if (scrim) scrim.classList.remove('is-on');
    item.classList.remove('is-open');
    if (disclosure) disclosure.setAttribute('aria-expanded', 'false');
    if (returnFocus && disclosure) disclosure.focus();
  }

  function pointerOK(e) {
    return e.pointerType !== 'touch' && hoverQuery.matches && wideQuery.matches;
  }

  function sign(px, py, ax, ay, bx, by) { return (px - bx) * (ay - by) - (ax - bx) * (py - by); }
  function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
    var d1 = sign(px, py, ax, ay, bx, by), d2 = sign(px, py, bx, by, cx, cy), d3 = sign(px, py, cx, cy, ax, ay);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }

  function makeAimDebug() {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'aim-debug');
    svg.setAttribute('aria-hidden', 'true');
    var poly = document.createElementNS(NS, 'polygon');
    svg.appendChild(poly);
    document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(svg); });
    if (document.body) document.body.appendChild(svg);
    return poly;
  }
  function drawAim(r) {
    if (!aimDebug) return;
    aimDebug.setAttribute('points', r && apex ? [apex.x, apex.y, r.left, r.top, r.left, r.bottom].join(' ') : '');
  }

  function onFlyoutMove(e) {
    if (!pointerOK(e) || !built || active < 0) return;
    var x = e.clientX, y = e.clientY;
    var tab = e.target.closest ? e.target.closest('[role="tab"]') : null;
    var idx = tab ? tabs.indexOf(tab) : -1;
    var r = panels[active].getBoundingClientRect();

    if (idx === active) {                       // on the open subject: any move toward its notes starts here
      apex = { x: x, y: y };
      clearTimeout(switchTimer);
      clearTimeout(aimTimer);
      drawAim(r);
      return;
    }
    if (x >= r.left) {                          // arrived in the notes column
      clearTimeout(switchTimer);
      clearTimeout(aimTimer);
      apex = null;
      drawAim(null);
      return;
    }
    if (apex && inTriangle(x, y, apex.x, apex.y, r.left, r.top, r.left, r.bottom)) {
      drawAim(r);                               // heading for the notes: keep them, skip what we cross
      clearTimeout(switchTimer);
      clearTimeout(aimTimer);
      if (idx > -1) aimTimer = setTimeout(function () { activate(idx); }, AIM_TIMEOUT);
      return;
    }
    apex = null;                                // outside the triangle: the subject under the pointer wins
    drawAim(null);
    clearTimeout(aimTimer);
    clearTimeout(switchTimer);
    if (idx > -1) switchTimer = setTimeout(function () { activate(idx); }, SWITCH_DELAY);
  }

  if (item && flyout) {
    item.addEventListener('pointerenter', function (e) {
      if (!pointerOK(e)) return;
      hovering = true;
      clearTimeout(closeTimer);
      if (isOpen) return;
      clearTimeout(openTimer);
      openTimer = setTimeout(function () {
        ready().then(function (ok) { if (ok && hovering) open(false); });
      }, OPEN_DELAY);
    });
    item.addEventListener('pointerleave', function (e) {
      if (!pointerOK(e)) return;
      hovering = false;
      clearTimeout(openTimer);
      if (!isOpen) return;
      clearTimeout(closeTimer);
      closeTimer = setTimeout(function () { close(false); }, CLOSE_DELAY);
    });
    flyout.addEventListener('pointermove', onFlyoutMove);

    if (disclosure) {
      disclosure.addEventListener('click', function () {
        if (isOpen) { close(true); return; }
        ready().then(function (ok) { if (ok) open(true); });
      });
    }

    flyout.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) {
        if (e.key === 'ArrowLeft' && tabs[active]) { e.preventDefault(); tabs[active].focus(); }
        return;
      }
      var next = -1;
      if (e.key === 'ArrowDown') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      else if (e.key === 'ArrowRight') {
        e.preventDefault();
        var first = panels[active].querySelector('a');
        if (first) first.focus();
        return;
      }
      if (next > -1) { e.preventDefault(); activate(next); tabs[next].focus(); }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen) close(item.contains(document.activeElement));
    });
    item.addEventListener('focusout', function (e) {
      if (isOpen && e.relatedTarget && !item.contains(e.relatedTarget)) close(false);
    });
    if (scrim) scrim.addEventListener('click', function () { close(false); });
    window.addEventListener('scroll', function () { if (isOpen && !hovering) close(false); }, { passive: true });

    window.addEventListener('pageshow', function (event) {
      if (event.persisted) { hovering = false; close(false); }
    });
  }

  /* ------------------------------------------------ small-screen sheet */
  var toggle = nav.querySelector('[data-nav-toggle]');
  var sheet = document.querySelector('[data-sheet]');
  if (toggle && sheet) {
    var label = toggle.querySelector('[data-nav-toggle-label]');
    var icon = toggle.querySelector('[data-nav-toggle-icon]');
    var sheetOpen = false;
    var setSheet = function (on, returnFocus) {
      if (on === sheetOpen) return;
      sheetOpen = on;
      toggle.setAttribute('aria-expanded', String(on));
      if (label) label.textContent = on ? 'Close menu' : 'Menu';
      if (icon) icon.setAttribute('href', on ? '#i-x' : '#i-menu');
      sheet.classList.toggle('is-open', on);
      root.classList.toggle('sheet-open', on);
      if (on) {
        var first = sheet.querySelector('a');
        if (first) first.focus({ preventScroll: true });
      } else if (returnFocus) {
        toggle.focus();
      }
    };
    toggle.addEventListener('click', function () { setSheet(!sheetOpen, false); });
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) setSheet(false, false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetOpen) setSheet(false, true); });
    var onWide = function () { if (wideQuery.matches) setSheet(false, false); };
    if (wideQuery.addEventListener) wideQuery.addEventListener('change', onWide); else if (wideQuery.addListener) wideQuery.addListener(onWide);
  }

  /* ------------------------------------------------ the line, carried into every page
     The homepage line ends as the brand mark. Each section keeps the shape its chapter gave it:
     Archives the signal, Resume the wave, Blog the likelihood, Visitors and Guestbook the open
     loop, Column the orbit. Pointing at the brand turns the shape back into the orbit — home.
     Same geometry as js/home-line.js, drawn into the 24px mark with a 3px inset. */
  (function () {
    var mark = nav.querySelector('.brand-mark');
    var brand = nav.querySelector('.brand');
    if (!mark || !brand || mark.hasAttribute('data-line-dock')) return;   // the homepage draws its own
    var p = location.pathname;
    var k = /^\/archives\//.test(p) ? 0 : /^\/resume\//.test(p) ? 1 : /^\/blog\//.test(p) ? 2
      : /^\/(visitors|guestbook)\//.test(p) ? 3 : -1;
    if (k < 0) return;                                                     // Column keeps the orbit

    var TAU = Math.PI * 2, LOOP_START = 244.8 / 360 * TAU, LOOP_SWEEP = 0.86 * TAU, TILT = 26 / 360 * TAU;
    var STAGGER = 0.45, MS = 420, N = 73, B = { x: 3, y: 3, w: 18, h: 18 };
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    function signal(u) {
      var x = u * TAU, burst = 0.55 + 0.45 * Math.sin(0.8 * x + 1.3);
      return 0.5 * Math.sin(1.1 * x + 0.7) + 0.24 * Math.sin(2.7 * x + 2.1)
        + burst * (0.12 * Math.sin(6.1 * x + 0.3) + 0.07 * Math.sin(13.3 * x + 4.2));
    }
    function shape(s, u) {
      var cx = B.x + B.w / 2, cy = B.y + B.h / 2, th, r, rx, ry, ex, ey;
      if (s === 0) return [B.x + u * B.w, cy - signal(u) * B.h * 0.56];
      if (s === 1) return [B.x + u * B.w, cy - Math.sin(u * TAU * 2) * B.h * 0.24];
      if (s === 2) return [B.x + u * B.w, cy + B.h * (0.24 - 0.52 * Math.exp(-0.5 * Math.pow((u - 0.5) / 0.11, 2)))];
      if (s === 3) { r = B.h * 0.36; th = LOOP_START - u * LOOP_SWEEP; return [cx + r * Math.cos(th), cy - r * Math.sin(th)]; }
      rx = B.w * 0.46; ry = rx * 0.36; th = LOOP_START - u * TAU;
      ex = rx * Math.cos(th); ey = ry * Math.sin(th);
      return [cx + ex * Math.cos(TILT) - ey * Math.sin(TILT), cy - (ex * Math.sin(TILT) + ey * Math.cos(TILT))];
    }
    function smooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

    var from = [], to = [];
    for (var i = 0; i < N; i++) { from.push(shape(k, i / (N - 1))); to.push(shape(4, i / (N - 1))); }
    // The likelihood carries a dot at its maximum; the orbit its bead. Other shapes have none.
    var dotFrom = k === 2 ? from[(N - 1) >> 1] : null, dotTo = shape(4, LOOP_START / TAU);   // the mark's bead, upper right

    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    var dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('class', 'bead');
    dot.setAttribute('r', '1.5');
    svg.append(path, dot);
    mark.replaceChildren(svg);

    var t = 0, goal = 0, raf = 0, last = 0;
    function draw() {
      var d = '';
      for (var i = 0; i < N; i++) {
        var q = smooth(t * (1 + STAGGER) - STAGGER * i / (N - 1));
        var x = from[i][0] + (to[i][0] - from[i][0]) * q, y = from[i][1] + (to[i][1] - from[i][1]) * q;
        d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
      }
      path.setAttribute('d', d);
      var e = smooth(t), a = dotFrom || dotTo;
      dot.setAttribute('cx', (a[0] + (dotTo[0] - a[0]) * e).toFixed(2));
      dot.setAttribute('cy', (a[1] + (dotTo[1] - a[1]) * e).toFixed(2));
      dot.setAttribute('opacity', dotFrom ? '1' : smooth((t - 0.6) / 0.4).toFixed(3));
    }
    function step(ts) {
      raf = 0;
      var dt = last ? ts - last : 16;
      last = ts;
      t += (goal > t ? 1 : -1) * dt / MS;
      if ((goal - t) * (goal ? 1 : -1) <= 0) t = goal;
      draw();
      if (t !== goal) raf = requestAnimationFrame(step); else last = 0;
    }
    function aim(g) {
      goal = g;
      if (reduced.matches) { t = g; draw(); return; }
      if (!raf) raf = requestAnimationFrame(step);
    }
    brand.addEventListener('pointerenter', function () { aim(1); });
    brand.addEventListener('pointerleave', function () { aim(0); });
    brand.addEventListener('focus', function () { aim(1); });
    brand.addEventListener('blur', function () { aim(0); });
    draw();
  })();
})();

// Share a single account session with articles, Guestbook and the publishing workspace.
if (location.protocol !== 'file:') import('./auth.js').catch(() => { /* Static reading stays available offline. */ });
