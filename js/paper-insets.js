// Small, qualitative comparisons for the results tables. The marks have no numerical scale.
const ink = 'var(--ink)';
const blue = 'var(--pigment)';
const path = (d, color = ink, width = 1, opacity = 1) =>
  `<path d="${d}" stroke="${color}" stroke-width="${width}" opacity="${opacity}"/>`;
const text = (x, y, label, color = ink) =>
  `<text x="${x}" y="${y}" fill="${color}" text-anchor="middle">${label}</text>`;
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${ink}"/>`;
const repeat = (count, mark) => Array.from({ length: count }, (_, i) => mark(i)).join('');
const group = (transform, content) => `<g transform="${transform}">${content}</g>`;
const arrow = (x, y, length, angle = 0, color = blue) => group(`translate(${x} ${y}) rotate(${angle})`,
  path(`M0 0H${length}l-6 -4m6 4l-6 4`, color, 2));

function pair(left, right, a, b, transition = false) {
  return left + group('translate(170 0)', right)
    + (transition ? arrow(150, 47, 20, 0, ink) : path('M160 12V82', ink, 1, .18))
    + text(75, 109, a) + text(245, 109, b);
}

function potential() {
  const az = 'A<tspan dy="3" font-size="10">z</tspan><tspan dy="-3"> </tspan>';
  const beam = path('M15 24Q75 54 135 24M15 86Q75 56 135 86', ink, 1, .36)
    + path('M10 55H132', ink, 1, .35) + text(140, 59, 'z')
    + arrow(49, 55, 40, -90, ink);
  const component = '<g stroke-dasharray="2 4">' + path('M49 15H106V55', ink, 1, .55) + '</g>'
    + path('M49 55L106 15', blue, 1.2, .65) + arrow(49, 55, 57);
  return pair(beam + dot(49, 55), beam + component + dot(49, 55), az + 'omitted', az + 'included');
}

function angularPattern() {
  const axis = path('M16 47H135M113 8A105 105 0 0 1 113 86', ink, 1, .28);
  const fan = (start, step, opacity) => repeat(13, i =>
    group(`rotate(${start + i * step} 16 47)`, path('M16 47H121', blue, 1.4, opacity)));
  return pair(axis + fan(-18, 3, .78) + dot(16, 47),
    axis + fan(-15, .8, .86) + fan(6, .8, .36) + dot(16, 47),
    'One branch', 'Two branches', true);
}

function cones() {
  const cone = r => path('M15 47H139', ink, 1, .32)
    + repeat(15, i => path(`M15 47L120 ${47 + r * (i - 7) / 7}`, blue, 1, .4))
    + repeat(4, i => {
      const f = (i + 1) / 4;
      return `<ellipse cx="${15 + 105 * f}" cy="47" rx="${r * f * .35}" ry="${r * f}"
        stroke="${blue}" opacity="${i === 3 ? 1 : .38}"/>`;
    })
    + path(`M120 ${47 - r}L15 47L120 ${47 + r}`, blue, 1.4) + dot(15, 47);
  return pair(cone(13), cone(37), 'Narrow cone', 'Wide cone');
}

function harmonics() {
  const axis = path('M11 81H139l-5 -3m5 3l-5 3', ink, 1, .7);
  const lines = repeat(5, i => path(`M${25 + 24 * i} 18V79`, blue, 2));
  const band = repeat(12, i =>
    `<rect x="${16 + 2 * i}" y="17" width="${116 - 4 * i}" height="63" fill="${blue}" opacity=".13"/>`);
  return pair(lines + axis, band + axis, 'Discrete lines', 'Continuous band', true);
}

function startingPoints() {
  // Dots mark starting positions. Arrows show final directions, not displacements.
  return path('M9 54H311', ink, 1, .3)
    + '<g stroke-dasharray="2 4">' + path('M160 25V82', ink, 1, .5) + '</g>'
    + text(160, 16, 'Focus') + text(16, 38, '−z') + text(304, 38, '+z')
    + arrow(69, 54, 48, 180) + arrow(160, 54, 48) + arrow(251, 54, 48)
    + dot(69, 54) + dot(160, 54) + dot(251, 54)
    + text(69, 106, 'z₀ &lt; 0') + text(160, 106, 'z₀ = 0') + text(251, 106, 'z₀ &gt; 0');
}

const drawings = new Map([
  ['magnetic-backscatter', potential],
  ['electron-acceleration', angularPattern],
  ['gamma-modulation', cones],
  ['gamma-collimation', harmonics],
  ['pulse-position', startingPoints]
]);

export function physicsInset(slug) {
  const draw = drawings.get(slug);
  if (!draw) return '';
  return `<svg viewBox="0 0 320 120" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"
    fill="none" stroke-linecap="round" stroke-linejoin="round" font-size="13" font-weight="500">${draw()}</svg>`;
}
