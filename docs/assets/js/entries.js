// One row in an experience list (home "latest" and the experience browser).
import { el, category, functionName, evidenceBadge, formatDate, metricText, pad, rangeValues, recordUrl, highlight } from './core.js';

export function entryRow(index, entry, { words = [], back = '', showCategory = true } = {}) {
  const cat = category(index, entry.category);
  const facts = [];
  const type = index.taxonomy.experienceTypes.find(t => t.id === entry.experienceType)?.name;
  if (entry.experienceType === 'pitfall') facts.push(el('span',{dataset:{score:entry.id},title:'投掷次数'}));
  const fn = functionName(index, entry);
  if (fn) facts.push(el('span', {}, fn));
  const ranges = rangeValues(index, entry);
  for (const { tag, value } of ranges) {
    facts.push(el('span', { class: 'metric' }, highlight(tag.name, words), ' ', el('b', {}, metricText(value)), ` ${tag.unit}`));
  }
  const ranged = new Set(ranges.map(({ tag }) => tag.key));
  const tags = entry.tags.filter((tag) => !ranged.has(tag.toLowerCase())).slice(0, 4)
    .map((tag) => el('span', { class: 'tag' }, highlight(tag, words)));
  const categoryLabel = [type,
    (showCategory || entry.directions?.length > 1) && (entry.directions || [cat?.group]).join('、'),
    showCategory && cat?.name].filter(Boolean).join(' · ');
  return el('a', { class: 'entry spot', href: recordUrl(entry.id, back), dataset: { id: entry.id } },
    el('div', { class: 'card-top' }, el('span', {}, categoryLabel), evidenceBadge(index, entry)),
    el('h3', {}, entry.pinned ? el('span', { class: 'pin-badge' }, '置顶') : null, highlight(entry.title, words)),
    entry.summary ? el('p', { class: 'summary' }, highlight(entry.summary, words)) : null,
    facts.length ? el('div', { class: 'facts' }, facts) : null,
    tags.length ? el('div', { class: 'chips' }, tags) : null,
    el('div', { class: 'side' },
      el('span', { class: 'latin' }, 'No.' + pad(entry.no)),
      entry.date ? el('time', { datetime: entry.date }, formatDate(entry.date)) : null));
}
