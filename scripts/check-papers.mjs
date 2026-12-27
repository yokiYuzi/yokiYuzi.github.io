// Run against "npm run preview". Set SHOTS to save full-page screenshots.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const base = 'http://127.0.0.1:' + (Number(process.env.PORT) || 4173);
const config = await fetch(base + '/vendor/config.js', { redirect: 'error' });
assert.ok(config.ok);
assert.match(await config.text(), /\bpreview\s*:\s*true\b/, 'Start the isolated preview first');
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const resume = '/resume/#publications';
const errors = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function inspect(page, name) {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    name + ' overflows the viewport');
  if (shots) await page.screenshot({ path: join(shots, name + '.png'), fullPage: true });
}

async function checkPaperContent(page, path) {
  await page.evaluate(() => document.fonts.ready);
  const question = page.locator('.opening #paper-question');
  assert.ok(await question.isVisible(), path + ' missing research question');
  assert.match((await question.innerText()).trim(), /\?$/, path + ' expected a question');
  assert.ok(await question.evaluate(el => {
    const { top, bottom } = el.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight + 1;
  }), path + ' question is outside the initial viewport');

  for (const selector of ['.opening .paper-heading + .paper-stakes', '#overview h2', '#overview .section-text p',
    '#evidence .evidence-source', '#takeaway p']) {
    const text = page.locator(selector).first();
    assert.ok(await text.isVisible() && (await text.innerText()).trim(), path + ' missing ' + selector);
  }
  const sources = page.locator('#evidence .evidence-source a');
  if (await page.locator('meta[name="citation_doi"]').count()) {
    assert.ok(await sources.count(), path + ' missing evidence link');
  }
  for (const link of await sources.all()) {
    assert.ok(await link.isVisible(), path + ' hidden evidence link');
    assert.equal(new URL(await link.getAttribute('href'), base).protocol, 'https:', path + ' invalid evidence URL');
  }

  assert.ok(await page.locator('#evidence table').isVisible(), path + ' missing evidence table');
  for (const table of await page.locator('.comparison').all()) await checkTable(table, path);
}

async function checkTable(table, path) {
  assert.ok(await table.locator('thead th').count() && await table.locator('tbody td').count(),
    path + ' missing evidence headings or data');
  const clipped = await table.evaluate(el => {
    for (const cell of el.querySelectorAll('th, td')) {
      if (!cell.getClientRects().length || cell.scrollWidth > cell.clientWidth + 1 ||
          cell.scrollHeight > cell.clientHeight + 1) return cell.textContent.trim() || '(empty cell)';
    }
    // Allow a scrollable table on small screens, but never hide inaccessible columns.
    for (let box = el.parentElement; box; box = box.parentElement) {
      if (box.scrollWidth > box.clientWidth + 1 && ['hidden', 'clip'].includes(getComputedStyle(box).overflowX))
        return box.id || box.className || box.tagName;
      if (box.classList.contains('paper-section')) break;
    }
    return null;
  });
  assert.equal(clipped, null, path + ' clipped evidence: ' + clipped);
}

async function checkControls(page, reduced) {
  const button = page.locator('.controls button');
  const slider = page.locator('.controls input[type=range]');
  const max = Number(await slider.getAttribute('max'));
  await slider.scrollIntoViewIfNeeded();
  const value = async () => Number(await slider.inputValue());
  const label = async () => (await button.innerText()).trim();
  const drawing = () => page.locator('#drawing').innerHTML();
  const stationary = async () => {
    const position = await value();
    await page.waitForTimeout(180);
    assert.equal(await value(), position, page.url() + ' moved while paused');
  };
  if (reduced) {
    assert.equal(await label(), 'Step');
    await stationary();
    const before = await value();
    await button.click();
    assert.notEqual(await value(), before, page.url() + ' did not step');
    return;
  }

  if (await label() !== 'Pause') await button.click();
  assert.equal(await label(), 'Pause');
  await button.click();
  assert.equal(await label(), 'Play');
  await stationary();
  const lead = page.locator('.controls select');
  if (await lead.count()) {
    const all = await drawing();
    await lead.selectOption({ index: 1 });
    assert.ok(await drawing() !== all, 'Lead selection did not update the diagram');
    await lead.selectOption({ index: 0 });
  }
  const paused = await drawing();
  await button.click();
  const position = await value();
  await page.waitForFunction(start =>
    document.querySelector('.controls input[type=range]').valueAsNumber > start, position);

  // Drag during playback and verify it stays paused at the chosen frame.
  const { x, y, width, height } = await slider.boundingBox();
  await page.mouse.move(x + width * 0.2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.7, y + height / 2, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs(await value() / max - .7) < .1, page.url() + ' did not seek');
  assert.ok(await drawing() !== paused, page.url() + ' did not redraw after seeking');
  assert.equal(await label(), 'Play');
  await stationary();
  await slider.press('End');
  assert.equal(await value(), max);
  assert.equal(await label(), 'Replay');
  await button.click();
  assert.equal(await label(), 'Pause');
  assert.ok(await value() < max);
  await slider.fill(String(Math.floor(max / 2)));
}

async function checkAttribution(page) {
  const slider = page.locator('.controls input[type=range]');
  await slider.fill('5');
  const task = page.locator('.task-switch input:checked');
  assert.equal(await task.inputValue(), 'detection');
  assert.match(await slider.getAttribute('aria-valuetext'), /2\.50–3\.00 s, lead 5 ranks first/);
  await task.press('ArrowRight');
  assert.equal(await task.inputValue(), 'reconstruction');
  assert.match(await page.locator('#caption strong').innerText(), /Table IV · 4 leads over 2 s/);
  assert.match(await slider.getAttribute('aria-valuetext'), /1\.25–1\.50 s, lead 2 ranks first/);
  await slider.press('ArrowRight');
  assert.match(await slider.getAttribute('aria-valuetext'), /1\.50–1\.75 s, lead 1 ranks first/);
  await task.press('ArrowLeft');
  assert.match(await page.locator('#caption strong').innerText(), /Table X · 6 leads over 4 s/);
}

