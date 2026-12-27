// FHNet manuscript, Tables X and IV. Each column is independently max-normalized.
// These example scores are distinct from the unit-sum shares used to compute RAB.
export const tasks = {
  detection: {
    label: 'Rhythm detection', table: 'X', interval: 0.5,
    rows: [
      [1, .9943, 1, 1, 1, .9506, .9786, 1],
      [.0900, .0868, .0814, .0869, .0872, .0844, .0967, .1111],
      [.1974, .1807, .1570, .1667, .2007, .1792, .1613, .2078],
      [.2626, .2604, .2557, .2441, .2382, .2718, .2622, .2672],
      [.9488, 1, .9391, .9408, .9855, 1, 1, .9786],
      [.5868, .4196, .4008, .4072, .4697, .3608, .4126, .5047]
    ]
  },
  reconstruction: {
    label: 'Reconstruction', table: 'IV', interval: 0.25,
    rows: [
      [1, .6111, .6486, .6879, .4800, .5435, 1, .3198],
      [.9678, .9886, 1, 1, 1, 1, .7206, 1],
      [.5737, 1, .8386, .6715, .6270, .9203, .7426, .6199],
      [.3567, .6079, .7907, .5721, .4391, .7266, .4136, .4427]
    ]
  }
};

export function attributionSource(task = 'detection') {
  const { label, table, rows, interval } = tasks[task];
  return `${label} · Table ${table} · ${rows.length} leads over ${interval * 8} s`;
}

const accent = 'var(--pigment)';
const muted = 'var(--ink-2)';
const ink = 'var(--ink)';
const label = (x, y, text, color = muted, anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:${color}">${text}</text>`;

// Show only the eight reported intervals. No interpolation of attribution values.
export function attribution(t, task = 'detection') {
  const { label: name, interval, rows } = tasks[task];
  const column = Math.min(7, Math.floor(t * 8));
  const time = `${(column * interval).toFixed(2)}–${((column + 1) * interval).toFixed(2)} s`;
  const first = rows.findIndex(row => row[column] === 1) + 1;
  const summary = `${name}, ${time}, lead ${first} ranks first`;
  let svg = `<desc id="interval-summary">${summary}. ${rows.map((row,i) => `L${i+1} ${row[column].toFixed(4)}`).join(', ')}</desc>`
    + label(20, 42, time, ink, 'start') + label(338, 42, `L${first} ranks first`, accent)
    + label(650, 42, 'IG score')
    + `<rect x="${90 + column * 62}" y="65" width="62" height="360" rx="14" fill="${accent}" opacity=".1"/>`
    + `<path d="M90 442H586" stroke="${muted}" stroke-opacity=".55" stroke-width="1.5"/>`;
  rows.forEach((row, i) => {
    const y = 65 + (i + .5) * 360 / rows.length;
    const color = first === i + 1 ? accent : ink;
    svg += label(44, y + 8, 'L' + (i + 1), color) + label(650, y + 8, row[column].toFixed(4), color);
    row.forEach((score, j) => {
      const x = 121 + 62 * j;
      const top = score === 1;
      const radius = (Math.sqrt(score) * 19).toFixed(2);
      svg += `<circle cx="${x}" cy="${y}" r="${radius}" fill="${top ? accent : muted}" opacity="${top ? 1 : j === column ? .86 : .43}"/>`;
      if (top) svg += `<circle cx="${x}" cy="${y}" r="24" stroke="${accent}" stroke-width="2.2"/>`;
    });
  });
  for (let i = 0; i <= 4; i++) {
    const x = 90 + i * 124;
    svg += `<path d="M${x} 442v10" stroke="${muted}" stroke-width="1.5"/>` + label(x, 488, (2 * i * interval) + ' s');
  }
  return svg;
}
