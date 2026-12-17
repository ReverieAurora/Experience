// Presets use taxonomy IDs. Inline options carry their label through review and publication.
export function inlineOptionName(id) {
  if (typeof id !== 'string' || !id.startsWith('custom:')) return '';
  const name = id.slice(7);
  return name.length <= 40 && name === name.trim() && !/[\u0000-\u001f\u007f]/.test(name) ? name : '';
}

export function validArticleOption(id, options) {
  return id === undefined || id === '' || !!inlineOptionName(id) || !!options?.some(option => option.id === id);
}

export function includeInlineOption(options, id) {
  const name = inlineOptionName(id);
  if (name && !options.some(option => option.id === id)) options.push({id,name});
}

// Explicit directions are peers. Only legacy articles inherit a category direction.
export function articleDirections(entry, taxonomy) {
  let ids = entry.directionIds;
  if (ids === undefined) {
    const category = taxonomy.categories.find(c => c.id === entry.category);
    const legacy = category?.direction || taxonomy.directions.find(d => d.name === category?.group)?.id;
    const extras = entry.extraDirectionIds === undefined ? [] : entry.extraDirectionIds;
    if (!legacy || !Array.isArray(extras)) return [];
    ids = [legacy, ...extras];
  }
  if (!Array.isArray(ids)) return [];
  const selected = new Set(ids);
  const ordered = taxonomy.directions.filter(d => selected.has(d.id)).map(d => d.id);
  return ordered.length === selected.size ? ordered : [];
}
