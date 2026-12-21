(() => {
  let choice;
  try { choice = localStorage.getItem('masterClassioThemePreference'); } catch {}
  const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.addEventListener('error', event => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.hasAttribute('data-cover')) {
      img.removeAttribute('data-cover');
      img.src = '/practice/useme5.png';
    }
  }, true);
})();
