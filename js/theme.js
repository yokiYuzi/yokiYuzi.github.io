/* Shared navigation, appearance controls and accessible progressive enhancement. */
(function () {
  'use strict';
  function init() {
    var html = document.documentElement;
    var main = document.querySelector('main');
    if (main && !main.id) main.id = 'main-content';
    if (main && !document.querySelector('.skip-link')) {
      var skip = document.createElement('a');
      skip.className = 'skip-link';
      skip.href = '#' + main.id;
      skip.textContent = 'Skip to content';
      main.tabIndex = -1;
      document.body.prepend(skip);
    }
    var links = document.querySelector('.nav-links');
    if (links) {
      links.id = 'site-navigation';
      links.setAttribute('aria-label', 'Main navigation');
      var path = location.pathname.replace(/(?:\/index\.html)?\/?$/, '/');
      links.querySelectorAll('a').forEach(function (a) {
        var href = a.getAttribute('href');
        var currentPage = path === href;
        var currentSection = href && href !== '/' && path.startsWith(href);
        a.classList.toggle('nav-active', currentPage || currentSection);
        if (currentPage || currentSection) a.setAttribute('aria-current', currentPage ? 'page' : 'location');
        else a.removeAttribute('aria-current');
      });
      var nav = links.parentElement;
      var menu = nav.querySelector('.menu-toggle');
      if (!menu) {
        menu = document.createElement('button');
        menu.type = 'button';
        menu.className = 'menu-toggle';
        menu.textContent = 'Menu';
        links.before(menu);
      }
      menu.setAttribute('aria-controls', links.id);
      menu.setAttribute('aria-expanded', 'false');
      function setMenu(open) {
        menu.setAttribute('aria-expanded', String(open));
        links.classList.toggle('is-open', open);
      }
      menu.addEventListener('click', function () {
        setMenu(menu.getAttribute('aria-expanded') !== 'true');
      });
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true' && menu.getClientRects().length) {
          setMenu(false);
          menu.focus();
        }
      });
      links.addEventListener('click', function (event) {
        if (event.target.closest('a') && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) setMenu(false);
      });
      document.addEventListener('click', function (event) {
        if (!event.target.closest('.nav') && menu.getAttribute('aria-expanded') === 'true') setMenu(false);
      });
      nav.addEventListener('focusout', function (event) {
        if (event.relatedTarget && !this.contains(event.relatedTarget)) setMenu(false);
      });
      html.classList.add('js-nav');
    }
    var footer = document.querySelector('footer .container');
    if (footer) footer.innerHTML = '<span>© ' + new Date().getFullYear() + ' Chang Wang <span class="footer-note">/ A personal orbit.</span></span><div class="footer-links"><a href="https://github.com/yokiYuzi" target="_blank" rel="noopener">GitHub ↗</a><a href="mailto:changw11@unlv.nevada.edu">Email ↗</a><a href="/guestbook/">Leave a note ↗</a></div>';
  }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
