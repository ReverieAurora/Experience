// One row in an experience list (home "latest" and the experience browser).
import { el, category, functionName, evidenceBadge, formatDate, metricText, pad, recordUrl, highlight } from './core.js';

export function entryRow(index, entry, { words = [], back = '', showCategory = true } = {}) {
  const cat = category(index, entry.category);
  const facts = [];
  const fn = functionName(index, entry);
  if (fn) facts.push(el('span', {}, fn));
  for (const metric of cat?.metrics || []) {
    const value = entry.metrics?.[metric.key];
    if (typeof value === 'number') facts.push(el('span', { class: 'metric' }, `${metric.name} `, el('b', {}, metricText(value)), ` ${metric.unit}`));
  }
  const tags = entry.tags.slice(0, 4).map((tag) => el('span', { class: 'tag' }, highlight(tag, words)));
  return el('a', { class: 'entry', href: recordUrl(entry.id, back), dataset: { id: entry.id } },
    el('span', { class: 'no', 'aria-hidden': 'true' }, `No.${pad(entry.no)}`),
    showCategory && cat ? el('span', { class: 'cat' }, `${cat.group} · ${cat.name}`) : null,
    el('div', {},
      el('h3', {}, highlight(entry.title, words)),
      entry.summary ? el('p', { class: 'summary' }, highlight(entry.summary, words)) : null,
      facts.length || tags.length ? el('div', { class: 'facts' }, ...facts, ...tags) : null),
    el('div', { class: 'side' }, evidenceBadge(index, entry), entry.date ? el('time', { datetime: entry.date }, formatDate(entry.date)) : null));
}
