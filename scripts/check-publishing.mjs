// Run after npm run preview. Never contact a public URL or a real account.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:'+(Number(process.env.PORT)||4173);
const config = await fetch(base+'/vendor/config.js');
assert.match(await config.text(),/preview:\s*true/);
const browser = await chromium.launch({channel:'chrome',headless:true});
const slug = 'preview-'+Date.now();
const title = 'Wiener filters · 维纳滤波 '+slug;
const id = 'blog-'+slug;
const path = '/blog/posts/'+slug+'/';
const errors = [];
try {
  const page = await browser.newPage({baseURL:base,viewport:{width:1280,height:860}});
  page.setDefaultTimeout(9000);
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  page.on('pageerror',err => errors.push(err.message));
  const shown = selector => page.locator(selector).first().waitFor({state:'visible'});
  const click = selector => page.locator(selector).click();
  const is = (selector,text) => page.locator(selector,{hasText:text}).waitFor({state:'visible'});
  const makeShot = async label => {
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+label+'.png'});
    assert.ok(await page.evaluate(()=>document.body.scrollWidth <= innerWidth + 1),label+' overflows');
  };
  try {
    await page.goto('/write/');
    await click('#status button');
    await page.getByRole('button',{name:'Author',exact:true}).click();
    const editor = '.vditor-ir [contenteditable="true"]';
    await shown(editor);
    await page.fill('#title', title);
    await page.locator(editor).click();
    await page.keyboard.insertText('For each sample, $x^2$ is non-negative. 中文段落。');
    await is('#saved',/^Saved$/);
    await makeShot('composition');
    const draft = page.url();
    assert.match(draft,/draft=/);
    await page.reload();
    await shown(editor);
    assert.equal(await page.inputValue('#title'),title);
    await is(editor,'中文段落');
    await page.locator('#file').setInputFiles({
      name:'source.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%%EOF')
    });
    await is('#file-state','Attached');
    await is('#saved',/^Saved$/);
    await page.locator('#file').setInputFiles({
      name:'photo.png',mimeType:'image/png',
      buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRxcAAAAASUVORK5CYII=','base64')
    });
    await is('#file-state','Attached photo.png');
    await is('#saved',/^Saved$/);
    await page.reload();
    await shown(editor);
    await page.waitForFunction(() => document.querySelector('.vditor-ir img')?.naturalWidth === 1);
    await click('#preview');
    await shown('#rendered .katex');
    await page.waitForFunction(() => document.querySelector('#rendered img')?.naturalWidth === 1);
    await shown('#rendered a');
    await click('#publish');
    await page.fill('#slug',slug);
    await page.fill('#category','Signal processing');
    await makeShot('options');
    await click('#confirm');
    await is('#status','Local preview updated.');
    await page.getByRole('link',{name:'View article'}).click();
    assert.match(page.url(),/\?v=\d+$/);
    await is('main h1',title);
    await shown('article .katex');
    await shown('#comments #gb-msg');
    await page.waitForFunction(() => document.querySelector('main article img')?.naturalWidth === 1);
    assert.ok(!(await page.locator('main article').innerHTML()).includes('blob:'));
    const pdf = await page.locator('article a').first().getAttribute('href');
    assert.match(pdf,/^\/assets\/uploads\/.*\.pdf$/);
    assert.equal((await fetch(base+pdf)).status,200);
    await click('.edit-article');
    await shown(editor);
    await page.fill('#title',title+' II');
    await click('#publish');
    await click('#allow');
    await click('#confirm');
    await is('#status','Local preview updated.');
    await page.goto(path);
    await is('main h1','II');
    assert.equal(await page.locator('#comments').count(),0);
    // A repository item can be visible in Posts before Pages has updated its catalog.
    await page.route('**/blog/posts.json',route => route.fulfill({json:[]}));
    await page.goto('/admin/');
    await is('#publication-'+id,'Awaiting deployment');
    assert.equal(await page.locator('#open-'+id).evaluate(link => link.hidden),true);
    await page.unroute('**/blog/posts.json');
    await page.goto('/admin/');
    await page.locator('#search').fill(slug);
    const more = () => page.locator('.studio-row').filter({hasText:slug}).getByRole('button',{name:'More',exact:true}).first().click();
    await more();
    await shown('#open-'+id);
    assert.match(await page.locator('#open-'+id).getAttribute('href'),/\?v=\d+$/);
    await page.getByRole('button',{name:'History'}).first().click();
    await shown('.versions a:first-child');
    assert.equal(await page.locator('.versions a').count(),2);
    page.on('dialog',d => d.accept(d.type()==='prompt'?id:undefined));
    await page.getByRole('button',{name:'Withdraw',exact:true}).first().click();
    await is('#status','Local preview updated.');
    assert.equal((await fetch(base+path)).status,404);
    await click('a[href="#withdrawn"]');
    await more();
    await page.getByRole('button',{name:'Republish'}).first().click();
    await is('#status','Local preview updated.');
    assert.equal((await fetch(base+path)).status,200);

    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark'});
    await page.goto('/write/');
    await shown(editor);
    await makeShot('writing-mobile-dark');
    await page.goto('/admin/');
    await shown('#search');
    await makeShot('admin-mobile-dark');
    await page.goto('/write/?id=blog-ecg762-hw12');
    await shown('#blocks');
    await is('#blocks','Corrections');
    await page.locator('#legacy [contenteditable]').first().fill('A separate correction for $x^2$.');
    await click('#preview');
    await page.frameLocator('#legacy-preview').locator('.katex').first().waitFor();
    await makeShot('corrections');
    await click('#preview');
    await click('#publish');
    await click('#confirm');
    await is('#status','Local preview updated.');
    await page.goto('/blog/posts/ecg762-hw12/');
    await is('.report-errata','A separate correction');
    await shown('.report-errata .katex');
    await page.goto('/write/?id=blog-ecg783-midterm1');
    await shown('#blocks');
    await page.locator('#legacy [contenteditable]').first().fill('Revised paragraph');
    await page.fill('#title','Test a protected layout');
    await click('#publish');
    await click('#confirm');
    await is('#status','Local preview updated.');
    await page.goto('/blog/posts/ecg783-midterm1/');
    await is('main h1','Test a protected layout');
    await is('main article','Revised paragraph');
    await shown('article .katex');
    assert.deepEqual(errors,[]);
    console.log('Preview publishing, attachments, editing, access, history and withdrawal passed.');
  } catch(error) {
    console.error(page.url(),errors,(await page.locator('body').innerText()).slice(0,800));
    await makeShot('publishing-error');
    throw error;
  }
} finally {await browser.close();}
