import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {plates, still} from '../js/paper-plates.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(file, 'utf8');

test('the static paper pages match the CV and cite the published versions', t => {
  const output = mkdtempSync(join(tmpdir(), 'cv-papers-'));
  t.after(() => rmSync(output, {recursive:true, force:true}));
  mkdirSync(join(output, 'resume'));
  cpSync(join(root, 'sitemap.xml'), join(output, 'sitemap.xml'));
  execFileSync(process.execPath, [join(root, 'scripts/papers.mjs'), root, output]);

  const html = path => new JSDOM(read(join(output, path, 'index.html')), {url:'https://yokiyuzi.github.io/'}).window.document;
  const sitemap = new JSDOM(read(join(output, 'sitemap.xml')), {contentType:'text/xml'});
  const urls = [...sitemap.window.document.querySelectorAll('loc')].map(x => x.textContent);
  const links = [...html('resume').querySelectorAll('#publications a.paper-title')];
  const papers = JSON.parse(read(join(root, 'content/papers.json')));
  assert.equal(links.length, Object.keys(papers).length);
  assert.ok(links.length);
  for (const [i, link] of links.entries()) {
    const page = html(link.pathname);
    const row = link.closest('li');
    const paper = papers[link.pathname.split('/').at(-2)];
    const { evidence, algorithm } = paper;
    assert.equal(link.dataset.topic, paper.question);
    assert.equal(page.querySelector('#paper-question').textContent, paper.question);
    assert.equal(page.querySelector('.paper-stakes').textContent, paper.stakes);
    assert.equal(page.querySelector('#overview h2').textContent, paper.claim);
    assert.equal(page.querySelector('#takeaway p').textContent, paper.conclusion);
    assert.ok(page.querySelector('.paper-links a[href="#evidence"]'));
    const table = page.querySelector('#evidence table');
    assert.deepEqual([...table.querySelectorAll('thead th[scope=col]')].map(cell => cell.textContent), evidence.columns);
    assert.deepEqual([...table.tBodies[0].rows].map(tr => [...tr.cells].map(cell => cell.textContent)), evidence.rows);
    assert.equal(table.querySelectorAll('th[scope=row]').length, evidence.rows.length);
    if (evidence.metric) assert.equal(page.querySelector('.result-number').textContent, evidence.metric);
    else assert.ok(page.querySelector('.result-sketch svg path'));
    const source = page.querySelector('#evidence .evidence-source');
    assert.ok(source.textContent.includes(evidence.source));
    assert.equal(source.querySelector('a')?.href, evidence.url);
    if (paper.cohort) {
      const cohort = page.querySelector('#cohort');
      assert.equal(cohort.querySelector('.result-number').textContent, paper.cohort.metric);
      assert.deepEqual([...cohort.querySelectorAll('tbody tr')].map(tr => [...tr.cells].map(cell => cell.textContent)), paper.cohort.rows);
      assert.ok(cohort.querySelector('.evidence-source').textContent.includes(paper.cohort.source));
      assert.ok(page.querySelector('.paper-links a[href="#cohort"]'));
    }
    assert.equal(!!page.querySelector('.paper-links a[href="#algorithm"]'), !!algorithm);
    assert.deepEqual([...page.querySelectorAll('#algorithm li code')].map(el => el.textContent),
      algorithm?.steps.map(([step]) => step) ?? []);
    assert.equal(page.querySelector('h1').textContent, link.textContent);
    assert.equal(page.querySelector('#reference').textContent, row.textContent);
    assert.equal(page.querySelector('.back-link').getAttribute('href'), '/resume/#publications');
    assert.equal(page.querySelector('[rel="prev"]').pathname, links.at(i - 1).pathname);
    assert.equal(page.querySelector('[rel="next"]').pathname, links[(i + 1) % links.length].pathname);
    const canonical = 'https://yokiyuzi.github.io' + link.pathname;
    assert.equal(page.querySelector('[rel="canonical"]').href, canonical);
    assert.equal(urls.filter(url => url === canonical).length, 1);
    assert.ok(page.querySelector('#drawing path'));
    assert.ok(page.querySelector('.controls').hidden);
    assert.equal(page.querySelector('.paper-preview'), null);
    const doi = row.querySelector('a[href^="https://doi.org/"]');
    const bib = page.querySelector('#bibtex');
    if (doi) {
      assert.equal(page.querySelector('.paper-links a[href^="https://doi.org/"]').href, doi.href);
      assert.equal(page.querySelector('meta[name="citation_doi"]').content, doi.textContent);
      assert.ok(bib.textContent.includes(doi.textContent));
    } else {
      assert.equal(bib, null);
      assert.equal(page.querySelector('[name="citation_doi"]'), null);
      assert.ok(row.textContent.toLowerCase().includes(page.querySelector('.paper-status').textContent.toLowerCase()));
    }
  }
});

test('FHNet shows the highest-scoring lead in each manuscript interval for both tasks', () => {
  const plot = plates['fetal-ecg-reconstruction'];
  for (const [task, winners] of [
    ['detection', [1, 5, 1, 1, 1, 5, 5, 1]],
    ['reconstruction', [1, 3, 2, 2, 2, 2, 1, 2]]
  ]) {
    for (const [i, lead] of winners.entries()) {
      const frame = plot(i / 8, task);
      assert.match(frame, new RegExp('lead ' + lead + ' ranks first'));
      assert.ok(frame.includes('L' + lead + ' 1.0000'));
      assert.equal(plot((i + .9) / 8, task), frame);
    }
    assert.equal(plot(1, task), plot(7 / 8, task));
  }
});

test('every interactive illustration can reproduce a static frame after seeking', () => {
  for (const [id, draw] of Object.entries(plates)) {
    const snapshot = draw(still(id));
    const frames = [0, .2, .45, .7, 1].map(t => draw(t));
    for (const frame of frames) assert.doesNotMatch(frame, /NaN|Infinity|undefined/, id);
    assert.ok(new Set(frames).size >= 3, id);
    assert.ok(draw(still(id)) === snapshot, id);
  }
});
