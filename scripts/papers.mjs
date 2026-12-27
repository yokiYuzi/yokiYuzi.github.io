// Render the CV entries into complete, crawlable pages at build time.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { attributionSource, tasks } from '../js/paper-attribution.js';
import { physicsInset } from '../js/paper-insets.js';
import { leadNames, plates, still } from '../js/paper-plates.js';

const [root, output] = process.argv.slice(2);
const read = path => readFileSync(path, 'utf8');
const notes = JSON.parse(read(join(root, 'content/papers.json')));
const shell = new JSDOM(read(join(root, 'resume/index.html')));
const { document } = shell.window;
const pad = n => String(n).padStart(2, '0');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

// Keep the authors, title, DOI, order and verbatim citation in one place.
const papers = [...document.querySelectorAll('#publications ol > li')].map(row => {
  const link = row.querySelector('a.paper-title');
  const route = link.getAttribute('href');
  const slug = /^\/resume\/papers\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/.exec(route)?.[1];
  if (!slug || !notes[slug] || !plates[slug]) throw Error('Missing paper or figure for ' + route);
  const doi = row.querySelector('a[href^="https://doi.org/"]')?.textContent;
  if (!!doi !== !!notes[slug].year || (!doi && !notes[slug].status)) throw Error('Check publication status for ' + slug);
  link.dataset.topic = notes[slug].question;
  return {
    ...notes[slug], slug, route, doi, family: row.dataset.family,
    title: link.textContent, authors: row.querySelector('.authors').textContent.split(/, (?:and )?/),
    source: row.querySelector('em').textContent, citation: row.textContent
  };
});
if (new Set(papers.map(p => p.slug)).size !== papers.length || papers.length !== Object.keys(notes).length) {
  throw Error('CV entries and content/papers.json must match one to one.');
}

function bibtex(p) {
  const type = p.volume ? 'article' : 'inproceedings';
  const fields = {
    author: p.authors.join(' and '),
    title: '{' + p.title.replaceAll('γ', '$\\gamma$') + '}',
    [p.volume ? 'journal' : 'booktitle']: p.source,
    year: p.year, volume: p.volume, number: p.number,
    pages: p.pages.replace('–', '--'), doi: p.doi
  };
  const lines = Object.entries(fields).filter(([,v]) => v).map(([k,v]) => `  ${k} = {${v}}`);
  return `@${type}{${p.slug}-${p.year},\n${lines.join(',\n')}\n}`;
}

function source(entry) {
  const title = escape(entry.source);
  if (!entry.url) return `<p class="evidence-source">${title}</p>`;
  if (new URL(entry.url).protocol !== 'https:') throw Error('Expected an HTTPS paper source');
  return `<p class="evidence-source"><a href="${escape(entry.url)}">${title} <span aria-hidden="true">↗</span></a></p>`;
}

function evidenceView(p, id = 'evidence') {
  const e = p[id];
  const guideId = id === 'evidence' ? 'reading-guide' : id + '-guide';
  if (!e.rows.length || e.rows.some(row => row.length !== e.columns.length)) {
    throw Error('Incomplete comparison for ' + p.slug);
  }
  const spotlight = e.metric
    ? `<p class="result-number">${escape(e.metric)}</p><p class="result-caption">${escape(e.label)}</p>`
    : `<figure class="result-sketch">${physicsInset(p.slug)}<figcaption>Qualitative illustration</figcaption></figure>`;
  return `<section class="paper-section" id="${id}" aria-labelledby="${id}-title">
        <div class="result-lead">
          <p class="section-label">${escape(e.kind)}</p>
          ${spotlight}
        </div>
        <div class="section-text">
          <h2 id="${id}-title">${escape(e.title)}</h2>
          <table class="comparison${e.metric ? ' numeric' : ''}" aria-labelledby="${id}-title" aria-describedby="${guideId}">
            <thead><tr>${e.columns.map(s => `<th scope="col">${escape(s)}</th>`).join('')}</tr></thead>
            <tbody>${e.rows.map(([key,...values], i) => `
              <tr${i === e.focus ? ' class="featured"' : ''}>
                <th scope="row">${escape(key)}</th>${values.map(s => `<td>${escape(s)}</td>`).join('')}
              </tr>`).join('')}
            </tbody>
          </table>
          <p class="reading-guide" id="${guideId}">${escape(e.guide)}</p>
          <p class="study-note">${escape(e.note)}</p>
          ${source(e)}
        </div>
      </section>`;
}