async function run(name, options) {
  const page = await browser.newPage({ baseURL: base, serviceWorkers: 'block', ...options });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {value:{
      async writeText(text) { window.lastCopy = text; }
    }});
  });
  page.setDefaultTimeout(8000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base
    ? route.continue() : route.abort());
  page.on('pageerror', error => errors.push(page.url() + ' ' + error.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(page.url() + ' ' + msg.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });

  // Simulate a visitor reaching the second title before the lazy diagram import resolves.
  if (name === 'desktop') await page.route('**/js/paper-plates.js', async route => {
    await page.locator('#publications a.paper-title').nth(1).focus();
    await route.continue();
  }, { times: 1 });
  await page.goto(resume);
  const titles = page.locator('#publications a.paper-title');
  const papers = await titles.evaluateAll(links => links.map(link =>
    ({ path: link.getAttribute('href'), title: link.textContent.trim() })));
  assert.ok(papers.length, 'Missing paper links');
  assert.equal(papers.length, await page.locator('#publications ol > li').count());
  assert.equal(new Set(papers.map(p => p.path)).size, papers.length);
  const preview = page.locator('.paper-preview');
  if (name === 'desktop') {
    await preview.waitFor();
    const caption = preview.locator('a');
    assert.equal(await caption.getAttribute('href'), base + papers[1].path);
    const last = papers.at(-1);
    await titles.last().hover();
    await page.waitForFunction(url => document.querySelector('.paper-preview a').pathname === url, last.path);
    const before = await preview.locator('svg').innerHTML();
    await preview.locator('input').fill('10');
    assert.ok(before !== await preview.locator('svg').innerHTML());
    await titles.first().focus();
    assert.equal(await caption.getAttribute('href'), base + papers[0].path);
    await page.keyboard.press('ArrowRight');
    const slider = preview.locator('input');
    assert.ok(await slider.evaluate(el => el === document.activeElement));
    assert.ok((await slider.getAttribute('aria-label')).includes(papers[0].title));
    const position = Number(await slider.inputValue());
    await page.keyboard.press('ArrowLeft');
    assert.equal(Number(await slider.inputValue()), position - 1);
    await page.keyboard.press('Escape');
    assert.ok(await titles.first().evaluate(el => el === document.activeElement));
  } else assert.ok(await preview.isHidden());
  await inspect(page, name + '-resume');

  for (const [i, { path, title }] of papers.entries()) {
    assert.match(path, /^\/resume\/papers\/[a-z0-9-]+\/$/);
    await titles.nth(i).click();
    await page.waitForURL(base + path);
    assert.equal((await page.locator('main h1').textContent()).trim(), title);
    await checkPaperContent(page, path);
    const figure = page.locator('.plate svg').first();
    await figure.waitFor();
    assert.ok(await figure.evaluate(svg => svg.getBBox().width > 0 && svg.getBBox().height > 0),
      path + ' has an empty illustration');
    if (options.javaScriptEnabled === false) {
      assert.equal(await page.locator('.controls[hidden]').count(), 1);
      assert.ok(await page.locator('.controls').isHidden());
    } else {
      await checkControls(page, options.reducedMotion === 'reduce');
      if (await page.locator('.task-switch').count()) await checkAttribution(page);
      if (name === 'desktop') {
        const bib = page.locator('#bibtex');
        if (await bib.count()) await page.locator('#citation summary').click();
        for (const button of await page.locator('[data-copy]').all()) {
          const target = await button.getAttribute('data-copy');
          await button.click();
          await page.waitForFunction(id => document.querySelector('[data-copy="' + id + '"]').textContent === 'Copied', target);
          assert.equal(await page.evaluate(() => window.lastCopy), await page.locator('#' + target).textContent());
        }
        if (await bib.count()) await page.locator('#citation summary').click();
      }
      if (i === 0) {
        const toggle = page.locator('[data-theme-toggle]');
        const theme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
        await toggle.click();
        assert.equal(await theme(), options.colorScheme === 'dark' ? 'light' : 'dark');
        await toggle.click();
        assert.equal(await theme(), options.colorScheme);
      }
    }
    await inspect(page, name + '-' + path.split('/').at(-2));
    if (await page.locator('#cohort').count()) {
      await page.locator('.paper-links a[href="#cohort"]').click();
      await page.waitForURL(base + path + '#cohort');
    }
    const algorithm = page.locator('.paper-links a[href="#algorithm"]');
    if (await algorithm.count()) {
      await algorithm.click();
      await page.waitForURL(base + path + '#algorithm');
      assert.ok(await page.locator('#algorithm li code').count());
    }
    await page.locator('.paper-links a[href="#evidence"]').click();
    await page.waitForURL(base + path + '#evidence');
    await page.waitForFunction(() => {
      const { top, bottom } = document.querySelector('#evidence').getBoundingClientRect();
      return top >= -1 && top < innerHeight && bottom > 0;
    });
    await page.locator('.back-link').click();
    await page.waitForURL(base + resume);
  }
  await page.close();
  console.log(name + ': ' + papers.length + ' papers checked');
}

try {
  await run('desktop', { viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  await run('mobile', { viewport: { width: 390, height: 844 }, colorScheme: 'dark',
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  await run('static', { viewport: { width: 320, height: 720 }, javaScriptEnabled: false });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
