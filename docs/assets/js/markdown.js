// Markdown -> sanitized DOM. Libraries are vendored so the site works without a CDN.
import { marked } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.mjs';

marked.setOptions({ gfm: true, breaks: true });

export function renderMarkdown(source) {
  const template = document.createElement('template');
  template.innerHTML = DOMPurify.sanitize(marked.parse(source || ''), { ADD_ATTR: ['target'] });
  const root = template.content;
  const used = new Set();
  for (const heading of root.querySelectorAll('h2, h3')) {
    const base = heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    heading.id = id;
  }
  for (const table of root.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    table.replaceWith(wrap);
    wrap.append(table);
  }
  for (const link of root.querySelectorAll('a[href]')) {
    if (/^https?:/i.test(link.getAttribute('href')) && new URL(link.href).origin !== location.origin) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
  }
  for (const image of root.querySelectorAll('img')) {
    image.loading = 'lazy';
    image.decoding = 'async';
  }
  return root;
}
