// Shared by the static build and the timeline. These drawings are schematic.
// All geometry is a function of playback position so a frame can be revisited.
import { physics } from './paper-physics.js';

const { sin, cos, PI, exp } = Math;
const tau = 2 * PI;
const color = 'var(--pigment)';
const ink = 'var(--ink)';
const grey = 'var(--ink-2)';
const white = 'var(--white)';
const round = x => Math.round(x * 10) / 10;
const xy = (x, y) => round(x) + ' ' + round(y);
const layer = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
const path = (d, stroke = ink, width = 1, opacity = 1, dash = '') =>
  '<path d="' + d + '" stroke="' + stroke + '" stroke-width="' + width + '" opacity="' + opacity +
  (dash ? '" stroke-dasharray="' + dash : '') + '"/>';
const dot = (x, y, r, fill = color) =>
  '<circle cx="' + round(x) + '" cy="' + round(y) + '" r="' + r + '" fill="' + fill + '"/>';
const text = (x, y, label, fill = grey) =>
  '<text x="' + x + '" y="' + y + '" text-anchor="middle" style="fill:' + fill + '">' + label + '</text>';

// FHNet-SDE: six registration points with a fan of earlier curves per pair.
// The oscillations are illustrative, not a fitted model of a patient.
export const leadNames = ['A1', 'A2', 'A3', 'A4', 'A5', 'Ch'];
const leads = [[126, 186], [335, 64], [565, 127], [607, 325], [404, 453], [157, 386]];
function relations(t, focus = 'all') {
  let guides = '', trails = '', strings = '', marks = '';
  leads.forEach(([x, y], i) => {
    const name = leadNames[i];
    for (let j = i + 1; j < leads.length; j++) {
      const [u, v] = leads[j];
      const phase = i * 6 + j;
      const active = focus === 'all' || focus === name || focus === leadNames[j];
      const bow = s => .28 * sin(tau * s + phase * 1.7) + .15 * cos(3 * tau * s + phase);
      const curve = b => 'M' + xy(x, y) + 'Q' + xy((x + u) / 2 - (v - y) * b, (y + v) / 2 + (u - x) * b) + ' ' + xy(u, v);
      guides += 'M' + xy(x,y) + 'L' + xy(u,v);
      if (active) {
        trails += path(layer(11, k => curve(bow(t - .008 * (k + 1)))), color, .85, .28);
      }
      strings += path(curve(bow(t)), color, 1.8 + 5 * Math.abs(bow(t)), active ? 1 : .09);
    }
    const dx = x - 360, dy = y - 260;
    marks += dot(x,y,12,white) + dot(x,y,9,focus === name ? color : ink) + dot(x,y,3,white)
      + text(round(x + 36 * dx / 220), round(y + 37 * dy / 200 + 7), name, focus === name ? color : ink);
  });
  return path(guides, grey, 1.3, .42, '2 6') + trails + strings + marks;
}

// A synthetic pulse made from smooth lobes. No clinical recording is used.
function beat(x) {
  const u = (x + 1500) % 120 - 60;
  const lobe = (mu, sigma) => exp(-.5 * ((u - mu) / sigma) ** 2);
  return .12 * lobe(-22, 5) - .15 * lobe(-6, 2) + lobe(0, 2.2) - .28 * lobe(6, 2.2) + .27 * lobe(28, 8);
}
function trace(wave, start = 60, end = 660) {
  return 'M' + layer(Math.ceil(end - start) + 1, i => {
    const x = Math.min(end, start + i);
    return xy(x, wave(x)) + ' ';
  });
}
function reconstruction(t) {
  const center = 222 + 363 * t;
  const lower = x => 389 - 66 * beat(x);
  let signals = '', arcs = '';
  for (const [i, y] of [111, 221].entries()) {
    const channel = x => y - 42 * beat(x - 3 * i) + (i ? 1 : -1) * 26 * beat(x * .62 + 36) + 4 * sin(.25 * x + i);
    signals += text(76, y - 65, 'Lead ' + (i + 1)) + path(trace(channel), ink, 1.75);
    // Follow a moving window across the two input leads.
    for (let j = -4; j <= 4; j++) {
      const x = center + j * 38;
      if (x < 60 || x > 660) continue;
      const dx = j * 9 + 9 * i;
      arcs += path('M' + xy(x, channel(x)) + 'Q' + xy(x + (i ? 80 : -80), 270) +
        ' ' + xy(center + dx, lower(center + dx)), color, 1.35, .55 - .08 * Math.abs(j));
      signals += dot(x, channel(x), 3.5);
    }
  }
  return arcs + signals + text(122, 309, 'Reconstruction')
    + path(trace(lower), color, 3.3)
    + path('M' + xy(center, 297) + 'v130', grey, 1, .7, '4 5') + dot(center, lower(center), 7)
    + layer(5, k => path('M' + (120 + k * 120) + ' 446v18', color, 3));
}

