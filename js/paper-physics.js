// Qualitative illustrations. t is playback progress, not a measured variable.
const blue = 'var(--pigment)';
const ink = 'var(--ink)';
const grey = 'var(--ink-2)';
const paper = 'var(--white)';
const { PI, sin, cos, hypot } = Math;
const tau = 2 * PI;

const round = n => Math.round(n * 10) / 10;
const xy = (x, y) => `${round(x)} ${round(y)}`;
const repeat = (count, draw) => Array.from({ length: count }, (_, i) => draw(i)).join('');
const curve = (samples, point) => 'M' + Array.from({ length: samples + 1 },
  (_, i) => xy(...point(i / samples))).join(' ');
const line = (d, color = ink, width = 1.5, opacity = 1, dash = '') =>
  `<path d="${d}" stroke="${color}" stroke-width="${width}" opacity="${opacity}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const ellipse = (x, y, rx, ry, color = ink, opacity = 1, width = 1) =>
  `<ellipse cx="${x}" cy="${y}" rx="${round(rx)}" ry="${round(ry)}" stroke="${color}" opacity="${opacity}" stroke-width="${width}"/>`;
const dot = (x, y, color = blue, r = 8) =>
  `<circle cx="${round(x)}" cy="${round(y)}" r="${r}" fill="${color}" stroke="${paper}" stroke-width="2.5"/>`;
const label = (x, y, value, color = grey, anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:${color}">${value}</text>`;
function arrow(x, y, dx, dy, color = ink, width = 2) {
  const length = hypot(dx, dy);
  if (length < 1) return '';
  const size = Math.min(length * .35, width * 4 + 4);
  const a = size * dx / length, b = size * dy / length;
  const end = xy(x + dx, y + dy);
  return line(`M${xy(x, y)}L${end}l${xy(-a + b / 2, -b - a / 2)}M${end}l${xy(-a - b / 2, -b + a / 2)}`, color, width);
}

function backscatter(t) {
  // An hourglass of constant relative beam radii and transverse sections.
  const radius = x => hypot(54, .48 * (x - 360));
  const phase = x => tau * (x / 228 - 2 * t);
  return label(360, 59, 'Focused laser pulse', ink)
    + line('M360 78V361', grey, 1, .45, '4 6')
    + repeat(17, i => {
      const x = 80 + i * 35;
      return ellipse(x, 224, radius(x) * .27, radius(x), ink, i === 8 ? .85 : .28);
    })
    + repeat(20, i => {
      const a = tau * i / 20;
      return line(curve(40, u => {
        const x = 80 + 560 * u;
        return [x + .27 * radius(x) * cos(a), 224 + radius(x) * sin(a)];
      }), ink, i % 5 ? 1 : 1.8, i % 5 ? .28 : .78);
    })
    + arrow(29, 224, 645, 0, grey, 1.5) + label(694, 231, 'z')
    + line(curve(144, u => [80 + u * 560, 224 - 34 * sin(phase(u * 560 + 80))]), blue, 3)
    + line('M80 397H640', grey, 1, .5, '3 6')
    + repeat(10, i => {
      const x = 108 + 56 * i;
      const dx = 49 * sin(phase(x));
      return arrow(x - dx / 2, 397, dx, 0, blue, 3);
    })
    + label(360, 451, 'Longitudinal component  A<tspan baseline-shift="sub" font-size="16">z</tspan>', blue);
}

function acceleration(t) {
  const position = a => [360 + 149 * sin(2 * a), 252 - 174 * sin(a)];
  const phase = tau * (1.5 * t + .125);
  const [x, y] = position(phase);
  const dy = 121 * sin(phase);
  return arrow(68, 252, 578, 0, grey, 1.5) + label(667, 259, 'z')
    + arrow(360, 450, 0, -417, grey, 1.5) + label(385, 44, 'x')
    + line('M171 78H549M171 426H549M211 65V439M509 65V439', grey, 1, .4, '3 6')
    + line(curve(200, u => position(tau * u)), ink, 2.5)
    + repeat(15, i => line(curve(5, u => position(phase - (i + u) * .062)), blue, 5, 1 - i / 16))
    + line(`M${xy(x, 252)}V${round(y)}`, blue, 1.5, .65, '4 5')
    + arrow(x, y, 0, dy, blue, 4) + dot(x, y, blue, 10)
    + label(360, 489, 'Transverse acceleration', blue);
}

