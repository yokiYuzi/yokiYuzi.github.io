import { plates } from './paper-plates.js';
import { attributionSource } from './paper-attribution.js';

const figure = document.querySelector('.plate');
const draw = plates[figure.dataset.plate];
const drawing = figure.querySelector('#drawing');
const controls = figure.querySelector('.controls');
const slider = controls.querySelector('input');
const progress = controls.querySelector('.progress');
const toggle = controls.querySelector('button');
const lead = controls.querySelector('select');
const taskSwitch = figure.querySelector('.task-switch');
const max = Number(slider.max);
// The attribution table has eight discrete intervals, each shown for the same duration.
const end = taskSwitch ? max + 1 : max;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const duration = 12000;
let position = slider.valueAsNumber;
let playing = false;
let frame;
let last;

function label() {
  toggle.textContent = reduce.matches ? 'Step' : playing ? 'Pause' : position >= max ? 'Replay' : 'Play';
  toggle.toggleAttribute('data-playing', playing);
}

function paint() {
  const value = Math.min(max, Math.floor(position));
  const task = taskSwitch?.querySelector(':checked').value;
  drawing.innerHTML = draw(position / end, task ?? lead?.value);
  slider.value = value;
  const percent = Math.round(value * 100 / max) + '%';
  slider.setAttribute('aria-valuetext', taskSwitch ? drawing.querySelector('desc').textContent : percent);
  slider.style.setProperty('--progress', percent);
  if (progress) progress.textContent = taskSwitch ? `${value + 1} / ${end}` : percent;
}

function pause() {
  playing = false;
  cancelAnimationFrame(frame);
  label();
}

function tick(now) {
  if (now - last >= 1000 / 30) {
    position = Math.min(end, position + (now - last) * end / duration);
    last = now;
    if (!taskSwitch || Math.floor(position) !== slider.valueAsNumber) paint();
    if (position >= end) return pause();
  }
  frame = requestAnimationFrame(tick);
}

function play() {
  if (position >= max) position = 0;
  playing = true;
  last = performance.now();
  paint();
  label();
  frame = requestAnimationFrame(tick);
}

toggle.addEventListener('click', () => {
  if (reduce.matches) {
    position = position >= max ? 0 : Math.min(max, position + (taskSwitch ? 1 : 10));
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
if (taskSwitch) {
  const updateSource = () => {
    figure.querySelector('#caption strong').textContent = attributionSource(taskSwitch.querySelector(':checked').value);
  };
  taskSwitch.hidden = false;
  updateSource();
  taskSwitch.addEventListener('change', () => {
    pause();
    updateSource();
    paint();
  });
}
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
