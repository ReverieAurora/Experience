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
