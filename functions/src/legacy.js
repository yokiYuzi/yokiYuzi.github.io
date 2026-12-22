import { parse, parseFragment } from 'parse5';
import { check, field, site } from './common.js';

// Work in offsets in the original file. Serializing a full HTML tree changes
// whitespace, entities, omitted table tags, and occasionally the TeX itself.
const attr = (node, name) => node?.attrs?.find(a => a.name === name)?.value;
const has = (node, name) => attr(node, 'class')?.split(/\s+/).includes(name);
const text = node => node.value ?? (node.childNodes ?? []).map(text).join('');
const inner = node => [node.sourceCodeLocation.startTag.endOffset, node.sourceCodeLocation.endTag.startOffset];
const offsets = location => [location.startOffset, location.endOffset];
const outer = node => offsets(node.sourceCodeLocation);
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function* walk(root) {
  yield root;
  for (const child of root.childNodes ?? []) yield* walk(child);
}
function find(root, test) {
  for (const node of walk(root)) if (test(node)) return node;
}

const tags = new Set(('p h2 h3 h4 h5 h6 div span em strong b i small mark sup sub u s del ' +
  'code pre blockquote ul ol li br hr a img table caption colgroup col thead tbody tfoot tr th td').split(' '));
const voids = new Set(['br', 'hr', 'img', 'col']);
const fixed = new Set(['id', 'class', 'style', 'role', 'aria-labelledby', 'aria-hidden', 'tabindex']);
const skip = new Set(['post-header', 'essay-heading', 'essay-toc', 'essay-end', 'essay-back', 'pdf-download',
  'essay-downloads', 'live-photo-gallery', 'toc', 'toc-box', 'post-figure', 'fig-grid', 'info-table',
  'prob-badge', 'algo-badge', 'case-badge', 'problem-badge']);

