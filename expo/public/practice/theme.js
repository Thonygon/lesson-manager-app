(() => {
  const key = 'masterClassioThemePreference';
  const root = document.documentElement;
  const media = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  try { choice = localStorage.getItem(key); } catch {}
  function apply() {
    const dark = choice === 'dark' || (choice !== 'light' && media.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('[data-theme-toggle]')?.setAttribute('aria-pressed', String(dark));
  }
  apply();
  media.addEventListener?.('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    const toggle = document.querySelector('[data-theme-toggle]');
    if (!toggle) return;
    toggle.hidden = false;
    toggle.onclick = () => {
      choice = root.dataset.theme === 'dark' ? 'light' : 'dark';
      apply();
      try { localStorage.setItem(key, choice); } catch {}
    };
  });
})();
