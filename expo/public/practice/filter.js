// Keep free text local. Only validated catalog choices travel with a shared link.
(() => {
  const box = document.querySelector('.finder');
  if (!box) return;
  const field = box.querySelector('input');
  const output = box.querySelector('output');
  const facets = box.querySelector('.facets');
  const share = document.querySelector('[data-share]');
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ı','i');
  const groups = Array.from(document.querySelectorAll('.finder ~ section'), section => {
    const heading = section.querySelector('h2');
    const label = heading?.textContent.split(' · ')[0];
    const entries = Array.from(section.querySelectorAll('li[data-format]'), node => ({
      node, text: normalize(node.textContent),
    }));
    return { section, heading, label, entries };
  });
  const all = groups.flatMap(group => group.entries);
  const filters = new Map();
  for (const [key,label] of Object.entries({subject:'All subjects',level:'All levels',format:'All formats'})) {
    const values = [...new Set(all.map(item => item.node.dataset[key]).filter(Boolean))].sort();
    if (values.length < 2) continue;
    const select = document.createElement('select');
    select.setAttribute('aria-label',label);
    select.add(new Option(label,''));
    for (const value of values) select.add(new Option(value,value));
    select.onchange = update;
    filters.set(key,select);
    facets.append(select);
  }
  function update() {
    const words = normalize(field.value).trim().split(/\s+/);
    const selected = [...filters].filter(([,select]) => select.value);
    const params = new URLSearchParams();
    for (const [key,select] of selected) params.set(key,select.value);
    const suffix = params.size ? '#filters?' + params.toString() : '';
    if (share) share.dataset.selection = suffix;
    if (!location.hash || location.hash.startsWith('#filters?')) {
      const next = location.pathname + location.search + suffix;
      if (location.hash !== suffix) history.replaceState(history.state,'',next);
    }
    let count = 0;
    for (const group of groups) {
      let matches = 0;
      for (const {node,text} of group.entries) {
        node.hidden = !words.every(word => text.includes(word)) ||
          !selected.every(([key,select]) => node.dataset[key] === select.value);
        if (!node.hidden) matches++;
      }
      group.section.hidden = !matches;
      if (group.heading) group.heading.textContent = group.label + ' · ' + matches;
      count += matches;
    }
    output.textContent = !all.length ? 'No public materials here yet. Browse the full resources catalog above.' :
      count ? count + (count === 1 ? ' result' : ' results') + (field.value.trim() ? ' · Shared links omit search text.' : '') :
      'No matches. Reset the filters or try another search.';
  }
  function restore() {
    const params = new URLSearchParams(location.hash.startsWith('#filters?') ? location.hash.slice(9) : '');
    for (const [key,select] of filters) {
      select.value = params.get(key) || '';
      if (!select.value) select.selectedIndex = 0;
    }
    update();
  }
  field.addEventListener('input',update);
  box.querySelector('button').addEventListener('click', () => {
    field.value = '';
    for (const select of filters.values()) select.selectedIndex = 0;
    update();
    field.focus();
  });
  window.addEventListener('hashchange',restore);
  box.hidden = false;
  restore();
})();