function algorithmView(algorithm) {
  if (!algorithm) return '';
  return `<section class="paper-section algorithm" id="algorithm" aria-labelledby="algorithm-title">
        <div>
          <p class="section-label">Pseudocode</p>
          <h2 id="algorithm-title">${escape(algorithm.title)}</h2>
          <p class="study-note">Each mix takes a weighted average with neighbors. Initialization, estimation details and noise calibration are omitted.</p>
        </div>
        <div class="section-text">
          <ol>${algorithm.steps.map(([step,note]) => `
            <li><code>${escape(step)}</code><span>${escape(note)}</span></li>`).join('')}
          </ol>
          ${source(algorithm)}
        </div>
      </section>`;
}

function paperView(p, i) {
  const prev = papers[(i + papers.length - 1) % papers.length];
  const next = papers[(i + 1) % papers.length];
  const authors = p.authors.map(a => a === 'C. Wang' ? '<strong>Chang Wang</strong>' : escape(a)).join(', ');
  const label = p.status || (p.title.startsWith('Comment on') ? 'Comment' : p.volume ? 'Journal article' : 'Conference paper');
  const frame = still(p.slug);
  const hasTasks = p.slug === 'fetal-ecg-reconstruction';
  const arrow = '<span aria-hidden="true">↗</span>';
  return `
    <nav class="paper-nav" aria-label="Publications">
      <a class="back-link" href="/resume/#publications">Publications</a>
      <div>
        <a class="icon-button" href="${prev.route}" rel="prev" aria-label="Previous paper, ${escape(prev.topic)}"><svg class="icon" aria-hidden="true"><use href="#i-chevron-left"/></svg></a>
        <span>${pad(i + 1)} / ${pad(papers.length)}</span>
        <a class="icon-button" href="${next.route}" rel="next" aria-label="Next paper, ${escape(next.topic)}"><svg class="icon" aria-hidden="true"><use href="#i-chevron-right"/></svg></a>
      </div>
    </nav>
    <article>
      <div class="opening">
        <header class="paper-heading">
          <p class="paper-venue"><span class="paper-status">${escape(label)}</span> <span>${escape(p.venue)}</span></p>
          <p id="paper-question">${escape(p.question)}</p>
        </header>
        <p class="paper-stakes">${escape(p.stakes)}</p>
        <figure class="plate" data-plate="${p.slug}">
          ${hasTasks ? `<div role="group" class="task-switch" aria-label="FHNet task" hidden>
            ${Object.entries(tasks).map(([key, task]) => `<label>
              <input type="radio" name="task" value="${key}" aria-controls="diagram"${key === 'detection' ? ' checked' : ''}>
              <span>${escape(task.label)}</span>
            </label>`).join('')}
          </div>` : ''}
          <svg id="diagram" viewBox="0 0 720 520" fill="none" role="img" aria-labelledby="figure-title" aria-describedby="${hasTasks ? 'interval-summary ' : ''}caption">
            <title id="figure-title">${escape(p.topic)}</title>
            <g id="drawing">${plates[p.slug](frame)}</g>
          </svg>
          <div class="controls" hidden>
            <button type="button" aria-controls="diagram">Play</button>
            <input class="scrubber" aria-label="${hasTasks ? 'ECG time interval' : 'Illustration progress'}" aria-controls="diagram" type="range" min="0" max="${hasTasks ? 7 : 100}" step="1" value="${hasTasks ? Math.floor(frame * 8) : frame * 100}">
            ${p.slug === 'fhnet-sde' ? `<label>Lead <select aria-controls="diagram">
              <option value="all">All</option>${leadNames.map(c => `<option>${c}</option>`).join('')}
            </select></label>` : '<span class="progress" aria-hidden="true"></span>'}
          </div>
          <figcaption id="caption"><strong>${hasTasks ? escape(attributionSource()) : 'Schematic'}</strong> · ${escape(p.caption)}</figcaption>
        </figure>
        <div class="paper-meta">
          <h1>${escape(p.title)}</h1>
          <p class="byline">${authors}</p>
          <div class="paper-links">
            <a href="#evidence">${p.cohort ? 'Noise test' : 'Results'} ↓</a>
            ${p.cohort ? '<a href="#cohort">Recordings ↓</a>' : ''}
            ${p.algorithm ? '<a href="#algorithm">Algorithm ↓</a>' : ''}
            ${p.doi ? `<a href="https://doi.org/${escape(p.doi)}">Read paper ${arrow}</a>` : ''}
            ${p.preprint ? `<a href="https://arxiv.org/abs/${escape(p.preprint)}">Preprint ${arrow}</a>` : ''}
            <a href="#citation">${p.doi ? 'Cite' : 'Reference'} ↓</a>
          </div>
        </div>
      </div>
      <section class="paper-section" id="overview" aria-labelledby="contribution-title">
        <div>
          <p class="section-label">Our contribution</p>
          <h2 id="contribution-title">${escape(p.claim)}</h2>
        </div>
        <div class="section-text"><p>${escape(p.summary)}</p></div>
      </section>
      ${algorithmView(p.algorithm)}
      ${evidenceView(p)}
      ${p.cohort ? evidenceView(p, 'cohort') : ''}
      <section class="paper-section" id="takeaway">
        <h2 class="section-label">Takeaway</h2>
        <p>${escape(p.conclusion)}</p>
      </section>
      <section class="paper-section" id="citation">
        <h2 class="section-label">${p.doi ? 'Citation' : 'Reference'}</h2>
        <div class="section-text">
          <p id="reference">${escape(p.citation)}</p>
          <button type="button" class="copy" data-copy="reference" hidden>Copy reference</button>
          ${p.doi ? `<details><summary>BibTeX</summary>
            <pre id="bibtex">${escape(bibtex(p))}</pre>
            <button type="button" class="copy" data-copy="bibtex" hidden>Copy BibTeX</button>
          </details>` : ''}
          <span class="visually-hidden" role="status"></span>
        </div>
      </section>
    </article>
    <nav class="paper-turn" aria-label="More publications">
      <a href="${prev.route}"><span>← Previous</span>${escape(prev.topic)}</a>
      <a href="${next.route}"><span>Next →</span>${escape(next.topic)}</a>
    </nav>`;
}

