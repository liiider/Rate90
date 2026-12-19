(async () => {
  'use strict';

  const {
    leagues,
    escapeHtml: e,
    readStore,
    writeStore,
    loadCatalog,
    loadMatchDetails,
    loadPlayersZh,
    ratingTier,
    isValidDate,
    cnDate,
    roundName,
    latestPlayedRound
  } = window.Rate90.catalog;

  const i18n = window.Rate90.i18n;
  const t = (key, vars) => i18n ? i18n.t(key, vars) : key;
  const teamLabel = team => i18n ? i18n.teamName(team) : (team?.zh || team?.en || '');
  const leagueShort = id => i18n ? i18n.leagueName(id, 'short') : (leagues[id]?.short || '全部赛事');

  const {
    icon,
    morphTo,
    defaultCrestSvg,
    leagueIcon,
    leagueRail,
    crest,
    detailHeroTags,
    promoRail,
    dialogHead
  } = window.Rate90.components;

  const { roundView, highlightsView, rankingsView, teamView } = window.Rate90.views;

  const $ = id => document.getElementById(id);
  const dialog = $('overlay');
  const localFile = location.protocol === 'file:';

  const routeParams = () => new URLSearchParams(localFile
    ? location.hash.slice(1) || location.search
    : location.search || location.hash.slice(1));

  function routeUrl(params) {
    const url = new URL(location.href);
    url.hash = '';
    url.search = '';
    if (localFile) url.hash = params.toString();
    else url.search = params.toString();
    return url.href;
  }

  function routeFromUrl(catalog = null) {
    const p = routeParams();
    const viewParam = p.get('view');
    const period = ['weekend', '7d'].includes(p.get('period')) ? p.get('period') : 'auto';
    const leagueOnly = Object.hasOwn(leagues, p.get('league')) && !['auto','7d','weekend'].includes(p.get('period'));
    const explicitList = viewParam || p.has('round') || p.has('date') || leagueOnly;
    const tab = ['highlights', 'rankings', 'team'].includes(viewParam) ? viewParam : explicitList ? 'matches' : 'highlights';
    const team = tab === 'team' ? (p.get('team') || '') : '';
    const sort = p.get('sort') || '';
    const linkedMatch = catalog?.byId.get(p.get('match'));
    const requested = p.get('league');
    const league = Object.hasOwn(leagues, requested) || requested === 'all' ? requested :
      (tab === 'matches' ? linkedMatch?.league ?? 'all' : 'all');
    const roundChoice = p.get('round');
    const explicitAll = tab === 'matches' && roundChoice === 'all';
    const explicitRound = tab === 'matches' && !explicitAll && roundChoice != null
      ? (catalog?.roundsByLeague[league]?.find(r => String(r) === roundChoice) ?? null)
      : null;
    const rawDate = tab === 'matches' && isValidDate(p.get('date')) ? p.get('date') : '';
    const future = tab === 'matches' && (roundChoice === 'next' || roundChoice === 'following' || viewParam === 'future' ||
      (rawDate && rawDate > window.Rate90.upcoming.day({ kickoff: Date.now() })));
    const date = tab === 'matches' && !explicitAll && explicitRound == null && roundChoice !== 'next' && roundChoice !== 'following' ? rawDate : '';
    let round = explicitRound;
    if (tab === 'matches' && !future && !explicitAll && !date && round == null) {
      if (!requested && linkedMatch) round = linkedMatch.round;
      else if (league !== 'all') round = latestPlayedRound(catalog, league);
    }
    return {
      tab,
      team,
      period,
      sort,
      league,
      round,
      allRounds: !future && !date && explicitAll,
      date,
      future: Boolean(future),
      horizon: roundChoice === 'following' || p.get('horizon') === '2' ? 2 : 1,
      match: p.get('match') || ''
    };
  }

  const state = {
    catalog: null,
    route: routeFromUrl(),
    peeked: new Set(),
    theme: readStore('theme', 'dark'),
    lang: i18n ? i18n.getLang() : 'zh',
    tz: i18n ? i18n.getTimeZone() : 'Asia/Shanghai',
    details: new Map(),
    pendingDetails: new Set()
  };

  let modal = null;
  let detailTab = { activeTab: 'lineups', pendingTab: '', tacticalSide: 'home' };
  const detailSession = Math.random().toString(36).slice(2);

  function applyTheme() {
    const isDark = state.theme === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark ? '#050506' : '#F4F6FA');
  }

  function syncShellCopy() {
    const skip = document.querySelector('.skip');
    if (skip) skip.textContent = t('skip');
    const brand = document.querySelector('.brand');
    if (brand) brand.setAttribute('aria-label', t('brandAria'));
    const tag = document.querySelector('.brand-tag');
    if (tag) tag.textContent = t('brandTag');
    const rail = $('league-rail');
    if (rail) rail.setAttribute('aria-label', t('leagueFilterAria'));
    const promo = $('promo-rail');
    if (promo) {
      promo.setAttribute('aria-label', t('promoAria'));
      promo.innerHTML = promoRail();
    }
    const footerNav = document.querySelector('.footer-links');
    if (footerNav) footerNav.setAttribute('aria-label', t('footerAria'));
    const englishGuide = $('english-guide');
    if (englishGuide) {
      englishGuide.textContent = state.lang === 'en' ? 'Replay Guide' : '英文回看指南';
      englishGuide.href = localFile ? './en/index.html' : './en/';
    }
    const aboutBtn = document.querySelector('.footer-links [data-act="about"]');
    if (aboutBtn) aboutBtn.textContent = t('about');
    const methodBtn = document.querySelector('.footer-links [data-act="method"]');
    if (methodBtn) methodBtn.textContent = t('method');
    const topNav = $('top-nav');
    if (topNav) {
      topNav.setAttribute('aria-label', t('mainNavAria'));
      const activeTab = state.route.tab === 'team' ? 'rankings' : state.route.tab;
      const labels = { matches: t('navMatches'), highlights: t('navHighlights'), rankings: t('navRankings') };
      for (const item of topNav.querySelectorAll('.top-nav-item')) {
        const val = item.dataset.val;
        if (labels[val]) item.textContent = labels[val];
        const isActive = val === activeTab;
        item.classList.toggle('active', isActive);
        if (isActive) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
      }
      syncTopNavGlider(Boolean(lastViewSig));
    }
  }

  function announce(msg) {
    $('live-status').textContent = msg;
  }

  const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const runningAnims = new WeakMap();
  const TAB_ORDER = { highlights: 0, matches: 1, rankings: 2, team: 3 };
  const DETAIL_TAB_ORDER = { radar: 0, lineups: 1, substitutes: 2, stats: 3, events: 4, tactics: 5 };

  function prefersReducedMotion() {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  }

  function animateSwap(el, { dx = 0, dy = 0, duration = 230, blur = 2.2, scale = 1 } = {}) {
    if (!el || typeof el.animate !== 'function') return;
    const prev = runningAnims.get(el);
    if (prev) {
      try { prev.cancel(); } catch {}
    }
    const reduced = prefersReducedMotion();
    const startTransform = scale !== 1
      ? 'translate3d(' + dx + 'px, ' + dy + 'px, 0) scale(' + scale + ')'
      : 'translate3d(' + dx + 'px, ' + dy + 'px, 0)';
    const endTransform = scale !== 1 ? 'translate3d(0, 0, 0) scale(1)' : 'translate3d(0, 0, 0)';
    const startFrame = reduced
      ? { opacity: 0.45 }
      : {
          opacity: 0,
          transform: startTransform,
          ...(blur > 0 ? { filter: 'blur(' + blur + 'px)' } : {})
        };
    const endFrame = reduced
      ? { opacity: 1 }
      : {
          opacity: 1,
          transform: endTransform,
          ...(blur > 0 ? { filter: 'blur(0px)' } : {})
        };
    const anim = el.animate([startFrame, endFrame], {
      duration: reduced ? 140 : duration,
      easing: reduced ? 'ease' : EASE_OUT
    });
    runningAnims.set(el, anim);
  }

  function positionGlider(container, glider, target, { insetRatio = 0, animate = true } = {}) {
    if (!container || !glider || !target) return;
    const width = target.offsetWidth;
    if (!width) return;
    const inset = width * insetRatio;
    const x = target.offsetLeft + inset;
    const w = Math.max(16, width - inset * 2);
    const y = target.offsetTop;
    const h = target.offsetHeight;
    const noAnim = !animate || prefersReducedMotion();
    if (noAnim) glider.classList.add('is-instant');
    glider.style.width = w.toFixed(1) + 'px';
    if (insetRatio === 0) glider.style.height = h.toFixed(1) + 'px';
    glider.style.transform = insetRatio === 0
      ? 'translate3d(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px, 0)'
      : 'translate3d(' + x.toFixed(1) + 'px, 0, 0)';
    container.classList.add('has-glider');
    if (noAnim) {
      void glider.offsetWidth;
      glider.classList.remove('is-instant');
    }
  }

  function syncTopNavGlider(animate = true) {
    const nav = $('top-nav');
    if (!nav) return;
    let glider = nav.querySelector('.nav-glider');
    if (!glider) {
      glider = document.createElement('span');
      glider.className = 'nav-glider';
      glider.setAttribute('aria-hidden', 'true');
      nav.prepend(glider);
    }
    const active = nav.querySelector('.top-nav-item.active');
    positionGlider(nav, glider, active, { insetRatio: 0, animate });
  }

  function syncDetailGlider(animate = true) {
    const tabs = $('match-facts')?.querySelector('.detail-tabs');
    if (!tabs) return;
    const glider = tabs.querySelector('.detail-tab-glider');
    const active = tabs.querySelector('.detail-tab.active');
    positionGlider(tabs, glider, active, { insetRatio: 0.2, animate });
  }

  window.addEventListener('resize', () => {
    syncTopNavGlider(false);
    syncDetailGlider(false);
  });

  let railMounted = false;
  let lastTopBarSig = '';
  let lastViewSig = '';
  let lastNavState = null;
  let pendingViewMotion = null;

  applyTheme();
  syncShellCopy();

  function tzPopoverHtml() {
    const opts = i18n?.timeZoneOptions ? i18n.timeZoneOptions() : [];
    return opts.map(opt => {
      const selected = opt.id === state.tz;
      return '<button type="button" class="tz-opt' + (selected ? ' is-selected' : '') + '" role="option" aria-selected="' + String(selected) + '" data-act="pickTz" data-val="' + e(opt.id) + '">' +
        '<span class="tz-opt-main">' +
          '<span class="tz-opt-label">' + e(opt.label) + '</span>' +
          (opt.isLocal ? '<span class="tz-opt-local">' + e(t('tzLocalTag')) + '</span>' : '') +
        '</span>' +
        '<span class="tz-opt-meta">' +
          '<span class="tz-opt-offset">' + e(opt.offset) + '</span>' +
          (selected ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') +
        '</span>' +
      '</button>';
    }).join('');
  }

  function renderTopBar() {
    const isDark = state.theme === 'dark';
    const lang = state.lang;
    const tz = state.tz;
    const sig = isDark + ':' + lang + ':' + tz;
    if (sig === lastTopBarSig) return;
    const bar = $('top-actions');
    const firstMount = !lastTopBarSig;
    if (firstMount) {
      bar.innerHTML =
        '<div class="tz-picker-wrap">' +
          '<button type="button" class="icon-btn tz-btn" id="tz-trigger" data-act="toggleTz" aria-expanded="false" aria-haspopup="listbox" aria-controls="tz-popover">' +
            icon('globe') + '<span class="tz-btn-label"></span>' +
          '</button>' +
          '<div class="tz-popover" id="tz-popover" hidden role="listbox"></div>' +
        '</div>' +
        '<button type="button" class="icon-btn lang-btn" data-act="lang"></button>' +
        '<button type="button" class="icon-btn" data-act="theme">' +
          icon(isDark ? 'sun' : 'moon') + '</button>';
    }
    lastTopBarSig = sig;
    const tzBtn = bar.querySelector('#tz-trigger');
    if (tzBtn) {
      const badge = i18n?.timeZoneBadge ? i18n.timeZoneBadge() : 'UTC+8';
      const labelEl = tzBtn.querySelector('.tz-btn-label');
      if (labelEl) labelEl.textContent = badge;
      const fullLabel = i18n?.timeZoneLabel ? i18n.timeZoneLabel() : badge;
      tzBtn.title = t('tzSwitchTitle') + ' · ' + fullLabel;
      tzBtn.setAttribute('aria-label', t('tzSwitchAria') + ' (' + fullLabel + ')');
    }
    const tzPop = bar.querySelector('#tz-popover');
    if (tzPop) {
      tzPop.setAttribute('aria-label', t('tzMenuAria'));
      tzPop.innerHTML = tzPopoverHtml();
    }
    const langBtn = bar.querySelector('[data-act="lang"]');
    if (langBtn) {
      langBtn.textContent = t('langBtnLabel');
      langBtn.title = t('langSwitchTitle');
      langBtn.setAttribute('aria-label', t('langSwitchAria'));
    }
    const themeButton = bar.querySelector('[data-act="theme"]');
    if (themeButton) {
      themeButton.title = isDark ? t('themeToLight') : t('themeToDark');
      themeButton.setAttribute('aria-label', t('themeAria'));
      if (!firstMount) morphTo(themeButton, isDark ? 'sun' : 'moon', 'smooth');
    }
  }

  function syncLeagueRail(league) {
    const rail = $('league-rail');
    if (!railMounted) {
      rail.innerHTML = leagueRail(league);
      railMounted = true;
      return;
    }
    const items = rail.querySelectorAll?.('.rail-item') || [];
    for (const item of items) {
      const active = item.dataset.val === league;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    }
  }

  function currentViewSig() {
    const r = state.route;
    return [r.tab, r.team, r.period, r.sort, r.league, r.round, r.allRounds, r.date, r.future, r.horizon, state.lang, state.tz].join('|');
  }

  function resolveViewMotion() {
    if (pendingViewMotion) {
      const m = pendingViewMotion;
      pendingViewMotion = null;
      return m;
    }
    if (!lastNavState) return null;
    const prev = lastNavState;
    const cur = state.route;
    if (prev.tab !== cur.tab) {
      const dir = (TAB_ORDER[cur.tab] ?? 0) >= (TAB_ORDER[prev.tab] ?? 0) ? 1 : -1;
      return { dx: dir * 16, dy: 0, duration: 220 };
    }
    if (prev.round !== cur.round && typeof prev.round === 'number' && typeof cur.round === 'number') {
      return { dx: cur.round > prev.round ? 14 : -14, dy: 0, duration: 200 };
    }
    return { dx: 0, dy: 8, duration: 200 };
  }

  const focusRails = new WeakMap();
  let releaseFocusRails = () => {};

  function initFocusRails() {
    const cleanups = [];
    document.querySelectorAll('[data-focus-rail]').forEach(rail => {
      const track = rail.querySelector('.focus-track');
      const cards = [...track.children];
      const hero = rail.dataset.focusRail === 'hero';
      let active = 0, pending = null, settleTimer;
      const metrics = () => {
        const max = Math.max(0,track.scrollWidth-track.clientWidth);
        const base = cards[0]?.offsetLeft || 0;
        const targets = cards.map(card => Math.max(0,Math.min(max,card.offsetLeft-base-(hero?(track.clientWidth-card.offsetWidth)/2:0))));
        return {max,targets};
      };
      const paint = () => {
        const {max,targets} = metrics();
        const left = Math.max(0,track.scrollLeft);
        const prev = max>1 && left>1, next = max>1 && left<max-1;
        rail.dataset.canPrev = String(prev);
        rail.dataset.canNext = String(next);
        rail.dataset.scrollable = String(max>1);
        if (pending === null) active = targets.reduce((best,x,i) => Math.abs(x-left)<Math.abs(targets[best]-left)?i:best,0);
        cards.forEach((card,i) => { card.dataset.active = String(i===active); });
        const count = rail.querySelector('.focus-rail-count');
        if (count) count.textContent = (active+1)+' / '+cards.length;
        rail.querySelector('[data-val="-1"]')?.toggleAttribute('disabled',!prev);
        rail.querySelector('[data-val="1"]')?.toggleAttribute('disabled',!next);
      };
      const settle = () => {
        clearTimeout(settleTimer);
        pending = null;
        paint();
      };
      const go = index => {
        const {targets,max} = metrics();
        if (max<=1) return;
        active = Math.max(0,Math.min(cards.length-1,index));
        pending = active;
        const left = targets[active];
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        track.scrollTo({left,behavior:reduce?'instant':'smooth'});
        paint();
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle,180);
      };
      const step = direction => {
        const {targets} = metrics();
        const position = pending === null ? track.scrollLeft : targets[pending];
        const index = direction>0 ? targets.findIndex(x => x>position+1) : targets.findLastIndex(x => x<position-1);
        if (index>=0) go(index);
      };
      const scroll = () => {
        // Native touch/trackpad and programmatic scroll share the same state.
        pending = null;
        paint();
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle,120);
      };
      const keydown = ev => {
        if (!['ArrowLeft','ArrowRight'].includes(ev.key) || metrics().max<=1) return;
        ev.preventDefault();
        step(ev.key==='ArrowRight'?1:-1);
      };
      const focusin = ev => {
        const card = ev.target.closest('[data-pick-id]');
        if (card && metrics().max>1) {
          const box = card.getBoundingClientRect(), viewport = track.getBoundingClientRect();
          if ((hero && cards.indexOf(card)!==active) || box.left<viewport.left-1 || box.right>viewport.right+1) go(cards.indexOf(card));
        }
      };
      const needsActivation = card => {
        if (metrics().max<=1) return false;
        const box = card.getBoundingClientRect(), viewport = track.getBoundingClientRect();
        return (hero && cards.indexOf(card)!==active) || box.left<viewport.left-1 || box.right>viewport.right+1;
      };
      // Prevent mouse focus from scrolling an exposed button into view before
      // click decides whether it switches cards or opens match details.
      track.addEventListener('pointerdown',ev => {
        const card = ev.target.closest('[data-pick-id]');
        if (ev.pointerType==='mouse' && card && needsActivation(card)) ev.preventDefault();
      });
      focusRails.set(rail,{step,activate(card) {
        if (needsActivation(card)) {
          go(cards.indexOf(card));
          return true;
        }
        return false;
      }});
      track.addEventListener('scroll',scroll,{passive:true});
      track.addEventListener('scrollend',settle);
      rail.addEventListener('keydown',keydown);
      // Only keyboard focus moves the track; pointer focus must not turn an edge click into a detail click.
      const keyboardFocus = ev => { if (ev.target.matches(':focus-visible')) focusin(ev); };
      track.addEventListener('focusin',keyboardFocus);
      const resize = () => { pending=null; paint(); };
      const observer = typeof ResizeObserver==='function' ? new ResizeObserver(resize) : null;
      observer?.observe(track);
      window.addEventListener('resize',resize);
      paint();
      cleanups.push(() => { clearTimeout(settleTimer); observer?.disconnect(); window.removeEventListener('resize',resize); });
    });
    releaseFocusRails = () => { cleanups.forEach(fn => fn()); releaseFocusRails=()=>{}; };
  }

  function render() {
    if (!state.catalog) return;
    window.Rate90.search?.sync(state);
    renderView();
    window.Rate90.search?.linkCards($('view'), state.lang);
    if (state.route.tab === 'highlights') initFocusRails();
  }

  function renderView() {
    releaseFocusRails();
    const isFocusHome = state.route.tab === 'highlights';
    document.body.classList.toggle('is-focus-home', isFocusHome);
    document.querySelector('.page-shell')?.classList.toggle('is-focus-home', isFocusHome);
    $('promo-rail').hidden = isFocusHome;
    syncShellCopy();
    renderTopBar();
    syncLeagueRail(state.route.tab === 'team' ? '' : state.route.league);
    const sig = currentViewSig();
    const shouldAnimate = Boolean(lastViewSig) && sig !== lastViewSig;
    const motion = shouldAnimate ? resolveViewMotion() : null;
    lastViewSig = sig;
    lastNavState = { ...state.route };

    const viewEl = $('view');
    if (state.route.tab === 'highlights') {
      document.title = state.route.league === 'all' ? (window.Rate90.search?.title(state.lang) || t('highlightsTitle') + ' · Rate90')
        : leagueShort(state.route.league) + (state.lang === 'en' ? ' Replay Picks | Rate90' : '无剧透回看推荐 | Rate90');
      viewEl.innerHTML = highlightsView(state);
      if (motion) animateSwap(viewEl, motion);
      return;
    }
    if (state.route.tab === 'rankings') {
      document.title = t('rankingsTitle') + ' · Rate90';
      viewEl.innerHTML = rankingsView(state);
      if (motion) animateSwap(viewEl, motion);
      return;
    }
    if (state.route.tab === 'team') {
      const tm = state.route.team ? state.catalog.team(state.route.team) : null;
      document.title = (tm ? teamLabel(tm) : t('rankingsTitle')) + ' · Rate90';
      viewEl.innerHTML = teamView(state);
      if (motion) animateSwap(viewEl, motion);
      return;
    }
    document.title = state.route.league === 'all'
      ? (state.lang === 'en' ? 'Best Football Matches to Watch · Spoiler-Free Ratings | Rate90' : '足球比赛回看推荐 · 无剧透观赏评分 | Rate90')
      : (state.lang === 'en' ? leagueShort(state.route.league) + ' Match Replays | Rate90' : leagueShort(state.route.league) + '比赛回看推荐 | Rate90');
    // Fixtures and the date picker use the upcoming feed. The highlights
    // homepage only needs completed games. Player names load with loadFacts().
    if ((state.catalog.prematchFile || state.route.future) && !state.catalog.prematch &&
        !state.previewLoading && !state.previewError) {
      state.previewLoading = true;
      window.Rate90.catalog.loadPrematch(state.catalog.prematchFile).then(data => {
        state.catalog.prematch = data;
      }).catch(() => {
        state.previewError = true;
      }).finally(() => {
        state.previewLoading = false;
        if (!viewEl.isConnected || !window.document || state.route.tab !== 'matches') return;
        const openCalendar = $('cal-popover');
        if (openCalendar && !openCalendar.hidden && openCalendar.dataset.ym) {
          const [year, month] = openCalendar.dataset.ym.split('-').map(Number);
          renderCalendar(year, month);
        } else {
          const menu = $('round-popover');
          const reopen = menu && !menu.hidden;
          render();
          if (reopen) toggleRoundMenu();
        }
      });
    }
    viewEl.innerHTML = roundView(state);
    if (motion) animateSwap(viewEl, motion);
  }

  function navigate(changes) {
    const p = new URLSearchParams();
    const routeLang = routeParams().get('lang');
    if (routeLang === 'en' || routeLang === 'zh') p.set('lang', routeLang);
    const tab = changes.tab ?? state.route.tab ?? 'matches';
    const league = changes.league ?? state.route.league;
    if (tab === 'highlights') {
      p.set('view', 'highlights');
      if (league && league !== 'all') p.set('league', league);
      const period = changes.period ?? state.route.period;
      if (period === 'weekend' || period === '7d') p.set('period', period);
    } else if (tab === 'rankings') {
      p.set('view', 'rankings');
      if (league && league !== 'all') p.set('league', league);
      const sort = changes.sort ?? (state.route.tab === 'rankings' ? state.route.sort : '');
      if (sort === 'avg') p.set('sort', 'avg');
    } else if (tab === 'team') {
      p.set('view', 'team');
      const team = changes.team ?? state.route.team;
      if (team) p.set('team', team);
      if (league && league !== 'all') p.set('league', league);
      const sort = changes.sort ?? (state.route.tab === 'team' ? state.route.sort : '');
      if (sort === 'date') p.set('sort', 'date');
    } else {
      p.set('view', 'matches');
      p.set('league', league);
      const date = changes.date ?? '';
      const future = Boolean(changes.future);
      const allRounds = Boolean(changes.allRounds);
      const round = changes.round;
      if (future && !date) p.set('round', (changes.horizon ?? state.route.horizon) === 2 ? 'following' : 'next');
      else if (future && date) p.set('view', 'future');
      else if (allRounds) p.set('round', 'all');
      else if (state.catalog.roundsByLeague[league].includes(round)) p.set('round', String(round));
      if (date) p.set('date', date);
    }
    history.pushState(null, '', routeUrl(p));
    state.route = routeFromUrl(state.catalog);
    dismissModal();
    render();
    if (changes.focus) $(changes.focus)?.focus();
  }

  function showDialog(html, labelledBy = 'dialog-title') {
    $('dialog-body').innerHTML = html;
    dialog.setAttribute('aria-labelledby', labelledBy);
    document.documentElement.classList.add('modal-open');
    if (!dialog.open) dialog.showModal();
  }

  function dismissModal() {
    modal = null;
    document.documentElement.classList.remove('modal-open');
    if (dialog.open) dialog.close();
  }

  function removeMatchFromUrl() {
    const p = routeParams();
    p.delete('match');
    if (state.route.tab === 'matches') {
      p.set('league', state.route.league);
      if (state.route.future && !state.route.date) p.set('round', state.route.horizon === 2 ? 'following' : 'next');
      else if (state.route.allRounds) p.set('round', 'all');
      else if (state.route.round != null) p.set('round', String(state.route.round));
    }
    history.replaceState(null, '', routeUrl(p));
    state.route = routeFromUrl(state.catalog);
    window.Rate90.search?.sync(state);
  }

  function closeModal() {
    dismissModal();
    if (!state.route.match) return;
    if (history.state?.rate90Detail === detailSession) {
      state.route = { ...state.route, match: '' };
      history.back();
    } else {
      removeMatchFromUrl();
    }
  }

  function openDetails(id) {
    const m = state.catalog.byId.get(id);
    if (!m) return;
    const p = routeParams();
    if (state.route.tab === 'matches') {
      p.set('league', state.route.league);
      if (state.route.future && !state.route.date) p.set('round', state.route.horizon === 2 ? 'following' : 'next');
      else if (state.route.allRounds) p.set('round', 'all');
      else if (state.route.round != null) p.set('round', String(state.route.round));
    }
    p.set('match', m.id);
    history.pushState({ rate90Detail: detailSession }, '', routeUrl(p));
    state.route = routeFromUrl(state.catalog);
    openModal('details', m.id);
  }

  function openModal(type, id = '') {
    if (type !== 'details' && modal?.type === 'details' && state.route.match) {
      removeMatchFromUrl();
    }
    modal = { type, id };
    window.Rate90.search?.sync(state);
    if (type === 'details') {
      const m = state.catalog?.byId.get(id);
      const hasRadar = Array.isArray(m?.radar) && m.radar.length === 6 && m.radar.every(Number.isFinite);
      detailTab = { activeTab: hasRadar ? 'radar' : 'lineups', pendingTab: '', tacticalSide: 'home' };
    }
    dialog.dataset.view = type;
    renderModal();
    dialog.scrollTop = 0;
    const scroller = dialog.querySelector('.dialog-scroll');
    if (scroller) scroller.scrollTop = 0;
    if (!dialog.contains(document.activeElement)) dialog.querySelector('[data-act="close"]')?.focus();
    if (type === 'details') loadFacts(id);
  }

  function refreshFacts(id, focusSelection = false, motion = null) {
    const m = state.catalog.byId.get(id);
    const box = $('match-facts');
    if (!m || !box) return;
    const loading = m.hasDetails && !state.details.has(id);
    const html = window.Rate90.renderMatchFacts(m, state.details.get(id), { ...detailTab, loading });

    const existingTabs = box.querySelector('.detail-tabs');
    const existingPanel = box.querySelector('.detail-panel');
    if (existingTabs && existingPanel) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const nextTabs = tpl.content.querySelector('.detail-tabs');
      const nextPanel = tpl.content.querySelector('.detail-panel');
      const curVals = [...existingTabs.querySelectorAll('.detail-tab')].map(b => b.dataset.val).join(',');
      const nextVals = nextTabs ? [...nextTabs.querySelectorAll('.detail-tab')].map(b => b.dataset.val).join(',') : '';
      if (nextTabs && nextPanel && curVals === nextVals) {
        const activeVal = nextTabs.querySelector('.detail-tab.active')?.dataset.val;
        for (const btn of existingTabs.querySelectorAll('.detail-tab')) {
          const isAct = btn.dataset.val === activeVal;
          btn.classList.toggle('active', isAct);
          btn.setAttribute('aria-selected', String(isAct));
        }
        existingPanel.replaceWith(nextPanel);
        syncDetailGlider(true);
        if (motion) {
          const target = motion.selector ? box.querySelector(motion.selector) : nextPanel;
          if (target) animateSwap(target, motion);
        }
        if (focusSelection) {
          const selector = detailTab.pendingTab ? '[data-act="cancelPeek"]' : '[role="tab"][aria-selected="true"]';
          box.querySelector(selector)?.focus();
        }
        return;
      }
    }

    box.innerHTML = html;
    syncDetailGlider(false);
    if (motion) {
      const target = motion.selector ? box.querySelector(motion.selector) : box.querySelector('.detail-panel');
      if (target) animateSwap(target, motion);
    }
    if (focusSelection) {
      const selector = detailTab.pendingTab ? '[data-act="cancelPeek"]' : '[role="tab"][aria-selected="true"]';
      box.querySelector(selector)?.focus();
    }
  }

  async function loadFacts(id) {
    const m = state.catalog.byId.get(id);
    if (!m?.hasDetails || state.details.has(id) || state.pendingDetails.has(id)) return;
    state.pendingDetails.add(id);
    try {
      const [detail] = await Promise.all([loadMatchDetails(id), loadPlayersZh()]);
      state.details.set(id, detail);
      if (modal?.type === 'details' && modal.id === id) {
        refreshFacts(id);
      }
    } catch {
      if (modal?.type === 'details' && modal.id === id) {
        $('match-facts').innerHTML = '<p class="match-note">' + e(t('detailsLoadError')) + ' ' +
          '<button type="button" class="text-btn" data-act="retryDetails" data-val="' + e(id) + '">' + e(t('retryLoad')) + '</button></p>';
      }
    } finally {
      state.pendingDetails.delete(id);
    }
  }

  function restoreRoute(force = false) {
    if (!state.catalog) return;
    const nextLang = i18n?.readLang();
    const langChanged = nextLang && nextLang !== state.lang;
    if (langChanged) {
      state.lang = nextLang;
      i18n.setLang(nextLang,{persist:false});
      railMounted = false;
    }
    const previous = state.route;
    state.route = routeFromUrl(state.catalog);
    const listChanged = force || langChanged || ['tab', 'team', 'period', 'sort', 'league', 'round', 'allRounds', 'date', 'future', 'horizon'].some(key => previous[key] !== state.route[key]);
    if (listChanged) render();
    const selected = state.catalog.byId.get(state.route.match);
    if (selected) openModal('details', selected.id);
    else if (listChanged || modal?.type === 'details') dismissModal();
    window.Rate90.search?.sync(state);
  }

  function renderModal() {
    if (!modal) return;
    const { type, id } = modal;

    if (type === 'about') {
      showDialog(dialogHead(t('about')) +
        '<div class="about-copy"><p>' + e(t('aboutBody')) + '</p></div>');
      return;
    }

    if (type === 'method') {
      const dims = Array.isArray(t('methodDims')) ? t('methodDims') : [];
      const dimRows = dims.map(([name, desc]) =>
        '<li class="method-dim">' +
          '<b>' + e(name) + '</b>' +
          '<small>' + e(desc) + '</small>' +
        '</li>'
      ).join('');
      showDialog(dialogHead(t('method')) +
        '<div class="dialog-scroll method-sheet">' +
          '<p class="method-lead">' + e(t('methodBody')) + '</p>' +
          '<h3 class="method-sub">' + e(t('methodTiersTitle')) + '</h3>' +
          '<div class="method-tiers">' +
            '<div class="method-tier">' +
              '<span class="score-block great" aria-hidden="true">8.0+</span>' +
              '<div><b>' + e(t('methodTierInferno')) + '</b><small>' + e(t('methodTierInfernoDesc')) + '</small></div>' +
            '</div>' +
            '<div class="method-tier">' +
              '<span class="score-block good" aria-hidden="true">4.5+</span>' +
              '<div><b>' + e(t('methodTierMid')) + '</b><small>' + e(t('methodTierMidDesc')) + '</small></div>' +
            '</div>' +
            '<div class="method-tier">' +
              '<span class="score-block low" aria-hidden="true">&lt;4.5</span>' +
              '<div><b>' + e(t('methodTierLow')) + '</b><small>' + e(t('methodTierLowDesc')) + '</small></div>' +
            '</div>' +
          '</div>' +
          '<h3 class="method-sub">' + e(t('methodDimsTitle')) + '</h3>' +
          '<ul class="method-dims">' + dimRows + '</ul>' +
        '</div>');
      return;
    }

    if (type === 'details') {
      const m = state.catalog.byId.get(id);
      if (!m) { closeModal(); return; }

      const homeName = teamLabel(m.home);
      const awayName = teamLabel(m.away);
      const mYmd = i18n?.matchDateYmd ? i18n.matchDateYmd(m) : m.date;
      const mHm = i18n?.matchTimeHm ? i18n.matchTimeHm(m) : m.time;
      const meta = [leagueShort(m.league), roundName(m.league, m.round), cnDate(mYmd), mHm].filter(Boolean);
      const rated = Number.isFinite(m.rating);
      const heroTags = detailHeroTags(m);
      const loading = m.hasDetails && !state.details.has(m.id);
      const facts = window.Rate90.renderMatchFacts(m, state.details.get(m.id), { ...detailTab, loading });

      const tierCls = ratingTier(m.rating).cls;
      showDialog(
        '<div class="dialog-scroll">' +
          '<div class="detail-hero detail-hero-' + tierCls + (heroTags ? ' has-hero-tags' : '') + '">' +
            '<div class="detail-eyebrow">' + leagueIcon(m.league, 'detail-ic') + '<span class="detail-meta">' + e(meta.join(' · ')) + '</span></div>' +
            '<h2 id="dialog-title" class="sr">' + e(t('matchVs', { home: homeName, away: awayName })) + '</h2>' +
            '<div class="duel-stage">' +
              '<div class="duel-club">' + crest(m.home, 'lg') + '<b>' + e(homeName) + '</b></div>' +
              '<div class="detail-plaque ' + tierCls + '" aria-label="' + e(rated ? t('ratingAria', { score: m.rating.toFixed(1) }) : t('noRating')) + '">' +
                '<div class="plaque-num">' + (rated ? m.rating.toFixed(1) + '<small>/10</small>' : '—') + '</div></div>' +
              '<div class="duel-club">' + crest(m.away, 'lg') + '<b>' + e(awayName) + '</b></div>' +
            '</div>' +
            heroTags +
          '</div>' +
          '<div class="detail-content">' +
            '<div id="match-facts">' + facts + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="detail-footer">' +
          '<div class="detail-footer-actions">' +
            '<button type="button" class="btn detail-confirm" data-act="close" autofocus>' + e(t('done')) + '</button>' +
          '</div>' +
        '</div>'
      );
      syncDetailGlider(false);
    }
  }

  const copyTimers = new WeakMap();

  async function copyMatchLink(matchId, button, pick = false) {
    const m = state.catalog.byId.get(matchId);
    if (!m) return;
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('lang', state.lang);
    url.searchParams.set('league', m.league);
    url.searchParams.set('round', m.round);
    url.searchParams.set('match', m.id);
    if (pick) {
      url.searchParams.delete('league');
      url.searchParams.delete('round');
    }
    const replay = window.Rate90.search?.match(m.id, state.lang);
    const shareUrl = !localFile && replay ? new URL(replay, location.href).href : routeUrl(url.searchParams);
    try {
      const text = pick ? [i18n.teamName(m.home) + ' vs ' + i18n.teamName(m.away) + ' · ' + t('focusRating') + ' ' + m.rating.toFixed(1), window.Rate90.views.focusReason(m), t('focusGuide'), shareUrl].join('\n') : shareUrl;
      await navigator.clipboard.writeText(text);
      if ($('live-status')) $('live-status').textContent = t('copiedLink');
      if ($('share-feedback')) $('share-feedback').textContent = t('copiedLink');
      if (button) {
        const feedback = button.parentElement.querySelector('.focus-copy-status');
        if (feedback) feedback.textContent = t('copiedLink');
        morphTo(button, 'check', 'snappy');
        clearTimeout(copyTimers.get(button));
        copyTimers.set(button, setTimeout(() => {
          morphTo(button, 'link', 'smooth');
          if (feedback) feedback.textContent = '';
        }, 1800));
      }
    } catch {
      if ($('share-feedback')) $('share-feedback').textContent = shareUrl;
      if ($('live-status')) $('live-status').textContent = t('focusCopyFailed');
      const feedback = button?.parentElement.querySelector('.focus-copy-status');
      if (feedback) feedback.textContent = t('focusCopyFailed');
    }
  }

  dialog.addEventListener('toggle', ev => {
    const target = ev.target;
    if (target?.matches?.('details.match-disclosure')) {
      morphTo(target.querySelector(':scope > summary'), target.open ? 'down' : 'right', 'snappy');
    }
  }, true);

  dialog.addEventListener('cancel', ev => { ev.preventDefault(); closeModal(); });
  dialog.addEventListener('wheel', ev => {
    const scroller = ev.target.closest?.('.detail-panel, .dialog-scroll, .modal-list, .dialog-inner');
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) {
      ev.preventDefault();
      return;
    }
    const atTop = scroller.scrollTop <= 0 && ev.deltaY < 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 && ev.deltaY > 0;
    if (atTop || atBottom) ev.preventDefault();
  }, { passive: false });
  dialog.addEventListener('click', ev => {
    if (ev.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) {
        closeModal();
      }
    }
  });

  function matchDayTiers(league) {
    const map = new Map();
    const list = league === 'all' ? state.catalog.matches : state.catalog.matches.filter(m => m.league === league);
    for (const m of list) {
      const ymd = i18n?.matchDateYmd ? i18n.matchDateYmd(m) : m.date;
      if (!ymd) continue;
      const cur = map.get(ymd);
      const next = Number.isFinite(m.rating) ? (m.rating >= 8 ? 3 : 2) : 1;
      if (!cur || next > cur) map.set(ymd, next);
    }
    const feed=state.catalog.prematch;
    const today=window.Rate90.upcoming.day({kickoff:Date.now()});
    if (feed) for (const g of [...feed.rounds.flatMap(r=>r.games),...(feed.extra||[])]) {
      const date=window.Rate90.upcoming.day(g);
      if ((league==='all' || league===g.league) && !map.has(date)) map.set(date, date > today ? 4 : 1);
    }
    return map;
  }

  function closeTzMenu() {
    const pop = $('tz-popover');
    if (pop) pop.hidden = true;
    const trigger = $('tz-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function toggleTzMenu() {
    const pop = $('tz-popover');
    const trigger = $('tz-trigger');
    if (!pop || !trigger) return;
    const willOpen = pop.hidden;
    if (!willOpen) { closeTzMenu(); return; }
    closeCalendar();
    closeRoundMenu();
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  }

  function closeCalendar() {
    const pop = $('cal-popover');
    if (pop) pop.hidden = true;
    const trigger = document.querySelector('[data-act="toggleCal"]');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function closeRoundMenu() {
    const pop = $('round-popover');
    if (pop) pop.hidden = true;
    const trigger = $('round-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  }

  function toggleRoundMenu() {
    const pop = $('round-popover');
    const trigger = $('round-trigger');
    if (!pop || !trigger) return;
    const willOpen = pop.hidden;
    if (!willOpen) { closeRoundMenu(); return; }
    closeCalendar();
    closeTzMenu();
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    const target = pop.querySelector('.round-opt.is-selected');
    target?.scrollIntoView?.({ block: 'nearest' });
  }

  function renderCalendar(year, month) {
    const pop = $('cal-popover');
    if (!pop || !state.catalog) return;
    pop.dataset.ym = year + '-' + month;
    const tiers = matchDayTiers(state.route.league);
    const selected = state.route.date;
    const first = new Date(Date.UTC(year, month, 1));
    const startPad = (first.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const prev = new Date(Date.UTC(year, month - 1, 1));
    const next = new Date(Date.UTC(year, month + 1, 1));
    const prevVal = prev.getUTCFullYear() + '-' + String(prev.getUTCMonth() + 1).padStart(2, '0');
    const nextVal = next.getUTCFullYear() + '-' + String(next.getUTCMonth() + 1).padStart(2, '0');

    const cells = [];
    for (let i = 0; i < startPad; i++) cells.push('<span class="cal-empty" aria-hidden="true"></span>');
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      const tier = tiers.get(ymd) || 0;
      const cls = ['cal-day', tier === 4 ? 'is-future' : tier === 3 ? 'is-high' : tier === 2 ? 'is-rated' : tier === 1 ? 'is-scheduled' : 'is-rest',
        ymd === selected ? 'is-selected' : ''].filter(Boolean).join(' ');
      const title = tier === 4 ? t('calTierFuture') : tier === 3 ? t('calTierHigh') : tier === 2 ? t('calTierRated') : tier === 1 ? t('calTierScheduled') : t('calTierRest');
      cells.push('<button type="button" class="' + cls + '" data-act="pickDate" data-val="' + ymd + '" title="' + ymd + ' · ' + e(title) + '">' +
        '<span>' + d + '</span>' + (tier ? '<i class="cal-dot" aria-hidden="true"></i>' : '') + '</button>');
    }

    const weekdays = (t('calWeekdays') || ['一', '二', '三', '四', '五', '六', '日'])
      .map(w => '<span>' + e(w) + '</span>').join('');
    const monthTitle = i18n ? i18n.formatMonthYear(year, month) : (year + '年 ' + (month + 1) + '月');

    pop.innerHTML =
      '<div class="cal-head">' +
        '<button type="button" class="cal-nav" data-act="calMonth" data-val="' + prevVal + '" aria-label="' + e(t('calPrevMonth')) + '">' + icon('left') + '</button>' +
        '<strong>' + e(monthTitle) + '</strong>' +
        '<button type="button" class="cal-nav" data-act="calMonth" data-val="' + nextVal + '" aria-label="' + e(t('calNextMonth')) + '">' + icon('right') + '</button>' +
      '</div>' +
      '<div class="cal-weekdays">' + weekdays + '</div>' +
      '<div class="cal-grid">' + cells.join('') + '</div>' +
      '<div class="cal-foot">' +
        '<span class="cal-legend"><i class="cal-swatch high"></i>8.0+</span>' +
        '<span class="cal-legend"><i class="cal-swatch rated"></i>' + e(t('calLegendRated')) + '</span>' +
        '<span class="cal-legend"><i class="cal-swatch future"></i>' + e(t('calLegendFuture')) + '</span>' +
        (selected ? '<button type="button" class="cal-clear" data-act="clearDate">' + e(t('calClear')) + '</button>' : '') +
      '</div>';
  }

  function toggleCalendar() {
    const pop = $('cal-popover');
    const trigger = document.querySelector('[data-act="toggleCal"]');
    if (!pop || !trigger) return;
    const willOpen = pop.hidden;
    if (!willOpen) { closeCalendar(); return; }
    closeRoundMenu();
    closeTzMenu();
    const seed = state.route.date || state.catalog.defaultMatchDate || new Date().toISOString().slice(0, 10);
    const [y, m] = seed.split('-').map(Number);
    renderCalendar(y, m - 1);
    pop.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    if (state.catalog.prematchFile && !state.catalog.prematch && !state.previewLoading) {
      state.previewLoading = true;
      window.Rate90.catalog.loadPrematch(state.catalog.prematchFile).then(data => {
        state.catalog.prematch = data;
        if (!pop.hidden && pop.dataset.ym) {
          const [cy, cm] = pop.dataset.ym.split('-').map(Number);
          renderCalendar(cy, cm);
        }
      }).catch(() => {}).finally(() => { state.previewLoading = false; });
    }
  }

  document.addEventListener('error', ev => {
    const img = ev.target;
    if (img?.tagName === 'IMG' && img.closest?.('.crest')) {
      const box = img.closest('.crest');
      box.classList.remove('has-img');
      box.classList.add('is-fallback');
      box.innerHTML = defaultCrestSvg();
    }
  }, true);

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      if ($('tz-popover')?.hidden === false) {
        closeTzMenu();
        $('tz-trigger')?.focus();
      } else if ($('round-popover')?.hidden === false) {
        closeRoundMenu();
        $('round-trigger')?.focus();
      } else if ($('cal-popover')?.hidden === false) {
        closeCalendar();
        document.querySelector('[data-act="toggleCal"]')?.focus();
      }
    }
  });

  document.addEventListener('click', async ev => {
    const tzpop = $('tz-popover');
    if (tzpop && !tzpop.hidden && !ev.target.closest('.tz-picker-wrap')) closeTzMenu();
    const pop = $('cal-popover');
    if (pop && !pop.hidden && !ev.target.closest('.date-picker-wrap')) closeCalendar();
    const rpop = $('round-popover');
    if (rpop && !rpop.hidden && !ev.target.closest('.round-jump')) closeRoundMenu();
    const pickCard = ev.target.closest('[data-pick-id]');
    const rail = ev.target.closest('[data-focus-rail]');
    if (ev.target.closest('a[data-act="details"]') && (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button > 0)) return;
    if (pickCard && focusRails.get(rail)?.activate(pickCard)) { ev.preventDefault(); return; }
    if (pickCard?.classList.contains('focus-stage-card') && !ev.target.closest('button,a')) {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && pickCard.contains(selection.anchorNode)) return;
      pickCard.querySelector('[data-act="details"]').click();
      return;
    }
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const { act, val } = btn.dataset;

    if (!state.catalog && act !== 'skip') return;
    if (btn.matches('a[data-act="details"]')) ev.preventDefault();
    switch (act) {
      case 'focusStep':
        focusRails.get(rail)?.step(Number(val));
        break;
      case 'skip':
        ev.preventDefault();
        $('main').focus();
        break;
      case 'home':
        ev.preventDefault();
        navigate({ tab: 'highlights', league: 'all', period: 'auto' });
        break;
      case 'nav':
        if (val === 'matches') {
          navigate({ tab: 'matches', league: state.route.league, round: null, allRounds: false, date: '', future: false });
        } else if (val === 'highlights') {
          navigate({ tab: 'highlights', league: state.route.league, period: state.route.period });
        } else if (val === 'rankings') {
          navigate({ tab: 'rankings', league: state.route.league, sort: '' });
        }
        break;
      case 'period':
        navigate({ tab: 'highlights', league: state.route.league, period: val });
        break;
      case 'rankSort':
        navigate({ tab: 'rankings', league: state.route.league, sort: val });
        break;
      case 'teamSort':
        navigate({ tab: 'team', team: state.route.team, league: state.route.league, sort: val });
        break;
      case 'team':
        navigate({ tab: 'team', team: val, league: state.route.league, sort: '' });
        break;
      case 'backRankings':
        navigate({ tab: 'rankings', league: state.route.league, sort: '' });
        break;
      case 'focusLeague':
        navigate({ tab: 'matches', league: val, round: null, allRounds: false, date: '', future: false });
        break;
      case 'league':
        if (state.route.tab === 'highlights' || state.route.tab === 'rankings') {
          navigate({ tab: state.route.tab, league: val });
        } else if (state.route.tab === 'team') {
          navigate({ tab: 'rankings', league: val });
        } else {
          navigate({ tab: 'matches', league: val, round: null, allRounds: false, date: '', future: false });
        }
        break;
      case 'retryPreview':
        state.previewError=false;
        render();
        break;
      case 'toggleRoundMenu':
        toggleRoundMenu();
        break;
      case 'pickRound':
        closeRoundMenu();
        chooseRound(val, 'round-trigger');
        break;
      case 'prevRound':
        pendingViewMotion = { dx: -16, dy: 0, duration: 210 };
        chooseRound(val, 'round-trigger');
        break;
      case 'nextRound':
        pendingViewMotion = { dx: 16, dy: 0, duration: 210 };
        chooseRound(val, 'round-trigger');
        break;
      case 'toggleCal':
        toggleCalendar();
        break;
      case 'calMonth': {
        const [y, m] = val.split('-').map(Number);
        const direction = btn.getAttribute('aria-label');
        renderCalendar(y, m - 1);
        $('cal-popover').querySelector('[aria-label="' + direction + '"]')?.focus();
        break;
      }
      case 'pickDate':
        closeCalendar();
        if (isValidDate(val)) navigate({date:val,focus:'cal-trigger'});
        break;
      case 'clearDate':
        closeCalendar();
        navigate({date:'',focus:'cal-trigger'});
        break;
      case 'details':
        openDetails(val);
        break;
      case 'method':
      case 'about':
        openModal(act);
        break;
      case 'detailTab':
        if (modal?.type === 'details') {
          const prevKey = detailTab.pendingTab || detailTab.activeTab;
          const dir = (DETAIL_TAB_ORDER[val] ?? 0) >= (DETAIL_TAB_ORDER[prevKey] ?? 0) ? 1 : -1;
          if (val === 'radar' || val === 'lineups' || val === 'substitutes' || state.peeked.has(modal.id + '/' + val)) {
            detailTab = { ...detailTab, activeTab: val, pendingTab: '' };
          } else {
            detailTab = { ...detailTab, pendingTab: val };
          }
          const motion = val === prevKey ? null
            : detailTab.pendingTab ? { dx: 0, dy: 6, duration: 200, blur: 2, scale: 0.99 }
            : val === 'radar' ? null
            : { dx: dir * 10, dy: 0, duration: 240, blur: 2.5, scale: 0.992 };
          refreshFacts(modal.id, true, motion);
        }
        break;
      case 'confirmPeek':
        if (modal?.type === 'details' && val === detailTab.pendingTab && ['stats','events','tactics'].includes(val)) {
          state.peeked.add(modal.id + '/' + val);
          detailTab = { ...detailTab, activeTab: val, pendingTab: '' };
          refreshFacts(modal.id, true, { dx: 0, dy: 8, duration: 200 });
        }
        break;
      case 'tacticalSide':
        if (modal?.type === 'details' && detailTab.activeTab === 'tactics' && !detailTab.pendingTab &&
            (val === 'home' || val === 'away') && detailTab.tacticalSide !== val) {
          detailTab.tacticalSide = val;
          refreshFacts(modal.id, false, {
            dx: val === 'away' ? 12 : -12,
            dy: 0,
            duration: 180,
            selector: '.coach-timeline, .tactics-empty'
          });
          $('match-facts').querySelector('[data-act="tacticalSide"][aria-pressed="true"]')?.focus();
        }
        break;
      case 'cancelPeek':
        if (modal?.type === 'details') {
          detailTab = { ...detailTab, pendingTab: '' };
          refreshFacts(modal.id, true, { dx: 0, dy: 6, duration: 170 });
        }
        break;
      case 'close':
        closeModal();
        break;
      case 'retryDetails':
        await loadFacts(val);
        break;
      case 'copyPick':
        await copyMatchLink(val, btn, true);
        break;
      case 'copyLink':
        await copyMatchLink(val, btn);
        break;
      case 'toggleTz':
        toggleTzMenu();
        break;
      case 'pickTz':
        closeTzMenu();
        if (val && i18n) {
          state.tz = i18n.setTimeZone(val);
          render();
          if (modal) renderModal();
          announce(t('tzSwitched', { tz: i18n.timeZoneLabel() }));
          $('tz-trigger')?.focus();
        }
        break;
      case 'lang':
        state.lang = state.lang === 'zh' ? 'en' : 'zh';
        if (i18n) i18n.setLang(state.lang);
        if (routeParams().has('lang')) {
          const params=routeParams();
          params.set('lang',state.lang);
          history.replaceState(history.state,'',routeUrl(params));
        }
        railMounted = false;
        render();
        if (modal) renderModal();
        announce(t('langSwitched'));
        break;
      case 'theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        writeStore('theme', state.theme);
        applyTheme();
        renderTopBar();
        break;
    }
  });

  function chooseRound(value, focus = 'round-picker') {
    if (value === 'next' || value === 'following') {
      navigate({ future: true, horizon: value === 'following' ? 2 : 1, focus });
      return;
    }
    if (value === 'all') {
      navigate({ allRounds: true, round: null, focus });
      return;
    }
    if (value === 'current') {
      navigate({ allRounds: false, round: null, focus });
      return;
    }
    const round = state.catalog.roundsByLeague[state.route.league].find(r => String(r) === value);
    if (round != null) navigate({ round, allRounds: false, focus });
  }

  document.addEventListener('change', ev => {
    if (ev.target.id==='date-picker' && (!ev.target.value || isValidDate(ev.target.value))) {
      navigate({date:ev.target.value,focus:'date-picker'});
    } else if (ev.target.id==='round-picker') chooseRound(ev.target.value);
  });

  window.addEventListener('popstate', () => restoreRoute());
  window.addEventListener('storage', ev => {
    if (!state.catalog) return;
    if (ev.key === 'rate90.v2.lang') {
      const next = i18n?.readLang() ?? (readStore('lang', 'zh') === 'en' ? 'en' : 'zh');
      if (next !== state.lang) {
        state.lang = next;
        if (i18n) i18n.setLang(next,{persist:false});
        railMounted = false;
        render();
        if (modal) renderModal();
      }
    } else if (ev.key === 'rate90.v2.tz' && i18n) {
      const nextTz = i18n.readTimeZone();
      if (nextTz !== state.tz) {
        state.tz = nextTz;
        i18n.setTimeZone(nextTz, { persist: false });
        render();
        if (modal) renderModal();
      }
    }
  });

  try {
    state.catalog = await loadCatalog();
    restoreRoute(true);
  } catch {
    const preview = $('view').querySelector('.g-preview');
    if (preview) {
      const notice = document.createElement('p');
      notice.className = 'g-note';
      notice.textContent = t('loadError');
      preview.prepend(notice);
    } else {
      $('view').innerHTML = '<div class="state-card">' + e(t('loadError')) + '</div>';
    }
  }
})();
