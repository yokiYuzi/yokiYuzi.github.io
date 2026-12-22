// Loaded only for existing HTML articles in the authoring workspace.
import { parseFragment } from 'parse5';
import DOMPurify from 'dompurify';
import renderMath from 'katex/contrib/auto-render';

export function parseSection(source) {
  return parseFragment(source, { sourceCodeLocationInfo: true });
}

export function previewSection(source, attachments) {
  // Draft markup never runs in the editor. Render formulas in a detached,
  // sanitized copy and display the result inside a scriptless sandbox.
  const body = document.createElement('article');
  body.className = 'post-body';
  body.append(DOMPurify.sanitize(source, {
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['form','input','button','textarea','select','style','link','iframe','audio','video','source','object','embed'],
    FORBID_ATTR: ['style','id','name','srcset','href','target','autofocus']
  }));
  for (const image of body.querySelectorAll('img')) {
    const url = image.getAttribute('src');
    const local = attachments.get(url);
    if (local) image.src = local;
    else if (!/^\/(?![\/\\])/.test(url)) image.replaceWith(image.alt || 'Image');
  }
  renderMath(body, {
    trust: false, throwOnError: false, maxExpand: 1000, maxSize: 50,
    delimiters: [
      { left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true },
      { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }
    ]
  });
  const theme = getComputedStyle(document.documentElement).colorScheme === 'dark' ? 'dark' : 'light';
  const host = location.origin;
  return `<!doctype html><html data-theme="${theme}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${host} 'unsafe-inline'; img-src ${host} blob:; font-src ${host}; base-uri 'none'">
    <link rel="stylesheet" href="/css/base.css">
    <link rel="stylesheet" href="/css/pages.css">
    <link rel="stylesheet" href="/vendor/katex/katex.min.css">
    <style>body{padding:16px 4px} .post-body>:first-child{margin-top:0}</style>
    </head><body>${body.outerHTML}</body></html>`;
}
