(() => {
  'use strict';

  const { escapeHtml: e, leagues, ratingTier, cnDate, roundName } = window.Rate90.catalog;
  const i18n = window.Rate90.i18n;
  const t = (key, vars) => i18n ? i18n.t(key, vars) : key;
  const teamLabel = team => i18n ? i18n.teamName(team) : (team?.zh || team?.en || '');
  const leagueShort = id => i18n ? i18n.leagueName(id, 'short') : (leagues[id]?.short || '全部赛事');
  const leagueFull = id => i18n ? i18n.leagueName(id, 'name') : (leagues[id]?.name || '全部赛事');

  // Morphicons-compatible icon definitions (24x24 optical stroke grid)
  const morphDefs = {
    sun: [
      ['circle', { cx: 12, cy: 12, r: 3.8 }],
      ['path', { d: 'M12 2.75v2M12 19.25v2M5.46 5.46l1.41 1.41M17.13 17.13l1.41 1.41M2.75 12h2M19.25 12h2M5.46 18.54l1.41-1.41M17.13 6.87l1.41-1.41' }]
    ],
    moon: 'M20.2 14.3A8.1 8.1 0 1 1 9.7 3.8a6.6 6.6 0 0 0 10.5 10.5Z',
    external: 'M14 5h5v5M19 5l-9.5 9.5M10.5 6.5H6.8A1.8 1.8 0 0 0 5 8.3v8.9A1.8 1.8 0 0 0 6.8 19h8.9a1.8 1.8 0 0 0 1.8-1.8v-3.7',
    check: 'M5 12.6 9.6 17.2 19.2 7.2',
    link: 'M10.2 13.8a4.3 4.3 0 0 0 6.1 0l2.2-2.2a4.3 4.3 0 0 0-6.1-6.1l-1.2 1.2M13.8 10.2a4.3 4.3 0 0 0-6.1 0l-2.2 2.2a4.3 4.3 0 0 0 6.1 6.1l1.2-1.2',
    right: 'M9.5 6.5 15 12l-5.5 5.5',
    down: 'M6.5 9.5 12 15l5.5-5.5'
  };

  const paths = {
    arrowRight: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    history: '<path d="M3.5 11.5a8.5 8.5 0 1 1 2.1 5.7M3.5 5.5v6h6M12 7.8v4.5l3 1.9"/>',
    undo: '<path d="M5 10.5h9a4.5 4.5 0 0 1 0 9h-2M5 10.5l4-4M5 10.5l4 4"/>',
    left: '<path d="M14.5 6.5 9 12l5.5 5.5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.8 9.2h16.4M3.8 14.8h16.4M12 3.5a12.5 12.5 0 0 1 0 17M12 3.5a12.5 12.5 0 0 0 0 17"/>',
    close: '<path d="m7 7 10 10M7 17 17 7"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
    tagDot: '<circle cx="12" cy="12" r="3.5"/>'
  };

  // Unified tactical-editorial geometric glyph system (24x24 grid, 1.7px uniform stroke)
  const styleArt = {
    'heavyweights': [
      'duel',
      '<path d="M12 3.5 20 8v5.5c0 4-3.3 6.5-8 7.8-4.7-1.3-8-3.8-8-7.8V8l8-4.5Z"/><path d="M12 3.5v17.8M8.2 11.2 12 8.5l3.8 2.7"/>',
      '两队上赛季均进入欧冠八强或五大联赛前二。'
    ],
    'rivalry': [
      'duel',
      '<path d="M5 5v14M19 5v14M13.5 5.5 9.8 12h4.4l-3.7 6.5"/>',
      '这对老对手又碰面了。'
    ],
    'talisman': [
      'attack',
      '<path d="M12 3.2 14.3 9.7 20.8 12l-6.5 2.3L12 20.8l-2.3-6.5L3.2 12l6.5-2.3L12 3.2Z"/>',
      '有一名球员在决定比赛走向的时刻格外抢眼。'
    ],
    'flashpoint-player': [
      'duel',
      '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8"/><path d="M12 2.8v2.7M12 18.5v2.7M2.8 12h2.7M18.5 12h2.7"/>',
      '一名球员在多个改变局面的瞬间成为焦点，表现起伏很大。'
    ],
    'contested-call': [
      'duel',
      '<rect x="7" y="4.2" width="10" height="15.6" rx="1.8" transform="rotate(-11 12 12)"/><path d="m5 19 14-14"/>',
      '赛后独立裁判评议认定，本场有关键判罚出错。'
    ],
    'var-spotlight': [
      'duel',
      '<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M8.5 20h7M12 16.5V20M8 9.2l1.8 3.6 1.8-3.6M14.2 12.8V9.2h1.6a1.1 1.1 0 0 1 0 2.2h-1.6"/>',
      '一次涉及进球、点球或红牌的复核值得回看。'
    ],
    'end-to-end': [
      'rhythm',
      '<path d="M4.5 8.5h15m-3.6-3.5 3.6 3.5-3.6 3.5M19.5 15.5h-15m3.6-3.5-3.6 3.5 3.6 3.5"/>',
      '双方在多个时段互有攻势，都能把球打到危险区域。'
    ],
    'team-move': [
      'attack',
      '<circle cx="5.5" cy="17.5" r="2"/><circle cx="12" cy="6.2" r="2"/><circle cx="18.5" cy="15.5" r="2"/><path d="m6.6 15.7 4.2-7.6m2.4.1 4.1 5.6M7.5 17.2l9-1.4"/>',
      '留意多人连续传递打穿防线的那次配合。'
    ],
    'keeper-show': [
      'defense',
      '<path d="M4 19V7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V19"/><path d="M7.5 17c1.2-4.2 4.3-6.8 8.8-7.4M13.5 7.7l3 1.9-2 2.9"/>',
      '高难度扑救接连出现，门线上的表现值得看。'
    ],
    'late-drama': [
      'rhythm',
      '<circle cx="12" cy="13" r="7.5"/><path d="M9.5 3h5M12 5.5V3M12 13V8.2M12 13l4.2 2.4"/>',
      '比赛进入尾声时局面依然紧，门前还有连续机会。'
    ],
    'highlight-reel': [
      'attack',
      '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3Z"/>',
      '短时间内连续出现值得回看的镜头。'
    ]
  };

  const morphInstances = new WeakMap();
  const morphState = new WeakMap();

  function morphPathData(name) {
    const def = morphDefs[name];
    if (!def) return '';
    if (window.Morphicons?.canonicalD) {
      try { return window.Morphicons.canonicalD(def); } catch {}
    }
    if (typeof def === 'string') return def;
    return def.map(([tag, a]) => {
      if (tag === 'path') return a.d;
      if (tag === 'circle') {
        const { cx, cy, r } = a;
        return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      }
      return '';
    }).join(' ');
  }

  function icon(name) {
    if (Object.hasOwn(morphDefs, name)) {
      return '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path class="morph-path" data-morph="' + e(name) + '" d="' + morphPathData(name) + '"/></svg>';
    }
    const body = paths[name] || styleArt[name]?.[1] || '';
    const sw = styleArt[name] ? '1.65' : '1.75';
    return '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  }

  function morphTo(container, name, preset = 'snappy') {
    const pathEl = container?.querySelector?.('.morph-path');
    if (!pathEl || !Object.hasOwn(morphDefs, name)) return;
    const current = morphState.get(pathEl) || pathEl.dataset.morph;
    if (current === name) return;
    morphState.set(pathEl, name);
    pathEl.dataset.morph = name;

    if (window.Morphicons?.createMorph) {
      let instance = morphInstances.get(pathEl);
      if (!instance) {
        try {
          instance = window.Morphicons.createMorph(pathEl, morphDefs[current] || morphDefs[name], {
            reducedMotion: 'user',
            strokeWidth: 1.75
          });
          morphInstances.set(pathEl, instance);
        } catch {
          pathEl.setAttribute('d', morphPathData(name));
          return;
        }
      }
      try {
        instance.morphTo(morphDefs[name], preset);
        return;
      } catch {}
    }
    pathEl.setAttribute('d', morphPathData(name));
  }

  function badgeSource(path, small = true) {
    const asset = small && window.Rate90.search?.badge?.(path);
    return './ui/' + e(asset || path);
  }

  function leagueIcon(id, size = '') {
    const l = leagues[id];
    if (!l) return '';
    return '<span class="league-ic ' + size + '" aria-hidden="true"><img src="' + badgeSource('leagues/' + l.image) + '" alt=""></span>';
  }

  function leagueRail(selected) {
    const ids = ['all', ...Object.keys(leagues)];
    const items = ids.map(id => {
      const active = selected === id;
      const mark = id === 'all' ? '<span class="rail-all-ic" aria-hidden="true">' + icon('grid') + '</span>' : leagueIcon(id, 'rail-ic');
      return '<button type="button" class="rail-item' + (active ? ' active' : '') + '" aria-pressed="' + active + '" data-act="league" data-val="' + id + '" title="' + e(leagueFull(id)) + '">' +
        mark + '<span class="rail-label">' + e(leagueShort(id)) + '</span></button>';
    });
    return '<nav class="rail-nav" aria-label="' + e(t('leagueListAria')) + '">' + items.join('') + '</nav>';
  }

  function defaultCrestSvg() {
    return '<svg class="crest-fallback-svg" aria-hidden="true" viewBox="0 0 24 24" fill="none">' +
      '<path class="shield-fill" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8-4.4-1.8-7.6-5-7.6-9.8V5.6L12 2.4Z"/>' +
      '<path class="shield-half" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8V2.4Z"/>' +
      '<path class="shield-stroke" d="M12 2.4 19.6 5.6v6.2c0 4.8-3.2 8-7.6 9.8-4.4-1.8-7.6-5-7.6-9.8V5.6L12 2.4Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
      '<circle class="shield-core" cx="12" cy="11.2" r="2.7" stroke="currentColor" stroke-width="1.3"/>' +
    '</svg>';
  }

  function crest(team, size = '') {
    const hasImg = Boolean(team.crest);
    return '<span class="crest ' + size + (hasImg ? ' has-img' : ' is-fallback') + '" aria-hidden="true">' +
      (hasImg ? '<img src="' + badgeSource('crests/' + team.crest, size === 'card' || size === 'sm') + '" alt="" loading="lazy" decoding="async">' : defaultCrestSvg()) +
      '</span>';
  }

  function scoreBlock(rating) {
    if (!Number.isFinite(rating)) {
      return '<span class="score-block upcoming" aria-label="' + e(t('noRating')) + '">—</span>';
    }
    const tier = ratingTier(rating);
    return '<span class="score-block ' + tier.cls + '" aria-label="' + e(t('ratingAria', { score: rating.toFixed(1) })) + '">' +
      rating.toFixed(1) +
    '</span>';
  }

  function scoreMini(rating) {
    if (!Number.isFinite(rating)) return '<span class="mini-score upcoming">—</span>';
    const tier = ratingTier(rating);
    return '<span class="mini-score ' + tier.cls + '">' + rating.toFixed(1) + '</span>';
  }

  function styleTagPills(m, withNames = false) {
    const ids = (m.styleIds || []).filter(id => Object.hasOwn(styleArt, id));
    if (!ids.length) return '';
    const tags = ids.map(id => {
      const [tone, , fallbackDesc] = styleArt[id];
      const zhLabel = m.styles[m.styleIds.indexOf(id)];
      const label = e(i18n ? i18n.styleLabel(id, zhLabel) : zhLabel);
      const description = i18n ? i18n.styleDesc(id) || fallbackDesc : fallbackDesc;
      const tipAttr = withNames ? ' title="' + label + '"' : ' data-tip="' + label + '"';
      const pill = '<span class="style-tag style-' + tone + '" role="img" aria-label="' + label + '"' + tipAttr + '>' + icon(id) + '</span>';
      return withNames ? '<li>' + pill + '<span><b>' + label + '</b><small>' + e(description) + '</small></span></li>' : pill;
    });
    return withNames ? '<ul class="reason-list">' + tags.join('') + '</ul>' :
      '<span class="style-tags icon-tags">' + tags.join('') + '</span>';
  }

  function detailHeroTags(m) {
    const ids = (m.styleIds || []).filter(id => Object.hasOwn(styleArt, id));
    if (!ids.length) return '';
    const items = ids.map(id => {
      const [tone, , fallbackDesc] = styleArt[id];
      const zhLabel = m.styles[m.styleIds.indexOf(id)];
      const label = e(i18n ? i18n.styleLabel(id, zhLabel) : zhLabel);
      const description = i18n ? i18n.styleDesc(id) || fallbackDesc : fallbackDesc;
      return '<span class="hero-tag style-' + tone + '" tabindex="0" aria-label="' + label + ': ' + e(description) + '">' +
        icon(id) +
        '<span class="hero-tag-tip" role="tooltip"><b>' + label + '</b><small>' + e(description) + '</small></span>' +
      '</span>';
    }).join('');
    return '<div class="detail-hero-tags" aria-label="' + e(t('matchTagsAria')) + '">' + items + '</div>';
  }

  function canWatch(m) {
    return m.status === 'finished' || (m.status == null && Number.isFinite(m.rating));
  }

  function cardTierClass(rating, isHero) {
    if (!Number.isFinite(rating)) return ' is-upcoming';
    if (rating >= 9.0) return ' tier-inferno';
    if (rating >= 8.0) return ' tier-focus';
    if (isHero) return ' tier-highlights';
    if (rating < 4.5) return ' is-low';
    return '';
  }

  function matchCard(m, { showLeagueIcon, showCompetition = false, isHero, showTags = true } = {}) {
    const meta = leagueShort(m.league) + ' · ' + roundName(m.league, m.round);
    const ymd = i18n?.matchDateYmd ? i18n.matchDateYmd(m) : m.date;
    const hm = i18n?.matchTimeHm ? i18n.matchTimeHm(m) : m.time;
    const time = cnDate(ymd) + (hm ? ' ' + hm : '');
    const crestSize = isHero ? 'hero' : 'card';
    const tags = showTags ? styleTagPills(m) : '';
    const popover = scorePopover(m);
    return '<article class="match-card' + (isHero ? ' is-hero' : '') + (tags ? ' has-tags' : '') + cardTierClass(m.rating, isHero) + '">' +
      (Number.isFinite(m.rating) && (m.rating >= 8 || isHero) ? '<span class="card-glow" aria-hidden="true"></span>' : '') +
      '<button type="button" class="card-details" data-act="details" data-val="' + e(m.id) + '">' +
        '<span class="card-main">' +
          '<span class="card-time">' + (showLeagueIcon ? leagueIcon(m.league, 'card-ic') : '') +
            '<span class="card-meta">' +
              (showCompetition ? '<span class="competition">' + e(meta) + '</span>' : '') +
              '<span class="time-val">' + e(time) + '</span>' +
              (tags ? '<span class="card-tags-inline">' + tags + '</span>' : '') +
            '</span>' +
          '</span>' +
          '<span class="side home"><span class="team-name">' + e(teamLabel(m.home)) + '</span>' + crest(m.home, crestSize) + '</span>' +
          '<span class="vs">vs</span>' +
          '<span class="side away">' + crest(m.away, crestSize) + '<span class="team-name">' + e(teamLabel(m.away)) + '</span></span>' +
          '<span class="card-score' + (popover ? ' has-radar' : '') + '">' + scoreBlock(m.rating) + popover + '</span>' +
        '</span>' +
      '</button>' +
    '</article>';
  }

  function miniMatchRow(m) {
    const ymd = i18n?.matchDateYmd ? i18n.matchDateYmd(m) : m.date;
    const hm = i18n?.matchTimeHm ? i18n.matchTimeHm(m) : m.time;
    return '<button type="button" class="mini-row" data-act="details" data-val="' + e(m.id) + '">' +
      '<span class="mini-info">' +
        '<strong>' + e(teamLabel(m.home)) + ' vs ' + e(teamLabel(m.away)) + '</strong>' +
        '<small>' + e(leagueShort(m.league)) + ' · ' + e(cnDate(ymd)) + (hm ? ' ' + e(hm) : '') + '</small>' +
      '</span>' +
      scoreMini(m.rating) +
    '</button>';
  }

  let radarGradSeq = 0;

  // A separate, compact presentation keeps the detail radar unchanged.
  function focusRadarSvg(m, { mini = false } = {}) {
    const valid = Array.isArray(m.radar) && m.radar.length === 6 && m.radar.every(Number.isFinite);
    const values = valid ? m.radar.map(v => Math.max(0, Math.min(100, v))) : null;
    const w = mini ? 86 : 340, h = mini ? 64 : 176, r = mini ? 27 : 52;
    const cx = w / 2, cy = h / 2;
    const point = (i, ratio) => {
      const angle = (i * 60 - 90) * Math.PI / 180;
      return [cx + Math.cos(angle) * r * ratio, cy + Math.sin(angle) * r * ratio];
    };
    const pair = p => p.map(v => v.toFixed(2)).join(',');
    const hex = ratio => Array.from({length:6}, (_,i) => pair(point(i, ratio))).join(' ');
    const top = new Set(values ? values.map((v,i) => ({v,i})).filter(x => x.v > 0).sort((a,b) => b.v-a.v || a.i-b.i).slice(0,2).map(x => x.i) : []);
    const rings = [0.5,1].map(n => '<polygon class="focus-radar-ring" points="'+hex(n)+'"/>').join('');
    const axes = Array.from({length:6}, (_,i) => {
      const [x,y] = point(i,1);
      return '<line class="focus-radar-axis" x1="'+cx+'" y1="'+cy+'" x2="'+x+'" y2="'+y+'"/>';
    }).join('');
    const id = 'focus-radar-' + (++radarGradSeq);
    const points = values?.map((v,i) => pair(point(i,v/100))).join(' ');
    const sheen = !mini && m.rating >= 9 && points;
    const defs = points ? '<defs><radialGradient id="'+id+'" cx="32%" cy="25%" r="82%">'+
      '<stop class="focus-radar-light" stop-opacity="'+(mini?'.26':'.78')+'"/><stop offset="1" class="focus-radar-tint" stop-opacity=".22"/></radialGradient>'+
      (sheen ? '<clipPath id="'+id+'-clip"><polygon points="'+points+'"/></clipPath>'+
        '<linearGradient id="'+id+'-shine"><stop stop-color="white" stop-opacity="0"/><stop offset=".5" stop-color="white" stop-opacity=".38"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>' : '')+'</defs>' : '';
    const polygon = points ? '<polygon class="focus-radar-shape" points="'+points+'" fill="url(#'+id+')"/>' : '';
    const sweep = sheen ? '<g clip-path="url(#'+id+'-clip)"><rect class="focus-radar-sheen" x="0" y="0" width="32" height="'+h+'" fill="url(#'+id+'-shine)"/></g>' : '';
    const dots = !mini && values ? [...top].map(i => {
      const [x,y] = point(i,values[i]/100);
      return '<g transform="translate('+x+' '+y+')"><circle class="focus-radar-halo" r="6.2"/><circle class="focus-radar-peak" r="2.8"/></g>';
    }).join('') : '';
    const dims = t('radarDims');
    const labels = mini ? '' : (Array.isArray(dims) ? dims.map(d => d[1]) : t('focusRadarAxes')).map((label,i) => {
      const vertical = i === 0 || i === 3;
      const [px,y] = point(i, vertical ? 1.24 : 1.22);
      const x = px + (vertical ? 0 : i < 3 ? 3 : -3);
      return '<text class="focus-radar-label'+(top.has(i)?' is-top':'')+'" x="'+x+'" y="'+y+'" text-anchor="'+(vertical?'middle':i<3?'start':'end')+'" dominant-baseline="middle">'+e(label)+'</text>';
    }).join('');
    return '<svg class="focus-radar'+(mini?' is-mini':'')+'" viewBox="0 0 '+w+' '+h+'" '+(mini?'aria-hidden="true"':'role="img" aria-label="'+e(t('radarTitle'))+'"')+'>'+defs+rings+axes+polygon+sweep+dots+labels+'</svg>';
  }

  function radarSvg(m, { w = 300, h = 212, r = 68, compact = false, animate = false } = {}) {
    const vals = m?.radar;
    if (!Array.isArray(vals) || vals.length !== 6 || !vals.every(Number.isFinite)) return '';
    const dims = Array.isArray(t('radarDims')) ? t('radarDims') : [
      ['门前杀机', '门前杀机'], ['全程高能', '全程高能'], ['悬念迭起', '悬念迭起'],
      ['精彩对攻', '精彩对攻'], ['攻防节奏', '攻防节奏'], ['高光瞬间', '高光瞬间']
    ];
    const cx = w / 2;
    const cy = h / 2 + 2;
    const heroMode = !compact && r >= 100;
    const originAttr = animate ? ' style="transform-origin:' + cx.toFixed(1) + 'px ' + cy.toFixed(1) + 'px"' : '';
    const rankedIdx = vals.map((v, idx) => ({ v, idx })).sort((a, b) => b.v - a.v || a.idx - b.idx);
    const top2 = new Set(rankedIdx.slice(0, 2).map(x => x.idx));
    const isInferno = Number.isFinite(m.rating) && m.rating >= 9.0;
    const pt = (i, ratio) => {
      const ang = (-90 + i * 60) * Math.PI / 180;
      return [cx + Math.cos(ang) * r * ratio, cy + Math.sin(ang) * r * ratio];
    };
    const hex = ratio => [0, 1, 2, 3, 4, 5].map(i => pt(i, ratio).map(v => v.toFixed(1)).join(',')).join(' ');
    const dataPts = vals.map((v, i) => pt(i, Math.max(0.12, Math.min(1, v / 100))));
    const poly = dataPts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');
    const ringRatios = heroMode ? [0.25, 0.5, 0.75, 1] : [0.34, 0.67, 1];
    const arenaHex = heroMode ? '<polygon class="radar-arena" points="' + hex(1) + '"/>' : '';
    const rings = ringRatios.map((ratio, idx) =>
      '<polygon class="radar-ring' + (idx === ringRatios.length - 1 ? ' is-outer' : '') + '" points="' + hex(ratio) + '"/>'
    ).join('');
    const spokes = [0, 1, 2, 3, 4, 5].map(i => {
      const [x, y] = pt(i, 1);
      return '<line class="radar-spoke" x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
    }).join('');
    const dots = heroMode
      ? ''
      : dataPts.map(([x, y], i) => {
          const rad = compact ? 2.1 : 2.8;
          const delay = 185 + i * 34;
          const dotStyle = animate
            ? ' style="transform-origin:' + x.toFixed(1) + 'px ' + y.toFixed(1) + 'px;animation-delay:' + delay + 'ms"'
            : '';
          return '<circle class="radar-dot" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + rad + '"' + dotStyle + '/>';
        }).join('');
    const offset = compact ? 15 : heroMode ? 26 : 22;
    const labels = dims.map((pair, i) => {
      const ang = (-90 + i * 60) * Math.PI / 180;
      const lx = cx + Math.cos(ang) * (r + offset);
      const ly = cy + Math.sin(ang) * (r + offset);
      const anchor = i === 0 || i === 3 ? 'middle' : (i === 1 || i === 2 ? 'start' : 'end');
      const dy = i === 0 ? (heroMode ? '-3' : '-3') : i === 3 ? (heroMode ? '13' : '12') : '5';
      const isTop = top2.has(i);
      const fontSize = compact ? 10 : heroMode ? (isTop ? 15.5 : 13) : 12;
      const label = compact ? pair[1] : pair[0];
      const lblStyle = animate ? ' style="animation-delay:' + (80 + i * 28) + 'ms"' : '';
      return '<text class="radar-label' + (isTop ? ' is-top' : '') + '" x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) +
        '" dy="' + dy + '" text-anchor="' + anchor + '" font-size="' + fontSize + '"' + lblStyle + '>' + e(label) + '</text>';
    }).join('');
    const gradId = heroMode ? 'r90-rg-' + (++radarGradSeq) : '';
    const clipId = heroMode && isInferno ? 'r90-cp-' + radarGradSeq : '';
    const sheenId = heroMode && isInferno ? 'r90-sh-' + radarGradSeq : '';
    const defs = heroMode
      ? (isInferno
          ? '<defs>' +
              '<linearGradient id="' + gradId + '" x1="0.10" y1="0.06" x2="0.90" y2="0.94">' +
                '<stop offset="0" stop-color="var(--radar-shine)" stop-opacity="0.72"/>' +
                '<stop offset="0.28" stop-color="var(--radar-core)" stop-opacity="0.56"/>' +
                '<stop offset="0.68" stop-color="var(--radar-mid)" stop-opacity="0.46"/>' +
                '<stop offset="1" stop-color="var(--radar-edge)" stop-opacity="0.54"/>' +
              '</linearGradient>' +
              '<linearGradient id="' + sheenId + '" x1="0" y1="0.18" x2="1" y2="0.82">' +
                '<stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>' +
                '<stop offset="0.38" stop-color="#FFFFFF" stop-opacity="0"/>' +
                '<stop offset="0.49" stop-color="#FFFDF5" stop-opacity="0.62"/>' +
                '<stop offset="0.55" stop-color="#FEF08A" stop-opacity="0.22"/>' +
                '<stop offset="0.64" stop-color="#FFFFFF" stop-opacity="0"/>' +
                '<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>' +
              '</linearGradient>' +
              '<clipPath id="' + clipId + '"><polygon points="' + poly + '"/></clipPath>' +
            '</defs>'
          : '<defs><radialGradient id="' + gradId + '" cx="0.5" cy="0.5" r="0.58">' +
              '<stop offset="0" stop-color="var(--radar-core)" stop-opacity="0.20"/>' +
              '<stop offset="0.52" stop-color="var(--radar-mid)" stop-opacity="0.38"/>' +
              '<stop offset="1" stop-color="var(--radar-edge)" stop-opacity="0.56"/>' +
            '</radialGradient></defs>')
      : '';
    const fillAttr = heroMode ? ' fill="url(#' + gradId + ')"' : '';
    const sheenLayer = heroMode && isInferno
      ? '<g clip-path="url(#' + clipId + ')">' +
          '<rect class="radar-sheen" x="' + (cx - r * 2.1).toFixed(1) + '" y="' + (cy - r * 1.3).toFixed(1) +
            '" width="' + (r * 4.2).toFixed(1) + '" height="' + (r * 2.6).toFixed(1) + '" fill="url(#' + sheenId + ')"/>' +
        '</g>'
      : '';
    const roleAttr = compact ? 'aria-hidden="true"' : 'role="img" aria-label="' + e(t('radarAria')) + '"';
    return '<svg class="radar-svg' + (isInferno ? ' is-inferno' : '') + (heroMode ? ' is-hero' : '') + (animate ? ' is-animated' : '') + '" viewBox="0 0 ' + w + ' ' + h + '" style="max-width:' + w + 'px" ' + roleAttr + '>' +
      defs +
      '<g class="radar-grid"' + originAttr + '>' + arenaHex + rings + spokes + '</g>' +
      '<g class="radar-shape"' + originAttr + '><polygon class="radar-area" points="' + poly + '"' + fillAttr + '/>' + sheenLayer + '</g>' +
      dots + labels + '</svg>';
  }

  function scorePopover(m) {
    if (!Number.isFinite(m?.rating) || !Array.isArray(m?.radar) || m.radar.length !== 6) return '';
    const svg = radarSvg(m, { w: 224, h: 164, r: 50, compact: true });
    if (!svg) return '';
    return '<span class="score-popover" aria-hidden="true">' +
      '<span class="popover-head">' +
        '<span class="popover-verdict">' + e(t('radarTitle')) + '</span>' +
        '<span class="popover-score">' + m.rating.toFixed(1) + '</span>' +
      '</span>' +
      svg +
    '</span>';
  }

  function promoRail() {
    const pillars = Array.isArray(t('promoPillars')) ? t('promoPillars') : [];
    return '<div class="promo-card">' +
      '<div class="promo-kicker">' + e(t('promoKicker')) + '</div>' +
      '<h2 class="promo-title">' + e(t('promoTitle')) + '</h2>' +
      '<ul class="promo-pillars">' +
        pillars.map(line => '<li><span class="promo-dot" aria-hidden="true"></span><span>' + e(line) + '</span></li>').join('') +
      '</ul>' +
      '<div class="promo-foot">' +
        '<span class="promo-scope">' + e(t('promoScope')) + '</span>' +
        '<button type="button" class="promo-how" data-act="method">' + e(t('promoHow')) + '</button>' +
      '</div>' +
    '</div>';
  }

  function matchVerdict(m) {
    if (!Number.isFinite(m?.rating)) return null;
    if (m.rating >= 9.0) return { label: t('verdictInferno'), cls: 'is-inferno' };
    if (m.rating >= 8.0) return { label: t('verdictFull'), cls: 'is-full' };
    if (m.rating >= 4.5 || (m.styleIds || []).includes('highlight-reel')) return { label: t('verdictHighlights'), cls: 'is-hl' };
    return { label: t('verdictSkip'), cls: 'is-skip' };
  }

  function dialogHead(title, eyebrow = '') {
    return '<div class="dialog-head">' +
      '<div>' +
        (eyebrow ? '<div class="dialog-eyebrow">' + e(eyebrow) + '</div>' : '') +
        (title ? '<h2 id="dialog-title">' + e(title) + '</h2>' : '') +
      '</div>' +
      '<button type="button" class="icon-btn" data-act="close" aria-label="' + e(t('close')) + '" title="' + e(t('close')) + '">' + icon('close') + '</button>' +
    '</div>';
  }

  window.Rate90.components = {
    icon,
    morphTo,
    defaultCrestSvg,
    leagueIcon,
    leagueRail,
    crest,
    scoreBlock,
    scoreMini,
    styleTagPills,
    detailHeroTags,
    matchCard,
    canWatch,
    miniMatchRow,
    radarSvg,
    focusRadarSvg,
    promoRail,
    matchVerdict,
    dialogHead
  };
})();
