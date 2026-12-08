/*
  一线 · One Line — light and dark.
  Loaded in <head> without defer so the saved theme applies before the first paint.
  With nothing saved the page follows the system. The toggle switches to the other theme;
  switching back to whatever the system prefers forgets the choice, so the page follows the
  system again.
*/
(function () {
  'use strict';

  var KEY = 'theme';
  var root = document.documentElement;
  var system = window.matchMedia('(prefers-color-scheme: dark)');

  function saved() {
    try { return localStorage.getItem(KEY); } catch (_) { return null; }
  }
  function save(value) {
    try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch (_) { /* private mode */ }
  }

  var initial = saved();
  if (initial === 'dark' || initial === 'light') root.setAttribute('data-theme', initial);

  function isDark() {
    var chosen = root.getAttribute('data-theme');
    return chosen ? chosen === 'dark' : system.matches;
  }

  function sync() {
    var dark = isDark();
    var surface = dark ? '#111111' : '#FFFFFF';
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) { meta.setAttribute('content', surface); });
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(dark));
    });
  }

  document.addEventListener('click', function (e) {
    var button = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (!button) return;
    var next = isDark() ? 'light' : 'dark';
    if (next === (system.matches ? 'dark' : 'light')) {
      root.removeAttribute('data-theme');
      save(null);
    } else {
      root.setAttribute('data-theme', next);
      save(next);
    }
    sync();
  });

  if (system.addEventListener) system.addEventListener('change', sync); else if (system.addListener) system.addListener(sync);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync); else sync();
})();
