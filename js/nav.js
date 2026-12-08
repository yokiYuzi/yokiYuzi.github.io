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

  /* ------------------------------------------------ posts, loaded once and shared with home.js */
  var postsPromise = null;
  function loadPosts() {
    if (postsPromise) return postsPromise;
    var inline = document.getElementById('blog-index');
    if (inline) {
      try { postsPromise = Promise.resolve(JSON.parse(inline.textContent)); return postsPromise; } catch (_) { /* fall back to the network */ }
    }
    postsPromise = window.fetch
      ? fetch('/blog/posts.json').then(function (r) { if (!r.ok) throw new Error('posts ' + r.status); return r.json(); })
      : Promise.reject(new Error('no fetch'));
    return postsPromise;
  }
  window.siteData = { posts: loadPosts };

  function groupPosts(posts) {
    var byName = {}, groups = [];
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
    if (built || !flyout || !groups.length) return;
    built = true;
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
        a.href = p.path;
        a.title = p.title || '';
        a.textContent = p.title || 'Untitled';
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
    activate(0);
  }

  function ready() {
    return loadPosts().then(function (posts) { build(groupPosts(posts)); return built; }, function () { return false; });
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

    // Warm the data on pointer devices so the first hover opens without waiting on the network.
    if (hoverQuery.matches) {
      var warm = function () { ready(); };
      if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 2000 }); else setTimeout(warm, 600);
    }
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
})();
