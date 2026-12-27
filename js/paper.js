import { plates } from './paper-plates.js';

const figure = document.querySelector('.plate');
const draw = plates[figure.dataset.plate];
const drawing = figure.querySelector('#drawing');
const controls = figure.querySelector('.controls');
const slider = controls.querySelector('input');
const progress = controls.querySelector('.progress');
const toggle = controls.querySelector('button');
const lead = controls.querySelector('select');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const duration = 12000;
let position = slider.valueAsNumber;
let playing = false;
let frame;
let last;

function label() {
  toggle.textContent = reduce.matches ? 'Step' : playing ? 'Pause' : position >= 100 ? 'Replay' : 'Play';
  toggle.toggleAttribute('data-playing', playing);
}

function paint() {
  drawing.innerHTML = draw(position / 100, lead?.value);
  slider.value = Math.floor(position);
  slider.setAttribute('aria-valuetext', slider.value + '%');
  slider.style.setProperty('--progress', slider.value + '%');
  if (progress) progress.textContent = slider.value + '%';
}

function pause() {
  playing = false;
  cancelAnimationFrame(frame);
  label();
}

function tick(now) {
  if (now - last >= 1000 / 30) {
    position = Math.min(100, position + (now - last) * 100 / duration);
    last = now;
    paint();
    if (position >= 100) return pause();
  }
  frame = requestAnimationFrame(tick);
}

function play() {
  if (position >= 100) position = 0;
  playing = true;
  last = performance.now();
  paint();
  label();
  frame = requestAnimationFrame(tick);
}

toggle.addEventListener('click', () => {
  if (reduce.matches) {
    position = position >= 100 ? 0 : Math.min(100, position + 10);
    paint();
  } else if (playing) pause();
  else play();
});
slider.addEventListener('input', () => {
  position = slider.valueAsNumber;
  pause();
  paint();
});
lead?.addEventListener('change', paint);
reduce.addEventListener('change', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('beforeprint', pause);
controls.hidden = false;
paint();
label();

// Animate once when the drawing first enters the viewport. Leave it still after scrolling away.
let firstView = true;
new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return pause();
  if (firstView && !reduce.matches && !document.hidden) {
    position = 0;
    play();
  }
  firstView = false;
}).observe(figure);

for (const button of document.querySelectorAll('[data-copy]')) {
  const content = document.getElementById(button.dataset.copy);
  const status = document.querySelector('#citation [role=status]');
  const original = button.textContent;
  let timer;
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(content.textContent);
      button.textContent = 'Copied';
    } catch {
      window.getSelection().selectAllChildren(content);
      button.textContent = 'Selected · copy manually';
    }
    status.textContent = button.textContent;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = original;
      status.textContent = '';
    }, 2400);
  });
}
