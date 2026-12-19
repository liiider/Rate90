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