function validLink(value) {
  if (!value || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.startsWith('//')) return false;
  try {
    const url = new URL(value, site);
    return !url.username && !url.password && url.protocol === 'https:' &&
      (url.origin === site || /^https:\/\//i.test(value));
  } catch {
    return false;
  }
}

// Styles and anchors may survive an edit, but a block cannot introduce its
// own page IDs or CSS. No script, form, SVG, event attributes or embed tags.
function checkElement(node) {
  const tag = node.tagName;
  check(tags.has(tag), 'Unsupported HTML tag. Use article markup only.');
  for (const { name, value } of node.attrs) {
    if (fixed.has(name) || ['lang', 'title', 'aria-label'].includes(name)) continue;
    if (tag === 'a' && (name === 'href' && validLink(value) ||
        name === 'target' && value === '_blank' || name === 'rel' && /^(noopener|noreferrer|nofollow)( (noopener|noreferrer|nofollow))*$/.test(value))) continue;
    if (tag === 'img' && (name === 'src' && validLink(value) || name === 'alt' ||
        name === 'loading' && value === 'lazy' || ['width', 'height'].includes(name) && /^\d{1,5}$/.test(value))) continue;
    if (tag === 'ol' && name === 'type' || tag === 'th' && name === 'scope') continue;
    if (['th', 'td'].includes(tag) && ['colspan', 'rowspan'].includes(name) && /^\d{1,3}$/.test(value)) continue;
    check(false, 'Unsupported attribute or link. Use HTTPS or a local link.');
  }
}

function validateFragment(source) {
  const signature = [];
  const headings = new Map();
  const tree = parseFragment(source, {
    sourceCodeLocationInfo: true,
    onParseError: error => {
      // Inequalities such as "$x < 3$" are literal text in the existing notes.
      check(error.code === 'invalid-first-character-of-tag-name', 'Invalid HTML. Check the markup and escape literal < as &lt;.');
    }
  });
  // Browsers can silently discard a closing </article> or repair an unclosed
  // tag. Require every byte in the fragment to belong to a balanced node.
  let cursor = 0;
  function visit(node, depth) {
    check(depth < 48, 'HTML is nested too deeply.');
    const loc = node.sourceCodeLocation;
    if (!loc && ['tbody', 'colgroup'].includes(node.tagName)) {
      for (const child of node.childNodes) visit(child, depth + 1);
      return;
    }
    check(loc && loc.startOffset === cursor, 'Unexpected or misplaced HTML tag.');
    if (node.nodeName === '#text') {
      check(!/<[a-z!/?]/i.test(source.slice(cursor, loc.endOffset)), 'Unexpected markup in text. Use &lt; for a literal <.');
    } else {
      checkElement(node);
      check(!source.slice(cursor + 1, loc.startTag.endOffset).includes('<'), 'Use &lt; for a literal < in attributes.');
      for (const { name, value } of node.attrs) {
        if (fixed.has(name)) signature.push([node.tagName, name, value]);
      }
      if (!voids.has(node.tagName)) {
        check(loc.startTag && loc.endTag, 'Close all HTML tags in the edited section.');
        cursor = loc.startTag.endOffset;
        // HTML consumes a single initial newline in preformatted text.
        if (node.tagName === 'pre') cursor += source.slice(cursor).match(/^\r?\n/)?.[0].length ?? 0;
        for (const child of node.childNodes) visit(child, depth + 1);
        check(cursor === loc.endTag.startOffset, 'Unexpected HTML inside an article element.');
        if (/^h[2-6]$/.test(node.tagName) && attr(node, 'id')) {
          headings.set(attr(node, 'id'), text(node).trim());
        }
      }
    }
    cursor = loc.endOffset;
  }
  for (const node of tree.childNodes) visit(node, 0);
  check(cursor === source.length, 'Unexpected HTML outside the edited section.');
  return { signature: JSON.stringify(signature), headings };
}

function editable(node) {
  for (const child of walk(node)) {
    if (child.nodeName === '#text') continue;
    if (!tags.has(child.tagName) || attr(child, 'download') !== undefined ||
        attr(child, 'class')?.split(/\s+/).some(name => skip.has(name)) ||
        child.attrs.some(a => a.name.startsWith('on'))) return false;
  }
  return true;
}

function proseBlocks(html, root) {
  const blocks = [];
  function collect(container) {
    let first, last;
    function flush() {
      if (!first) return;
      const start = first.sourceCodeLocation.startOffset;
      const end = last.sourceCodeLocation.endOffset;
      const source = html.slice(start, end);
      const sample = text(first).trim().replace(/\s+/g, ' ').slice(0, 60);
      const index = blocks.length + 1;
      blocks.push({ id: 'part-' + index, label: index + ' · ' + (sample || 'Article text'), html: source, start, end });
      first = last = null;
    }
    for (const node of container.childNodes) {
      if (node.nodeName === '#text' && !node.value.trim()) continue;
      // Descend into essay sections, keeping the wrappers, pictures, live
      // photo placeholders, and their navigation outside all editable ranges.
      if (has(node, 'essay-gallery')) {
        flush();
        for (const part of walk(node)) if (has(part, 'essay-prose')) collect(part);
      } else if ((node.tagName === 'section' && !has(node, 'essay-downloads')) ||
          has(node, 'essay-prose') || has(node, 'essay-section-heading')) {
        flush();
        collect(node);
      } else if (node.tagName === 'hr' || !node.sourceCodeLocation || !editable(node)) {
        flush();
      } else {
        if (first && (node.tagName === 'h2' ||
            node.sourceCodeLocation.endOffset - first.sourceCodeLocation.startOffset > 6000)) flush();
        first ??= node;
        last = node;
      }
    }
    flush();
  }
  collect(root);
  return blocks;
}

function inspect(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const article = find(doc, n => n.tagName === 'article');
  check(article?.sourceCodeLocation?.endTag, 'No editable article found.');
  const body = find(article, n => has(n, 'post-body')) ?? article;
  const report = find(body, n => has(n, 'homework-report'));
  if (!report) return { doc, article, blocks: proseBlocks(html, body) };

  // These reports are checked against the original Word document by CI.
  const section = find(body, n => has(n, 'report-errata'));
  const content = section && find(section, n => has(n, 'report-errata-body'));
  const [start, end] = section ? outer(section) : [outer(report)[1], outer(report)[1]];
  const block = { id: 'errata', label: 'Corrections · 原报告受保护，可在此补充勘误',
    html: content ? html.slice(...inner(content)) : '', start, end };
  return { doc, article, blocks: [block] };
}

export function readLegacy(html) {
  return inspect(html).blocks.map(({ id, label, html }) => ({ id, label, html }));
}

function metadata(html, doc, article, values, replace) {
  const { title, date, summary } = values;
  if (title === undefined && date === undefined && summary === undefined) return;
  const head = find(doc, n => n.tagName === 'head');
  const header = find(article, n => has(n, 'post-header') || has(n, 'essay-heading')) ?? article;
  const setAttr = (node, name, value) => replace(offsets(node.sourceCodeLocation.attrs[name]),
    name + '="' + escape(value) + '"');
  if (title !== undefined) {
    field(title, 220, true);
    replace(inner(find(header, n => n.tagName === 'h1')), escape(title));
    replace(inner(find(head, n => n.tagName === 'title')), escape(title) + ' | Chang Wang');
  }
  if (summary !== undefined) field(summary, 1500);
  if (date !== undefined) {
    check(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date, 'Invalid date.');
    const [year, month, day] = date.split('-');
    const meta = find(header, n => n.tagName === 'summary' || has(n, 'meta') || has(n, 'essay-byline'));
    check(meta, 'No article date found.');
    const times = [...walk(meta)].filter(n => n.tagName === 'time');
    const posted = find(meta, n => n.nodeName === '#text' && /Posted \d{4}-\d{2}-\d{2}/.test(n.value));
    if (posted || !times.length) {
      const range = inner(meta);
      // Some homework headers list both an original report date and a posting date.
      const source = html.slice(...range);
      const match = (posted ? /Posted (\d{4}-\d{2}-\d{2})/ : /(\d{4}-\d{2}-\d{2}|\d{2}-\d{2}-\d{4})/).exec(source);
      check(match, 'No article date found.');
      const start = range[0] + match.index + match[0].length - match[1].length;
      replace([start, start + 10], match[1][2] === '-' ? [month, day, year].join('-') : date);
    } else {
      const time = times.at(-1);
      setAttr(time, 'datetime', date);
      replace(inner(time), text(time).includes('年') ? year + ' 年 ' + Number(month) + ' 月 ' + Number(day) + ' 日' : date);
    }
  }

  for (const node of head.childNodes) {
    if (node.tagName === 'meta') {
      const name = attr(node, 'name') ?? attr(node, 'property');
      if (title !== undefined && name === 'og:title') setAttr(node, 'content', title);
      if (summary !== undefined && ['description', 'og:description'].includes(name)) setAttr(node, 'content', summary);
      if (date !== undefined && name === 'article:published_time') setAttr(node, 'content', date);
    } else if (node.tagName === 'script' && attr(node, 'type') === 'application/ld+json') {
      const data = JSON.parse(text(node));
      if (data['@type'] !== 'BlogPosting') continue;
      if (title !== undefined) data.headline = title;
      if (summary !== undefined) data.description = summary;
      if (date !== undefined) data.datePublished = date;
      replace(inner(node), JSON.stringify(data).replaceAll('<', '\\u003c'));
    }
  }
}

// An essay link may point to the heading itself or to a section labelled by it.
// Only plain labels that mirrored the old heading should follow a rename.
function syncEssayToc(html, article, renamed, replace) {
  if (!renamed.size) return;
  const sections = new Map();
  const links = new Set();
  for (const node of walk(article)) {
    if (node.tagName === 'section' && attr(node, 'id')) {
      sections.set(attr(node, 'id'), attr(node, 'aria-labelledby')?.trim());
    }
    if (has(node, 'essay-toc')) {
      for (const link of walk(node)) if (link.tagName === 'a') links.add(link);
    }
  }
  for (const link of links) {
    const href = attr(link, 'href');
    if (!href?.startsWith('#') || !link.sourceCodeLocation?.endTag ||
        link.childNodes.length !== 1 || link.childNodes[0].nodeName !== '#text') continue;
    const id = href.slice(1);
    const change = renamed.get(sections.get(id) ?? id);
    if (!change || text(link).trim() !== change.before) continue;
    const range = inner(link);
    const source = html.slice(...range);
    replace(range, source.replace(source.trim(), () => escape(change.after)));
  }
}

export function applyLegacy(html, { title, summary, date, blocks = [] }) {
  const original = inspect(html);
  const remaining = new Map(original.blocks.map(b => [b.id, b]));
  check(Array.isArray(blocks) && blocks.length <= remaining.size, 'Invalid number of edited sections.');
  const patches = [];
  const renamed = new Map();
  const replace = ([start, end], content) => patches.push({ start, end, content });
  metadata(html, original.doc, original.article, { title, summary, date }, replace);
  for (const edit of blocks) {
    const block = remaining.get(edit?.id);
    check(block && typeof edit.html === 'string', 'Invalid or repeated article section.');
    remaining.delete(block.id);
    if (edit.html === block.html) continue;
    check(edit.html.length <= 100000, 'Section is too long.');
    const edited = validateFragment(edit.html);
    const previous = validateFragment(block.html);
    check(edited.signature === previous.signature,
      'Keep the original styles, classes and anchor IDs in this section.');
    for (const [id, after] of edited.headings) {
      const before = previous.headings.get(id);
      if (before && after && before !== after) renamed.set(id, { before, after });
    }
    let content = edit.html;
    if (block.id === 'errata') {
      content = content.trim() ? '<section class="report-errata"><h2>Corrections</h2><div class="report-errata-body">' +
        content + '</div></section>' : '';
    }
    replace([block.start, block.end], content);
  }
  syncEssayToc(html, original.article, renamed, replace);

  let limit = html.length;
  for (const { start, end, content } of patches.sort((a, b) => b.start - a.start)) {
    check(start <= end && end <= limit, 'Overlapping article edits.');
    html = html.slice(0, start) + content + html.slice(end);
    limit = start;
  }
  return html;
}
