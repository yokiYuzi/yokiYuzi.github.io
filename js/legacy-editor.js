import { parseSection, previewSection } from '/vendor/legacy.js';

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const textTags = new Set(('p h2 h3 h4 h5 h6 div span em strong b i small mark sup sub u s del ' +
  'code pre blockquote ul ol li br hr table caption colgroup col thead tbody tfoot tr th td').split(' '));

function button(title, action) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = title;
  control.className = 'studio-action';
  control.onclick = action;
  return control;
}

// Only plain text leaves are editable. Source offsets, not serialized DOM,
// keep the original tags, entities, inline styles and whitespace between edits.
function textView(view, html, update) {
  view.replaceChildren();
  const edits = [];
  function save() {
    let result = html;
    for (let i = edits.length - 1; i >= 0; --i) {
      const { start, end, value, input, paragraph } = edits[i];
      if (input.textContent === value) continue;
      const content = escape(input.textContent);
      result = result.slice(0, start) + (paragraph ? '<p>' + content + '</p>' : content) + result.slice(end);
    }
    update(result);
  }

  function field(parent, start, end, value, paragraph = false) {
    const input = document.createElement('span');
    input.setAttribute('contenteditable', 'plaintext-only');
    input.setAttribute('role', 'textbox');
    input.setAttribute('aria-multiline', 'true');
    input.setAttribute('aria-label', 'Text ' + (edits.length + 1));
    input.textContent = value;
    input.oninput = save;
    parent.append(input);
    edits.push({ start, end, value, input, paragraph });
    return input;
  }

  function render(node, parent) {
    if (node.nodeName === '#text') {
      const location = node.sourceCodeLocation;
      if (!location || !node.value.trim()) {
        parent.append(node.value);
        return;
      }
      // Keep source indentation and spacing around inline formatting outside
      // the editing controls. No reformatting is applied to an untouched leaf.
      const raw = html.slice(location.startOffset, location.endOffset);
      const leading = raw.match(/^\s*/)[0];
      const trailing = raw.match(/\s*$/)[0];
      const start = location.startOffset + leading.length;
      const end = location.endOffset - trailing.length;
      const value = node.value.slice(leading.length, node.value.length - trailing.length);
      parent.append(leading);
      field(parent, start, end, value);
      parent.append(trailing);
      return;
    }
    if (node.tagName === 'img') {
      const label = document.createElement('small');
      label.textContent = 'Image · ' + (node.attrs.find(a => a.name === 'alt')?.value || 'Preview');
      parent.append(label);
      return;
    }
    // A draft may contain arbitrary HTML. Never copy attributes or create
    // external resources or active elements in the authoring document.
    const tag = node.tagName === 'a' ? 'span' : node.tagName;
    if (!textTags.has(tag)) return;
    const el = document.createElement(tag);
    if (node.tagName === 'a') el.className = 'legacy-link';
    parent.append(el);
    if (tag === 'p' && !node.childNodes.length && node.sourceCodeLocation?.endTag) {
      const at = node.sourceCodeLocation.endTag.startOffset;
      field(el, at, at, '');
    }
    for (const child of node.childNodes) render(child, el);
  }
  function addParagraph() {
    const p = document.createElement('p');
    view.append(p);
    return field(p, html.length, html.length, '', true);
  }
  for (const child of parseSection(html).childNodes) render(child, view);
  if (!edits.length) addParagraph();
  return () => addParagraph().focus();
}

export function legacyEditor(blocks, onInput, attachments = new Map()) {
  if (!blocks?.length) throw Error('No editable article sections were found.');
  const sections = blocks.map(block => ({ ...block }));
  const select = document.getElementById('blocks');
  const source = document.getElementById('source');
  const frame = document.getElementById('legacy-preview');
  const hint = document.querySelector('#legacy .studio-hint');
  const toolbar = document.createElement('div');
  toolbar.className = 'legacy-toolbar';
  const view = document.createElement('div');
  view.className = 'post-body legacy-text';
  const text = button('Text', () => mode(false));
  const code = button('HTML', () => mode(true));
  const add = button('＋ Paragraph', () => {});
  toolbar.append(text, code, add);
  source.before(toolbar, view);
  select.replaceChildren(...sections.map(block => new Option(block.label, block.id)));
  const current = () => sections[select.selectedIndex];

  function update(value) {
    if (value === current().html) return;
    current().html = value;
    if (source.value !== value) source.value = value;
    onInput();
  }
  source.oninput = () => update(source.value);

  function mode(raw) {
    view.hidden = add.hidden = raw;
    source.hidden = !raw;
    text.setAttribute('aria-pressed', String(!raw));
    code.setAttribute('aria-pressed', String(raw));
    hint.textContent = current().id === 'errata'
      ? 'Add corrections below the original report. The Word transcription stays unchanged.'
      : raw ? 'Keep existing classes and IDs. Use HTTPS or local links.'
        : 'Edit the text in place. Use HTML for formatting and Preview to check formulas.';
    source.value = current().html;
    if (!raw) add.onclick = textView(view, current().html, update);
  }
  select.onchange = () => mode(!source.hidden);
  mode(false);
  return {
    getBlocks: () => sections.map(block => ({ ...block })),
    insert(url, filename, isImage) {
      const item = isImage
        ? '<img src="' + escape(url) + '" alt="' + escape(filename) + '">'
        : '<a href="' + escape(url) + '">' + escape(filename) + '</a>';
      if (!source.hidden) {
        source.setRangeText(item, source.selectionStart, source.selectionEnd, 'end');
        update(source.value);
        source.focus();
      } else {
        update(current().html + '\n<p>' + item + '</p>');
        mode(false);
      }
    },
    preview() {
      frame.setAttribute('sandbox', '');
      frame.srcdoc = previewSection(current().html, attachments);
    }
  };
}