function modulation(t) {
  // Project a rotating transverse field onto a tilted cylinder.
  const field = u => {
    const a = tau * (5 * u - 2 * t);
    return [-242 + 484 * u + 42 * cos(a), -132 * sin(a)];
  };
  const [x, y] = field(1);
  return label(55, 83, 'Circular polarization', ink, 'start')
    + '<g transform="translate(360 260) rotate(-21)">'
    + line('M-242 -132H242M-242 132H242', grey, 1, .6)
    + repeat(6, i => ellipse(round(-242 + i * 96.8), 0, 42, 132, ink, i === 5 ? .85 : .25, 1.5))
    + line('M-308 0H308', ink, 1.5, .68, '5 5')
    + repeat(100, i => {
      const u = i / 100;
      return line(`M${xy(-242 + 484 * u, 0)}L${xy(...field(u))}`, blue, 1.2, .43);
    })
    + line(curve(360, field), blue, 3.2)
    + arrow(242, 0, x - 242, y, blue, 4)
    + dot(242, 0, ink, 5) + dot(x, y)
    + '</g>' + arrow(440, 424, 174, -67, grey, 1.5)
    + label(630, 431, 'Propagation', grey, 'end');
}

function collimation(t) {
  // Two separate views, without assigning a frequency to any one ray.
  const ray = (a, distance) => [81 + distance * (503 + 53 * cos(a)), 190 + distance * 126 * sin(a)];
  return label(81, 78, 'Angular spread', ink, 'start')
    + line('M35 190H657', grey, 1, .65, '5 5')
    + repeat(5, i => {
      const d = (i + 1) / 5;
      return ellipse(round(81 + d * 503), 190, 53 * d, 126 * d, ink, i === 4 ? .95 : .35, 1.3);
    })
    + repeat(48, i => line(`M81 190L${xy(...ray(i * tau / 48, 1))}`, ink, 1, .35))
    + repeat(5, i => {
      const a = (t + i / 5) * tau;
      const [x, y] = ray(a, 1);
      return line(`M81 190L${xy(x, y)}`, blue, 2) + dot(x, y, blue, 6);
    })
    + dot(81, 190, ink)
    + line('M81 423H637', grey, 1)
    + repeat(5, i => {
      const x = 81 + (i + 1) * 105;
      const shifted = round(x - t * 29 * (i + 1));
      return line(`M${x} 423v-62`, grey, 1.5, .6, '4 5')
        + line(`M${shifted} 423v-62`, blue, 4);
    })
    + label(81, 473, 'Harmonics', blue, 'start')
    + arrow(316, 465, 159, 0, grey, 1.5) + label(637, 473, 'Frequency', grey, 'end');
}

function pulsePosition(t) {
  // The horizontal axis is position. Time advances down the page.
  const left = u => [214 + 116 * sin(PI * u ** 1.65) ** 2 - 70 * u ** 4, 133 + u * 276];
  const right = u => [464 + 117 * (1 - cos(PI * u)) / 2, 133 + u * 276];
  const y = round(left(t)[1]);
  const track = (path, color) => {
    const [x0, y0] = path(0);
    return line(curve(80, path), color, 2, .55, '4 5')
      + line(curve(80, u => path(t * u)), color, 3.5)
      + ellipse(x0, y0, 8, 8, color, 1, 2)
      + dot(...path(t), color, 10);
  };
  return label(214, 67, '−z', blue) + label(360, 67, 'Focus') + label(464, 67, '+z', ink)
    + arrow(99, 95, 535, 0, grey, 1.5)
    + line('M360 87V430', grey, 1.5, .75, '6 6')
    + line('M214 95V414M464 95V414', grey, 1.2, .45, '3 6')
    + arrow(57, 133, 0, 276, grey, 1.5) + label(57, 451, 'Time')
    + line(`M90 ${y}H638`, grey, 1, .6, '3 5')
    + track(left, blue) + track(right, ink)
    + label(144, 481, 'Reversal', blue) + label(581, 481, 'Forward', ink);
}

export const physics = {
  'magnetic-backscatter': backscatter,
  'electron-acceleration': acceleration,
  'gamma-modulation': modulation,
  'gamma-collimation': collimation,
  'pulse-position': pulsePosition
};
