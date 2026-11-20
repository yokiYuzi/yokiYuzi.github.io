/* Enhance the homepage's poster after the live stage has produced its first frame. */
import { mountJadeVeil } from './jade-veil.js';

const SEAL_TEXT = '格物致知'; // 1, 2 or 4 characters, read right column first
const root = document.documentElement;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const sections = [...document.querySelectorAll('main > .cw-jade, main > .home-section')];
const canvas = document.getElementById('veil');

const rail = document.createElement('nav');
rail.className = 'veil-rail';
rail.setAttribute('aria-label', 'Sections');
rail.innerHTML = '<i aria-hidden="true"></i>';
const lastIndex = sections.length - 1;
const dots = sections.map((section, i) => {
  const link = document.createElement('a');
  link.href = '#' + section.id;
  link.style.top = (i / lastIndex * 100) + '%';
  link.setAttribute('aria-label', section.querySelector('h1,h2').textContent.trim());
  rail.appendChild(link);
  return link;
});

let veil;
let seal;
let activeIndex = -1;
let stampTimer;

try {
  veil = mountJadeVeil({
    canvas,
    sections,
    night: root.classList.contains('veil-night'),
    onFirstFrame() { root.classList.add('veil-on'); },
    onContextLost() { root.classList.remove('veil-on'); },
    onProgress(_, position) {
      const progress = Math.min(1, position / lastIndex);
      rail.style.setProperty('--p', progress.toFixed(4));
      const index = Math.min(lastIndex, Math.round(position));
      if (activeIndex !== index) {
        dots[activeIndex]?.removeAttribute('aria-current');
        dots[index].setAttribute('aria-current', 'location');
        activeIndex = index;
      }
      if (!seal) return;

      const threshold = sections.length - 0.5;
      if (position > threshold) {
        if (seal.stamp()) {
          rail.classList.add('veil-sealed');
          stampTimer = setTimeout(() => veil.pulse(...seal.centre(), 1.8), motion.matches ? 0 : 320);
        }
      } else if (position < threshold - 0.3) {
        clearTimeout(stampTimer);
        seal.lift();
        rail.classList.remove('veil-sealed');
      }
    },
  });
} catch (error) {
  console.warn('Jade Veil did not start:', error);
}

if (veil) {
  document.body.appendChild(rail);
  document.addEventListener('jade:theme', (event) => veil.setNight(event.detail.night, motion.matches));
  window.__veil = veil;

  const slot = document.querySelector('.veil-seal-slot');
  import('./jade-seal.js')
    .then(({ createSeal }) => createSeal({ text: SEAL_TEXT, mount: slot }))
    .then((result) => { seal = result; })
    .catch(() => { /* The decorative seal is optional. */ });
}
