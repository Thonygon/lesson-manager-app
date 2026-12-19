// Search the rendered list only. The complete directory remains usable without JavaScript.
(() => {
  const box = document.querySelector('.finder');
  if (!box) return;
  const field = box.querySelector('input');
  const output = box.querySelector('output');
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i');
  const groups = Array.from(document.querySelectorAll('main section'), section => {
    const heading = section.querySelector('h2');
    const label = heading ? heading.textContent.split(' · ')[0] : '';
    const entries = Array.from(section.querySelectorAll('li'), node => ({
      node, text: normalize(label + ' ' + node.textContent),
    }));
    return { section, heading, label, entries };
  });
  function update() {
    const words = normalize(field.value).trim().split(/\s+/);
    let count = 0;
    for (const group of groups) {
      let matches = 0;
      for (const item of group.entries) {
        item.node.hidden = !words.every(word => item.text.includes(word));
        if (!item.node.hidden) matches++;
      }
      group.section.hidden = matches === 0;
      if (group.heading) group.heading.textContent = group.label + ' · ' + matches;
      count += matches;
    }
    output.textContent = count ? count + (count === 1 ? ' result' : ' results') : 'No matches. Try a different topic or clear the filter.';
  }
  field.addEventListener('input', update);
  box.querySelector('button').addEventListener('click', () => {
    field.value = '';
    update();
    field.focus();
  });
  box.hidden = false;
  update();
})();
