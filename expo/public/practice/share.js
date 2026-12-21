(() => {
  const host = document.querySelector('[data-share]');
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  if (!host || !canonical) return;
  const button = document.createElement('button');
  const status = document.createElement('span');
  button.type = 'button';
  button.textContent = host.dataset.share;
  status.setAttribute('role', 'status');
  host.append(button, status);
  button.onclick = async () => {
    const url = canonical + (host.dataset.selection || "");
    status.textContent = '';
    if (navigator.share) {
      try {
        await navigator.share({ title: document.title, url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = host.dataset.done;
    } catch {
      window.prompt(host.dataset.copy, url);
    }
  };
})();