document.querySelector('#publications').insertAdjacentHTML('beforeend', `
  <figure class="paper-preview" hidden>
    <svg viewBox="0 0 720 520" fill="none" aria-hidden="true"></svg>
    <input class="scrubber" aria-label="Preview progress" type="range" min="0" max="100">
    <figcaption><a></a></figcaption>
    <p id="preview-help">Press → on a title to adjust its preview. Press Esc to return to the title.</p>
  </figure>
  <script type="module" src="/js/paper-preview.js"></script>`);
writeFileSync(join(output, 'resume/index.html'), shell.serialize());

document.body.className = 'page page--paper';
document.querySelectorAll('[aria-current="page"]').forEach(link => link.setAttribute('aria-current', 'location'));
document.head.insertAdjacentHTML('beforeend', '<link rel="canonical">');
document.body.insertAdjacentHTML('beforeend', '<script type="module" src="/js/paper.js"></script>');
const site = 'https://yokiyuzi.github.io';
const sitemap = join(output, 'sitemap.xml');
const xml = new JSDOM(read(sitemap), { contentType: 'text/xml' });
const urls = xml.window.document.documentElement;
for (const [i,p] of papers.entries()) {
  document.body.dataset.family = p.family;
  document.title = p.title + ' | Chang Wang';
  document.querySelector('meta[name="description"]').content = p.question + ' ' + p.conclusion;
  document.querySelector('[rel="canonical"]').href = site + p.route;
  document.querySelectorAll('meta[name^="citation_"]').forEach(meta => meta.remove());
  if (p.doi) {
    const fields = [['title', p.title], ...p.authors.map(a => ['author', a]),
      ['publication_date', p.year], ['doi', p.doi], [p.volume ? 'journal_title' : 'conference_title', p.source]];
    for (const [field, value] of fields) {
      const meta = document.createElement('meta');
      meta.name = 'citation_' + field;
      meta.content = value;
      document.head.append(meta);
    }
  }
  document.querySelector('main').innerHTML = paperView(p, i);
  const dir = join(output, 'resume/papers', p.slug);
  mkdirSync(dir, {recursive:true});
  writeFileSync(join(dir, 'index.html'), shell.serialize());
  urls.insertAdjacentHTML('beforeend', `<url><loc>${site}${p.route}</loc></url>`);
}
writeFileSync(sitemap, xml.serialize() + '\n');
