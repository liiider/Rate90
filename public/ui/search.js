(() => {
  'use strict';
  // Only advertise routes built from this deployment. Old snapshots, unpublished
  // matches and file:// copies keep working through the original app router.
  const file = location.protocol === 'file:';
  const routes = JSON.parse(document.getElementById('guide-routes')?.textContent || '{}');
  const title = lang => lang === 'en' ? 'Spoiler-Free Football Match Ratings & Replay Picks | Rate90'
    : '足球回看推荐｜欧冠与五大联赛无剧透评分 | Rate90';
  function guide(kind, id, lang) {
    const slug = routes[kind]?.[id];
    return typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug)
      ? './' + lang + '/' + kind + '/' + slug + '/' + (file ? 'index.html' : '') : '';
  }
  const match = (id, lang) => guide('matches', id, lang);
  const badge = path => routes.badges?.[path] || path;

  function linkCards(root, lang) {
    if (!routes.matches) return;
    const controls = root.querySelector('[data-focus] .dock-controls');
    const night = document.querySelector('#replay-guides a[href*="/last-night/"]');
    if (controls && night && !controls.querySelector('.night-shortcut')) {
      const link = document.createElement('a');
      link.className = 'night-shortcut';
      link.href = night.href;
      link.textContent = lang === 'en' ? 'Last night →' : '昨晚回看 →';
      controls.append(link);
    }
    if (file) return;
    for (const button of root.querySelectorAll('button[data-act="details"]')) {
      const url = match(button.dataset.val, lang);
      if (!url) continue;
      const a = document.createElement('a');
      for (const {name, value} of button.attributes) {
        if (name !== 'type') a.setAttribute(name, value);
      }
      a.href = url;
      a.append(...button.childNodes);
      button.replaceWith(a);
    }
  }

  function sync({route, lang, catalog}) {
    const directory = document.getElementById('replay-guides');
    if (directory && routes.matches) {
      const label = lang === 'en' ? 'Spoiler-free replay guides' : '无剧透回看指南';
      directory.setAttribute('aria-label', label);
      directory.querySelector('strong').textContent = label;
      for (const a of directory.querySelectorAll('a[data-en]')) {
        a.dataset.zh ||= a.textContent;
        a.textContent = a.dataset[lang];
        a.setAttribute('href', a.getAttribute('href').replace(/^\.\/(zh|en)\//, './' + lang + '/')
          .replace(/\/(index\.html)?$/, file ? '/index.html' : '/'));
      }
    }
    const feed = document.getElementById('ratings-feed');
    if (feed) feed.href = './feed-' + lang + '.xml';
    const logo = document.querySelector('a.brand');
    if (file && logo) logo.href = './index.html';
    const canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical || file) return;
    const m = catalog?.byId.get(route.match);
    let path = m && match(m.id, lang);
    if (!path && route.tab === 'team') path = guide('teams', route.team, lang);
    if (!path && route.tab === 'rankings') path = './' + lang + '/rankings/';
    const round = routes.rounds?.[route.league + '/' + route.round];
    if (!path && route.tab === 'matches' && new URLSearchParams(location.search).get('round') === String(route.round) &&
        typeof round === 'string' && /^leagues\/[a-z0-9-]+\/\d{4}-\d{2}\/matchday-\d+\/$/.test(round)) {
      path = './' + lang + '/' + round;
    }
    if (!path && route.league !== 'all') path = guide('leagues', route.league, lang);
    if (!path && route.period === 'weekend') path = './' + lang + '/weekend/';
    if (!path) path = lang === 'en' ? './en/' : './';
    const base = 'https://r90.liderrr.cc/';
    canonical.href = new URL(path, base).href;
    for (const a of document.querySelectorAll('link[rel="alternate"][hreflang]')) {
      const locale = a.hreflang === 'en' ? 'en' : 'zh';
      const tail = path.replace(/^\.\/(zh\/|en\/)?/, '');
      a.href = new URL(!tail && locale === 'zh' ? './' : './' + locale + '/' + tail, base).href;
    }
  }
  window.Rate90.search = {badge, match, title, sync, linkCards};
})();
