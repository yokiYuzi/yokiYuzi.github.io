// Shared by the publishing build and the editor's final preview.
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import texmath from 'markdown-it-texmath';
import katex from 'katex';
import hljs from 'highlight.js/lib/core';
import python from 'highlight.js/lib/languages/python';
import matlab from 'highlight.js/lib/languages/matlab';
import javascript from 'highlight.js/lib/languages/javascript';
import bash from 'highlight.js/lib/languages/bash';

for (const [name, language] of Object.entries({python, matlab, javascript, bash})) {
  hljs.registerLanguage(name, language);
}
const md = new MarkdownIt({
  html: false,
  highlight(code, name) {
    return name && hljs.getLanguage(name)
      ? hljs.highlight(code, {language: name, ignoreIllegals:true}).value : '';
  }
}).use(footnote).use(texmath, {
  engine: katex, delimiters: ['dollars', 'brackets'],
  katexOptions: {trust:false, maxSize:50, maxExpand:1000, throwOnError:false}
});
md.renderer.rules.table_open = () => '<div class="table-scroll"><table>';
md.renderer.rules.table_close = () => '</table></div>\n';
export function render(markdown) { return md.render(markdown); }
