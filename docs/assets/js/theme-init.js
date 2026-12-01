// Runs before first paint so the page never flashes the wrong theme.
(() => {
  let theme = null;
  try { theme = localStorage.getItem('robotics-field-notes.theme'); } catch { /* storage blocked */ }
  if (theme !== 'day' && theme !== 'night') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
  document.documentElement.dataset.theme = theme;
})();
