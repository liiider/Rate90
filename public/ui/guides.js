(() => {
  'use strict';
  const html = document.documentElement;
  const en = html.lang === 'en';
  const theme = document.querySelector('[data-theme-toggle]');
  const meta = document.querySelector('meta[name="theme-color"]');
  const sync = () => {
    meta.content = html.dataset.theme === 'dark' ? '#050506' : '#f4f6fa';
    theme.setAttribute('aria-pressed', String(html.dataset.theme === 'light'));
  };
  theme.hidden = false;
  sync();
  theme.addEventListener('click', () => {
    html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('rate90.v2.theme', JSON.stringify(html.dataset.theme)); } catch {}
    sync();
  });

  if (location.protocol === 'file:') {
    for (const link of document.links) {
      if (link.protocol !== 'file:' || !link.pathname.endsWith('/')) continue;
      link.pathname += 'index.html';
      if (link.hasAttribute('data-app')) {
        link.hash = link.search.slice(1);
        link.search = '';
      }
    }
  }
  const compare = document.querySelector('[data-compare]');
  if (compare) {
    const list = document.getElementById('league-rates');
    const rows = [...list.children].map(node => ({node, values: JSON.parse(node.dataset.values)}));
    const reorder = () => {
      const index = Number(compare.value);
      const max = index === 1 ? 10 : 100;
      const unit = index === 0 ? '%' : '/' + max;
      const sorted = [...rows].sort((a, b) => b.values[index] - a.values[index] || b.values[1] - a.values[1]);
      for (const {node, values} of sorted) {
        const value = values[index];
        node.querySelector('strong').textContent = value.toFixed(1) + unit;
        node.querySelector('i').style.width = (value * 100 / max) + '%';
        list.append(node);
      }
      if (sorted.length) {
        const first = sorted[0].node;
        const name = first.querySelector('.g-comp').textContent;
        const metric = compare.selectedOptions[0].textContent;
        const value = first.querySelector('strong').textContent;
        list.nextElementSibling.textContent = en ? metric + ' · ' + name + ' leads at ' + value
          : '按' + metric + '排序，' + name + '排在首位，' + value;
      }
    };
    compare.parentElement.hidden = false;
    compare.addEventListener('change', reorder);
    if (compare.selectedIndex > 0) reorder();
  }

  const copy = document.querySelector('[data-share]');
  if (copy) {
    const permalink = (document.querySelector('[data-feed-url]') || document.querySelector('link[rel="canonical"]')).href;
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      const status = copy.nextElementSibling;
      try {
        await navigator.clipboard.writeText(permalink);
        status.textContent = en ? 'Copied' : '已复制';
      } catch {
        status.textContent = permalink;
      }
    });
  }
})();