function fusion(t) {
  const split = x => Math.max(0, Math.min(1, (x - 198) / 255));
  const strand = (x, level) => {
    const a = split(x);
    const s = a * a * (3 - 2 * a);
    return 260 + 109 * level * s - 63 * (1 - s * (level > 0)) * beat(.63 * x + 23)
      - 40 * (1 - s * (level < 0)) * beat(x);
  };
  const x = 162 + t * 396;
  return text(110, 148, 'Mixed ECG') + text(581, 66, 'Maternal') + text(584, 434, 'Fetal', color)
    + path(layer(11, i => trace(u => strand(u, (i - 5) / 5), 190, 425)), grey, 1, .18)
    + path(trace(u => strand(u, -1)), ink, 2.4)
    + path(trace(u => strand(u, 1), 214, 660), color, 3)
    + layer(3, k => {
      const w = [30, 84, 153][k];
      return path('M' + xy(x - w, 446 + k * 19) + 'v10h' + 2 * w + 'v-10', color, 1.8)
        + path('M' + xy(x - w, 105) + 'v338M' + xy(x + w, 105) + 'v338', color, 1, .35, '4 6');
    }) + dot(x, strand(x, -1), 6, ink) + dot(x, strand(x, 1), 6);
}

// The two o's and the passage between them form the fictional word "ollo".
function coinage(t) {
  function ease(a, b) {
    const s = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return s * s * (3 - 2 * s);
  }
  const coin = ease(0, .36), share = ease(.32, .67), adopt = ease(.64, 1);
  const bundle = (x, l, loose, opacity) => '<g opacity="' + opacity + '">' + layer(24, i => {
    const offset = (i - 11.5) * (.62 + 3.1 * loose);
    const r = round(74 + offset);
    return '<circle cx="' + x + '" cy="257" r="' + r + '" stroke="' + color + '" stroke-width="' +
      (1.3 - loose * .45) + '"/>' + path('M' + xy(l + offset * .55, 111) + 'V331', color, 1.25);
  }) + '</g>';
  const bridge = layer(24, i => {
    const spread = (i - 11.5) * 3.25 * (1 - adopt);
    const y = 257 + spread;
    return path('M' + xy(266, y) + 'C342 ' + round(y) + ' 308 257 360 257S378 ' + round(y) + ' ' + xy(454, y),
      color, .8, .22 + .48 * share);
  });
  return bridge + bundle(200, 332, 1 - coin, 1) + bundle(520, 388, 1 - adopt, .15 + .85 * share)
    + text(360, 426, 'a narrow passage between two circles', ink);
}

function saddle(t) {
  // Rotated hyperbolas suggest contours of a saddle objective.
  const point = (a, r) => [360 + r * cos(a), 260 + .76 * r * sin(a)];
  const peers = Array.from({length:5}, (_, i) => point(tau * i / 5 - PI / 2 + t * .4, 249 - 115 * t));
  let grid = '', links = '', messages = '', nodes = '';
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const r = 27 + 22 * i;
      grid += 'M' + layer(81, k => {
        const u = 4 * (k - 40);
        return xy(sign * Math.hypot(r, u), u) + ' ';
      });
    }
  }
  peers.forEach(([x,y], i) => {
    const [u,v] = peers[(i + 1) % 5];
    links += 'M' + xy(x,y) + 'L' + xy(u,v);
    const s = (t * 2 + i * .2) % 1;
    messages += layer(24, k => {
      const [a,b] = point(k * 2.4 + i + t, 4 * Math.sqrt(k));
      return dot(x + (u - x) * s + a - 360, y + (v - y) * s + b - 260, 2.4);
    });
    nodes += dot(x,y,16,white) + dot(x,y,12,ink) + dot(x,y,5,white);
  });
  return '<g transform="translate(360 260) scale(1 .76) rotate(24)" opacity=".26">'
    + path(grid) + '<g transform="rotate(90)">' + path(grid) + '</g></g>'
    + path('M350 260h20M360 250v20',ink,2.2) + path(links, color, 2, .88)
    + messages + nodes;
}

export const still = slug => slug === 'cogent' ? .5 : .65;

export const plates = {
  'fhnet-sde': relations,
  'fetal-ecg-reconstruction': reconstruction,
  cogent: coinage,
  fhnet: fusion,
  dpmixsgd: saddle,
  ...physics
};
