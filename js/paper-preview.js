// Reuse the paper diagrams on wide screens. No automatic playback on the CV.
const wide = matchMedia('screen and (min-width: 1280px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const preview = document.querySelector('.paper-preview');
const titles = [...document.querySelectorAll('#publications .paper-title')];
const slider = preview.querySelector('input');
const image = preview.querySelector('svg');
const caption = preview.querySelector('a');
let current;
let timer;

async function enable() {
  if (!wide.matches || current) return;
  const { plates, still } = await import('./paper-plates.js');
  function paint() {
    const value = slider.valueAsNumber;
    slider.style.setProperty('--progress', value + '%');
    slider.setAttribute('aria-valuetext', value + '%');
    image.innerHTML = plates[current.pathname.split('/').at(-2)](value / 100);
  }
  function show(link) {
    clearTimeout(timer);
    if (current === link) return;
    current?.removeAttribute('data-preview');
    current = link;
    link.setAttribute('data-preview', '');
    preview.dataset.family = link.closest('li').dataset.family;
    caption.href = link.href;
    caption.textContent = link.dataset.topic + ' →';
    slider.setAttribute('aria-label', 'Preview progress for ' + link.textContent);
    slider.value = still(link.pathname.split('/').at(-2)) * 100;
    paint();
    if (!reduced.matches) image.animate([{ opacity: .2 }, { opacity: 1 }], 150);
  }
  for (const link of titles) {
    link.addEventListener('mouseenter', () => { timer = setTimeout(() => show(link), 120); });
    link.addEventListener('mouseleave', () => clearTimeout(timer));
    link.addEventListener('focus', () => show(link));
    link.addEventListener('keydown', event => {
      if (!wide.matches || event.key !== 'ArrowRight' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      show(link);
      slider.focus();
    });
  }
  slider.addEventListener('keydown', event => {
    if (event.key === 'Escape') current.focus();
  });
  function describeShortcut() {
    for (const link of titles) {
      if (wide.matches) link.setAttribute('aria-describedby', 'preview-help');
      else link.removeAttribute('aria-describedby');
    }
  }
  wide.addEventListener('change', describeShortcut);
  describeShortcut();
  slider.addEventListener('input', paint);
  // Focus or hover may already be on a paper when the diagram module finishes loading.
  show(titles.find(link => link === document.activeElement)
    ?? titles.find(link => link.matches(':hover')) ?? titles[0]);
  preview.hidden = false;
}
wide.addEventListener('change', enable);
enable();
