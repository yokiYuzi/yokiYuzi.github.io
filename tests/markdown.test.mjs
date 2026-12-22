import assert from 'node:assert/strict';
import {test} from 'node:test';
import {render} from '../scripts/markdown.mjs';
import {JSDOM} from 'jsdom';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('browser preview and CLI share math, code, tables and footnotes', () => {
  const md = [
    '## 估计器', 'Inline $x^2$ and \\(y=1\\).', '$$\n\\sum_i x_i\n$$',
    '| A | B |\n|---|---|\n| 1 | 2 |', '```python\nprint(42)\n```',
    'A note[^1]', '[^1]: Definition'
  ].join('\n\n');
  const html = render(md);
  assert.equal(execFileSync(process.execPath,['scripts/render.mjs'],{input:md,encoding:'utf8'}),html);
  const doc = JSDOM.fragment(html);
  assert.equal(doc.querySelectorAll('.katex').length,3);
  assert.ok(doc.querySelector('.katex-display'));
  assert.ok(doc.querySelector('.table-scroll td'));
  assert.ok(doc.querySelector('pre code .hljs-number'));
  assert.ok(doc.querySelector('section.footnotes'));
});

test('article markup and unsafe links cannot add script elements to the page', () => {
  const doc = JSDOM.fragment(render('<script>alert(1)</script>\n\n[Link](javascript:alert(1))\n\n<img src=foo onerror=evil>'));
  assert.equal(doc.querySelector('script,a,img'),null);
});

test('client, backend and build scripts parse under the CI runtime', () => {
  for (const folder of ['js','scripts','functions/src']) {
    for (const filename of readdirSync(folder).filter(name => /\.m?js$/.test(name))) {
      execFileSync(process.execPath,['--check',folder+'/'+filename]);
    }
  }
  const page = readFileSync('write/index.html','utf8');
  assert.ok(page.includes('id="workspace" hidden'));
});
