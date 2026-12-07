(() => {
  'use strict';
  const {leagues, roundName, dateSpan, cnDate, sortMatches, pickHeroIds, latestPlayedRound, ratingTier, escapeHtml: e} = window.Rate90.catalog;
  const {matchCard, leagueIcon, crest, icon, canWatch} = window.Rate90.components;
  const i18n = window.Rate90.i18n;
  const t = (key, vars) => i18n ? i18n.t(key, vars) : key;
  const leagueShort = id => i18n ? i18n.leagueName(id, 'short') : (leagues[id]?.short || '全部赛事');
  const teamLabel = team => i18n ? i18n.teamName(team) : (team?.zh || team?.en || '');
  const matchDay = m => i18n?.matchDateYmd ? i18n.matchDateYmd(m) : (m?.date || '');

  function seasonInfo(games) {
    const playable = games.filter(canWatch);
    const dates = playable.map(matchDay).filter(Boolean).sort();
    if (!dates.length) return { season: t('allRounds'), span: '' };
    const y = Number(dates[0].slice(0, 4));
    const mo = Number(dates[0].slice(5, 7));
    const startYear = mo >= 7 ? y : y - 1;
    const spanStr = startYear + '/' + String((startYear + 1) % 100).padStart(2, '0');
    return {
      season: t('seasonFmt', { span: spanStr }),
      span: dateSpan(playable)
    };
  }

  function roundView({catalog, route, previewError}) {
    const {league, round, allRounds, date, future, horizon} = route;
    const all = league === 'all';
    const isAllRounds = !future && !date && Boolean(allRounds);
    const isCurrentAll = all && !isAllRounds && !future && !date && round == null;
    const scope = all ? catalog.matches : catalog.matches.filter(m => m.league === league);
    // On a rest day, use the most recent matchday in the selected scope.
    const day = date && scope.reduce((latest,m) => {
      const md = matchDay(m);
      return md && md <= date && md > latest ? md : latest;
    },'');
    const sections = [];
    for (const [id, rounds] of catalog.groups) {
      if (future) break;
      if (!all && id !== league) continue;
      const targetRound = isCurrentAll ? latestPlayedRound(catalog, id) : round;
      for (const [value, games] of rounds) {
        if (targetRound != null && value !== targetRound) continue;
        if (date && !games.some(m => matchDay(m) === day)) continue;
        const latestPlayed = games.filter(m => m.status === 'finished').at(-1)?.date || '';
        sections.push({id, value, games, latestPlayed});
      }
    }
    sections.sort((a,b) => b.latestPlayed.localeCompare(a.latestPlayed) ||
      a.games[0].date.localeCompare(b.games[0].date) || a.id.localeCompare(b.id));

    const rounds = catalog.roundsByLeague[league];
    const sharedRound = sections[0]?.value;
    const activeRound = round ?? (date && sections.every(section => section.value === sharedRound) ? sharedRound : null);
    const futureRounds = (!all && catalog.prematch)
      ? window.Rate90.upcoming.leagueRounds(catalog.prematch, league)
      : [];
    const futureRoundVals = new Set(futureRounds.map(r => r.round));
    const histRounds = !all
      ? rounds.filter(v => !(futureRoundVals.has(v) && !catalog.groups.get(league)?.get(v)?.some(canWatch)))
      : rounds;
    const currentPlayedRound = !all ? latestPlayedRound(catalog, league) : null;
    const hasPrematch = Boolean(catalog.prematchFile);
    const hasNext = all ? hasPrematch : (catalog.prematch ? Boolean(futureRounds[0]) : hasPrematch);
    const hasFollowing = all ? hasPrematch : (catalog.prematch ? Boolean(futureRounds[1]) : hasPrematch);
    const nextLabel = futureRounds[0]?.label || t('upcomingRound');
    const followingLabel = futureRounds[1]?.label || t('followingRound');

    const timeline = [...histRounds, ...(hasNext ? ['next'] : []), ...(hasFollowing ? ['following'] : [])];
    const currentKey = future && !date ? (horizon === 2 ? 'following' : 'next') : activeRound;
    const curIdx = currentKey != null ? timeline.indexOf(currentKey) : -1;
    const curPlayedIdx = currentPlayedRound != null ? timeline.indexOf(currentPlayedRound) : -1;
    const prevRound = isAllRounds
      ? (curPlayedIdx > 0 ? timeline[curPlayedIdx - 1] : null)
      : isCurrentAll ? null
      : (curIdx > 0 ? timeline[curIdx - 1] : null);
    const nextRound = (isAllRounds || isCurrentAll)
      ? (hasNext ? 'next' : null)
      : (curIdx >= 0 && curIdx < timeline.length - 1 ? timeline[curIdx + 1] : null);

    const futureSections = future && catalog.prematch
      ? window.Rate90.upcoming.sections(catalog.prematch, route)
      : [];
    const futureSpan = futureSections.length
      ? (() => {
          const days = futureSections.flatMap(s => s.games).map(window.Rate90.upcoming.day).filter(Boolean).sort();
          if (!days.length) return '';
          const first = cnDate(days[0]), last = cnDate(days.at(-1));
          return first === last ? first : first + ' – ' + last;
        })()
      : '';

    const descHistRounds = [...histRounds].reverse();
    const options = descHistRounds.map(value =>
      '<option value="' + e(value) + '"' + (!future && !date && !isAllRounds && value === round ? ' selected' : '') + '>' + e(roundName(league, value)) + '</option>').join('');
    const dateLabel = date ? date.replaceAll('-', '/') : t('pickDate');
    const currentRoundLabel = future ? t('byDate') : sections.length === 1
      ? roundName(sections[0].id, sections[0].value)
      : (activeRound != null && !all ? roundName(league, activeRound) : t('currentRoundsMulti'));
    const roundTriggerLabel = date ? currentRoundLabel
      : future ? (horizon === 2 ? followingLabel : nextLabel)
      : isCurrentAll ? t('currentRound')
      : isAllRounds ? t('allRounds')
      : round != null ? roundName(league, round)
      : t('allRounds');
    const mergedHistory = !future && !all && sections.length === 1;
    const mergedFuture = future && !all && !date && futureSections.length === 1;
    const merged = mergedHistory || mergedFuture;

    const scopeTitle = all ? leagueShort('all') : leagueShort(league);
    const dockIcon = !all ? leagueIcon(league, 'dock-ic') : '';
    let subTitle = '';
    let subRoundCls = 'dock-round';
    let futureBadge = '';
    let dockSpan = '';

    if (mergedHistory) {
      subTitle = roundName(league, sections[0].value);
      dockSpan = dateSpan(sections[0].games);
    } else if (mergedFuture) {
      const sec = futureSections[0];
      subTitle = sec.roundLabel;
      subRoundCls = 'dock-round preview-round';
      futureBadge = '<span class="dock-badge-future">' + e(t('notStarted')) + '</span>';
      dockSpan = sec.span || t('futureSchedule');
    } else if (future && date) {
      subTitle = cnDate(date);
      futureBadge = '<span class="dock-badge-future">' + e(t('notStarted')) + '</span>';
      const count = futureSections.reduce((sum, s) => sum + s.games.length, 0);
      dockSpan = count ? t('unplayedCount', { count }) : t('futureSchedule');
    } else if (future) {
      subTitle = horizon === 2 ? followingLabel : nextLabel;
      futureBadge = '<span class="dock-badge-future">' + e(t('notStarted')) + '</span>';
      dockSpan = futureSpan || t('futureSchedule');
    } else if (isCurrentAll) {
      subTitle = t('currentRound');
      dockSpan = dateSpan(sections.flatMap(s => s.games));
    } else if (isAllRounds) {
      const info = seasonInfo(scope);
      subTitle = info.season;
      dockSpan = info.span || dateSpan(scope);
    } else if (date) {
      subTitle = cnDate(date);
      dockSpan = dateSpan(sections.flatMap(s => s.games)) || cnDate(date);
    } else if (round != null) {
      subTitle = roundName(league, round);
      dockSpan = dateSpan(sections.flatMap(s => s.games));
    } else {
      const info = seasonInfo(scope);
      subTitle = info.season;
      dockSpan = info.span;
    }

    const titleHtml = '<div class="dock-title">' + dockIcon +
      '<div class="dock-heading">' +
        '<h1>' + e(scopeTitle) +
          (subTitle ? '<span class="dock-sep" aria-hidden="true">·</span><span class="' + subRoundCls + '">' + e(subTitle) + '</span>' : '') +
          futureBadge +
        '</h1>' +
        '<span class="dock-span">' + e(dockSpan || '\u00A0') + '</span>' +
      '</div></div>';

    const popoverItems = [
      all ? '<button type="button" class="round-opt' + (isCurrentAll ? ' is-selected' : '') + '" role="option" aria-selected="' + String(isCurrentAll) + '" data-act="pickRound" data-val="current">' +
        '<span class="round-opt-label">' + e(t('currentRound')) + '</span>' +
        '<span class="round-opt-meta">' + (isCurrentAll ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') + '</span>' +
      '</button>' : '',
      '<button type="button" class="round-opt' + (isAllRounds ? ' is-selected' : '') + '" role="option" aria-selected="' + String(isAllRounds) + '" data-act="pickRound" data-val="all">' +
        '<span class="round-opt-label">' + e(t('allRounds')) + '</span>' +
        '<span class="round-opt-meta">' + (isAllRounds ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') + '</span>' +
      '</button>',
      (hasFollowing || hasNext || descHistRounds.length) ? '<div class="round-opt-sep" role="separator"></div>' : '',
      hasFollowing ? (() => {
        const selected = future && !date && horizon === 2;
        return '<button type="button" class="round-opt is-future' + (selected ? ' is-selected' : '') + '" role="option" aria-selected="' + String(selected) + '" data-act="pickRound" data-val="following">' +
          '<span class="round-opt-label">' + e(followingLabel) + '</span>' +
          '<span class="round-opt-meta"><span class="round-opt-tag is-future">' + e(t('notStarted')) + '</span>' +
            (selected ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') +
          '</span>' +
        '</button>';
      })() : '',
      hasNext ? (() => {
        const selected = future && !date && horizon === 1;
        return '<button type="button" class="round-opt is-future' + (selected ? ' is-selected' : '') + '" role="option" aria-selected="' + String(selected) + '" data-act="pickRound" data-val="next">' +
          '<span class="round-opt-label">' + e(nextLabel) + '</span>' +
          '<span class="round-opt-meta"><span class="round-opt-tag is-future">' + e(t('notStarted')) + '</span>' +
            (selected ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') +
          '</span>' +
        '</button>';
      })() : '',
      ((hasFollowing || hasNext) && descHistRounds.length) ? '<div class="round-opt-sep" role="separator"></div>' : '',
      ...descHistRounds.map(value => {
        const selected = !future && !date && !isAllRounds && value === round;
        const cls = ['round-opt', selected ? 'is-selected' : ''].filter(Boolean).join(' ');
        return '<button type="button" class="' + cls + '" role="option" aria-selected="' + String(selected) + '" data-act="pickRound" data-val="' + e(value) + '">' +
          '<span class="round-opt-label">' + e(roundName(league, value)) + '</span>' +
          '<span class="round-opt-meta">' +
            (selected ? '<span class="round-opt-check" aria-hidden="true">' + icon('check') + '</span>' : '') +
          '</span>' +
        '</button>';
      })
    ].filter(Boolean).join('');

    const dock = '<div class="filter-dock round-dock' + (merged ? ' is-merged' : '') + (future ? ' is-future-dock' : '') + '">' + titleHtml +
      '<div class="dock-controls">' +
        '<div class="round-jump"><span class="sr">' + e(t('roundJump')) + '</span><span class="round-control">' +
          '<button type="button" class="round-nav-btn" data-act="prevRound"' + (prevRound != null ? ' data-val="' + e(prevRound) + '"' : ' disabled') + ' aria-label="' + e(t('prevRound')) + '" title="' + e(t('prevRoundTitle')) + '">' + icon('left') + '</button>' +
          '<button type="button" class="round-trigger" id="round-trigger" data-act="toggleRoundMenu" aria-expanded="false" aria-haspopup="listbox" aria-controls="round-popover">' +
            '<span class="round-trigger-label">' + e(roundTriggerLabel) + '</span>' + icon('down') +
          '</button>' +
          '<button type="button" class="round-nav-btn" data-act="nextRound"' + (nextRound != null ? ' data-val="' + e(nextRound) + '"' : ' disabled') + ' aria-label="' + e(t('nextRound')) + '" title="' + e(t('nextRoundTitle')) + '">' + icon('right') + '</button>' +
        '</span>' +
        '<select class="sr-date-input" id="round-picker" aria-label="' + e(t('pickRound')) + '" tabindex="-1">' +
          (date ? '<option value="" hidden disabled selected>' + e(currentRoundLabel) + '</option>' : '') +
          (all ? '<option value="current"' + (isCurrentAll ? ' selected' : '') + '>' + e(t('currentRound')) + '</option>' : '') +
          '<option value="all"' + (isAllRounds ? ' selected' : '') + '>' + e(t('allRounds')) + '</option>' +
          (hasFollowing ? '<option value="following"' + (future && !date && horizon === 2 ? ' selected' : '') + '>' + e(followingLabel) + '</option>' : '') +
          (hasNext ? '<option value="next"' + (future && !date && horizon === 1 ? ' selected' : '') + '>' + e(nextLabel) + '</option>' : '') +
          options +
        '</select>' +
        '<div class="round-popover" id="round-popover" hidden role="listbox" aria-label="' + e(t('pickRound')) + '">' + popoverItems + '</div>' +
        '</div>' +
        '<div class="round-date"><label class="sr" for="date-picker">' + e(t('dateJump')) + '</label>' +
          '<div class="date-picker-wrap">' +
            '<button type="button" class="date-input date-trigger' + (date ? ' has-value' : '') + '" id="cal-trigger" data-act="toggleCal" aria-expanded="false" aria-haspopup="dialog" aria-controls="cal-popover">' +
              icon('calendar') + '<span>' + e(dateLabel) + '</span>' +
            '</button>' +
            '<input class="sr-date-input" id="date-picker" type="date" value="' + e(date) + '" tabindex="-1">' +
            '<div class="cal-popover" id="cal-popover" hidden role="dialog" aria-label="' + e(t('pickMatchDate')) + '"></div>' +
          '</div>' +
        '</div>' +
      '</div></div>';
    if (future) {
      if (!catalog.prematch) return dock + (previewError ?
        '<p class="state-card">' + e(t('previewLoadError')) + ' <button class="text-btn" data-act="retryPreview">' + e(t('retryLoad')) + '</button></p>' :
        '<p class="state-card">' + e(t('loadingSchedule')) + '</p>');
      return dock + window.Rate90.upcoming.view(catalog, futureSections, { merged: mergedFuture, showLeagueIcon: all && Boolean(date) });
    }
    if (!sections.length) return dock + '<p class="state-card">' + e(t('noSchedule')) + '</p>';
    return dock + sections.map(({id,value,games}) => {
      const sorted = sortMatches(games), heroes = pickHeroIds(sorted);
      const headingText = all ? (leagueShort(id) + ' · ' + roundName(id,value)) : roundName(id,value);
      const heading = merged ? '' :
        '<header class="round-heading">' + (all ? leagueIcon(id, 'heading-ic') : '') + '<h2>' + e(headingText) +
        '</h2><span>' + e(dateSpan(games)) + '</span></header>';
      return '<section class="round-group' + (merged ? ' is-merged-group' : '') + '" data-league="' + id + '" data-round="' + e(value) + '">' +
        heading + '<div class="card-stack">' +
        sorted.map(m => matchCard(m,{showLeagueIcon:false,isHero:heroes.has(m.id)})).join('') + '</div></section>';
    }).join('');
  }

  function ratedSeasonGames(catalog) {
    const rated = catalog.matches.filter(m => m.status === 'finished' && Number.isFinite(m.rating) && m.date);
    if (!rated.length) return { games: [], latestMs: 0, seasonSpan: '' };
    const latestDate = rated.reduce((max, m) => m.date > max ? m.date : max, '');
    const y = Number(latestDate.slice(0, 4));
    const mo = Number(latestDate.slice(5, 7));
    const startYear = mo >= 7 ? y : y - 1;
    const startStr = startYear + '-07-01';
    const endStr = (startYear + 1) + '-07-01';
    const games = rated.filter(m => m.date >= startStr && m.date < endStr);
    const latestMs = Math.max(...games.map(matchKickoffMs));
    const seasonSpan = startYear + '/' + String((startYear + 1) % 100).padStart(2, '0');
    return { games, latestMs, seasonSpan };
  }

  function matchKickoffMs(m) {
    return i18n.matchKickoffMs(m) ?? Date.parse(m.date + 'T12:00:00+08:00');
  }

  const dayMs = 86400000;
  const utcDayStart = ms => Math.floor(ms / dayMs) * dayMs;
  const weekendDay = ms => [0,5,6].includes(new Date(ms).getUTCDay());

  function weekendWindow(games, anchor) {
    const friday = utcDayStart(anchor) - ((new Date(anchor).getUTCDay() + 2) % 7) * dayMs;
    return games.filter(m => {
      const ms = matchKickoffMs(m);
      return ms >= friday && ms < friday + 3 * dayMs;
    });
  }

  function globalFocusWindow(catalog, games, latestMs) {
    const recent = days => games.filter(m => matchKickoffMs(m) >= utcDayStart(latestMs) - (days - 1) * dayMs);
    const day = new Date(latestMs).getUTCDay();
    if (day >= 2 && day <= 4) {
      const midweek = recent(3);
      if (midweek.filter(m => m.league === 'cl').length >= 3) return {kind:'ucl-midweek', games:midweek};
    }
    if (weekendDay(latestMs)) {
      const weekend = weekendWindow(games, latestMs);
      if (weekend.length >= 2) {
        const live = day !== 0 || weekendWindow(catalog.matches, latestMs).some(m => m.status !== 'finished' && m.league !== 'cl');
        return {kind:live ? 'weekend-live' : 'weekend-done', games:weekend};
      }
    }
    const week = recent(7);
    if (week.length) return {kind:'recent-7d', games:week};
    const fortnight = recent(14);
    return {kind:'recent', games:fortnight.length ? fortnight : [...games].sort((a,b) => matchKickoffMs(b)-matchKickoffMs(a)).slice(0,24)};
  }

  function sevenLocalDays(games, anchor) {
    const end = i18n.partsInTz(anchor).ymd;
    const start = new Date(Date.parse(end + 'T00:00:00Z') - 6 * dayMs).toISOString().slice(0,10);
    return games.filter(m => {
      const day = matchDay(m);
      return day >= start && day <= end;
    });
  }

  function focusWindow(catalog, league = 'all', period = 'auto') {
    const {games, latestMs} = ratedSeasonGames(catalog);
    let scoped = league === 'all' ? games : games.filter(m => m.league === league);
    if (!scoped.length && league !== 'all') {
      scoped = ratedSeasonGames({matches:catalog.matches.filter(m => m.league === league)}).games;
    }
    if (!scoped.length) return {kind:'recent-7d', games:[], span:''};

    let filtered, kind;
    const latest = scoped.reduce((a,b) => matchKickoffMs(a) >= matchKickoffMs(b) ? a : b);
    if (period === '7d') {
      kind = 'recent-7d';
      filtered = sevenLocalDays(scoped, latestMs);
      if (!filtered.length) filtered = sevenLocalDays(scoped, matchKickoffMs(latest));
    } else if (period === 'weekend') {
      kind = 'weekend-done';
      filtered = weekendWindow(scoped, latestMs);
      if (!filtered.length) {
        const anchors = scoped.map(matchKickoffMs).filter(weekendDay);
        if (anchors.length) filtered = weekendWindow(scoped, Math.max(...anchors));
      }
    } else {
      const global = globalFocusWindow(catalog, games, latestMs);
      kind = global.kind;
      filtered = league === 'all' ? global.games : global.games.filter(m => m.league === league);
    }
    if (!filtered.length) {
      const round = latestPlayedRound(catalog, league);
      filtered = round == null ? [] : scoped.filter(m => m.round === round);
      if (!filtered.length) filtered = scoped.filter(m => m.round === latest.round);
      kind = league === 'cl' && filtered.every(m => [2,3,4].includes(new Date(matchKickoffMs(m)).getUTCDay())) ? 'ucl-midweek' : 'recent-7d';
    }
    filtered.sort((a,b) => b.rating-a.rating || matchKickoffMs(b)-matchKickoffMs(a) || String(a.id).localeCompare(String(b.id)));
    return {kind, games:filtered, span:dateSpan(filtered)};
  }

  const focusStylePriority = ['end-to-end','late-drama','rivalry','heavyweights','keeper-show','talisman','team-move','highlight-reel','flashpoint-player','contested-call','var-spotlight'];
  const focusStyles = m => focusStylePriority.filter(id => (m.styleIds || []).includes(id));

  function focusReason(m) {
    const hooks = t('focusStyleHooks');
    const ids = m.styleIds || [];
    if (ids.includes('team-move') && ids.includes('talisman')) return t('focusCombinationHook');
    const style = ids.find(id => Object.hasOwn(hooks,id));
    if (style) return hooks[style];
    const peaks = focusDimensions(m).map(x => x.i).sort((a,b) => a-b);
    if (peaks.length === 2) return t('focusPairHooks')[peaks.join('-')];
    return peaks.length ? t('focusAxisHooks')[peaks[0]] : t('focusReplayHook');
  }

  function focusDimensions(m) {
    if (!Array.isArray(m.radar) || m.radar.length !== 6 || !m.radar.every(Number.isFinite)) return [];
    return m.radar.map((v,i) => ({v: Math.max(0,Math.min(100,v)),i}))
      .filter(x => x.v > 0).sort((a,b) => b.v-a.v || a.i-b.i).slice(0,2);
  }

  function runnerReason(m, used = new Set()) {
    const styles = focusStyles(m).map(id => t('focusRunnerReasons')[id]);
    const dimensions = Array.isArray(m.radar) ? m.radar.map((v,i) => ({v,i}))
      .filter(x => x.i < 6 && Number.isFinite(x.v) && x.v > 0).sort((a,b) => b.v-a.v || a.i-b.i)
      .map(x => t('focusRadarReasons')[x.i]) : [];
    const candidates = [...new Set([...styles, ...dimensions])];
    const previous = [...used].at(-1);
    const reason = candidates.find(label => !used.has(label)) || candidates.find(label => label !== previous) || candidates[0] || t('focusRunnerFallback');
    used.delete(reason);
    used.add(reason);
    return reason;
  }

  function shortPick(games, exclude) {
    const excluded = new Set(typeof exclude === 'string' ? [exclude] : exclude || []);
    const rest = games.filter(m => !excluded.has(m.id) && Number.isFinite(m.rating) && m.rating < 8);
    const tagged = rest.filter(m => (m.styleIds || []).includes('highlight-reel'));
    const eligible = rest.filter(m => m.rating >= 4.5);
    const pool = tagged.length ? tagged : eligible.length ? eligible : rest;
    return pool.slice().sort((a,b) => (tagged.length ? 0 : (b.radar?.[5] || 0)-(a.radar?.[5] || 0)) || b.rating-a.rating || String(a.id).localeCompare(String(b.id)))[0];
  }

  function focusPicks(sorted) {
    const unique = sorted.filter((m,i) => sorted.findIndex(other => other.id === m.id) === i);
    const exceptional = unique.filter(m => m.rating >= 9).slice(0,4);
    const heroPicks = exceptional.length >= 2 ? exceptional : unique.slice(0,1);
    const selected = new Set(heroPicks.map(m => m.id));
    const restAfterHero = unique.filter(m => !selected.has(m.id));
    const full = restAfterHero.filter(m => m.rating >= 8).slice(0,6);
    const runnerPicks = full.length >= 3 ? full : restAfterHero.slice(0,3);
    runnerPicks.forEach(m => selected.add(m.id));
    return {heroPicks, runnerPicks, remaining:unique.filter(m => !selected.has(m.id))};
  }

  function focusRailControls(id, count, counter = false) {
    return '<div class="focus-rail-controls">'+(counter ? '<span class="focus-rail-count" aria-live="polite" aria-atomic="true">1 / '+count+'</span>' : '')+
      '<button type="button" data-act="focusStep" data-val="-1" aria-controls="'+id+'" aria-label="'+e(t('focusPrevious'))+'" disabled>'+icon('left')+'</button>'+
      '<button type="button" data-act="focusStep" data-val="1" aria-controls="'+id+'" aria-label="'+e(t('focusForward'))+'">'+icon('right')+'</button></div>';
  }

  function visualLen(name) {
    let length = 0;
    for (const char of name) {
      const wide = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303f\u3099-\u309c\u30a0\u30fb-\u30fc\ufe10-\ufe19\ufe30-\ufe6b\uff01-\uff60\uffe0-\uffe6]/u.test(char);
      length += wide && !/[\uff61-\uffdc]/u.test(char) ? 2 : 1;
    }
    return length;
  }

  function focusStageTitle(m) {
    const home = teamLabel(m.home), away = teamLabel(m.away);
    const homeLen = visualLen(home), awayLen = visualLen(away);
    const isStacked = homeLen + awayLen > 18 || homeLen > 12 || awayLen > 12;
    return '<h2 class="focus-stage-title'+(isStacked?' is-stacked':'')+'"><span>'+e(home)+'</span> <span><span class="focus-versus">vs</span> '+e(away)+'</span></h2>';
  }

  function highlightsView({ catalog, route }) {
    const {league, period = 'auto'} = route;
    const focus = focusWindow(catalog, league, period);
    const keys = {'ucl-midweek':'Ucl','weekend-live':'Weekend','weekend-done':'Weekend','recent-7d':'Recent','recent':'Recent'};
    const key = keys[focus.kind];
    const title = period === '7d' ? t('highlightsTitle') : t('focus'+key+'Title');
    const activePeriod = period === '7d' ? '7d' : 'auto';
    const dock = '<div class="filter-dock round-dock" data-focus="'+focus.kind+'"><div class="dock-title">'+(league === 'all' ? '' : leagueIcon(league, 'dock-ic'))+'<div class="dock-heading"><h1>'+e(league === 'all' ? title : leagueShort(league))+'<span class="dock-sep">·</span><span class="dock-round">'+e(focus.span)+'</span></h1></div></div><div class="dock-controls"><div class="seg-control" role="group" aria-label="'+e(t('navHighlights'))+'">'+['auto','7d'].map(p => '<button type="button" class="seg-btn'+(p === activePeriod ? ' active' : '')+'" data-act="period" data-val="'+p+'" aria-pressed="'+(p === activePeriod)+'">'+e(t(p === 'auto' ? 'periodAuto' : 'period7d'))+'</button>').join('')+'</div></div></div>';
    const sorted = focus.games;
    if (!sorted.length) return dock+'<p class="state-card">'+e(t('highlightsEmpty'))+'</p>';
    const {scoreBlock, focusRadarSvg} = window.Rate90.components;
    const {heroPicks, runnerPicks, remaining} = focusPicks(sorted);
    const matchupLabel = m => teamLabel(m.home)+' vs '+teamLabel(m.away);
    const tier = m => m.rating >= 9 ? 'tier-inferno' : m.rating >= 8 ? 'tier-focus' : 'tier-highlights';
    const duel = (m,size) => '<span class="focus-poster-duel" aria-hidden="true">'+crest(m.home,size)+crest(m.away,size)+'</span>';
    const heroHtml = '<section class="focus-hero focus-rail'+(heroPicks.length>1?' is-multi':'')+'" data-focus-rail="hero" aria-label="'+e(t('focusStage'))+'">'+
      (heroPicks.length>1 ? '<div class="focus-rail-heading">'+focusRailControls('focus-hero-track',heroPicks.length,true)+'</div>' : '')+
      '<div class="focus-rail-viewport"><div id="focus-hero-track" class="focus-track focus-hero-track"'+(heroPicks.length>1?' tabindex="0"':'')+'>'+heroPicks.map((m,i) =>
      '<article class="focus-stage-card '+tier(m)+'" data-pick-id="'+e(m.id)+'" data-active="'+(i===0)+'" aria-label="'+e(matchupLabel(m))+'">'+
        '<div class="focus-stage-poster">'+duel(m,'hero')+focusRadarSvg(m)+'</div>'+
        '<div class="focus-stage-info"><div class="focus-info-head"><div class="focus-meta">'+leagueIcon(m.league,'card-ic')+'<span>'+e(leagueShort(m.league)+' · '+roundName(m.league,m.round)+' · '+cnDate(matchDay(m))+' '+i18n.matchTimeHm(m))+'</span></div>'+
        '<div class="focus-share-wrap"><span class="focus-copy-status" role="status"></span>'+
        '<button type="button" class="btn focus-copy" data-act="copyPick" data-val="'+e(m.id)+'" aria-label="'+e(t('focusCopy'))+'" title="'+e(t('focusCopy'))+'">'+icon('link')+'</button></div></div>'+
        focusStageTitle(m)+
        '<div class="focus-judgment">'+scoreBlock(m.rating)+'<div><strong>'+e(t(m.rating>=9?'focusInferno':m.rating>=8?'focusFull':'focusReplay'))+'</strong><p class="focus-reason">'+e(focusReason(m))+'</p></div></div>'+
        '<div class="focus-actions"><button type="button" class="btn focus-primary" data-act="details" data-val="'+e(m.id)+'">'+e(t('focusDetails'))+icon('arrowRight')+'</button></div></div></article>'
      ).join('')+'</div></div></section>';
    const runnerDate = m => {
      const day = matchDay(m);
      return i18n.getLang() === 'zh' ? Number(day.slice(5,7))+'/'+Number(day.slice(8,10)) : cnDate(day);
    };
    const usedReasons = new Set();
    const runnerHtml = runnerPicks.length ? '<section class="focus-runners focus-rail'+(runnerPicks.length>3?' is-multi':'')+(runnerPicks.length>1?' is-mobile-multi':'')+'" data-focus-rail="runner" aria-labelledby="focus-runners-title">'+
      '<div class="focus-rail-heading"><h2 id="focus-runners-title">'+e(t('focusNext'))+'</h2>'+(runnerPicks.length>3?focusRailControls('focus-runner-track',runnerPicks.length):'')+'</div>'+
      '<div class="focus-rail-viewport"><div id="focus-runner-track" class="focus-track focus-runner-grid" style="--runner-columns:'+Math.min(3,runnerPicks.length)+'">'+runnerPicks.map(m =>
      '<button type="button" class="focus-runner-card '+tier(m)+'" data-act="details" data-val="'+e(m.id)+'" data-pick-id="'+e(m.id)+'">'+
        '<span class="focus-runner-poster">'+duel(m,'card')+focusRadarSvg(m,{mini:true})+'</span>'+
        '<span class="focus-runner-info"><span class="focus-runner-top"><span class="focus-runner-meta">'+leagueIcon(m.league,'card-ic')+'<span><span class="focus-runner-league">'+e(leagueShort(m.league))+' ·</span> <time>'+e(runnerDate(m)+' '+i18n.matchTimeHm(m))+'</time></span></span>'+scoreBlock(m.rating)+'</span>'+
        '<span class="focus-runner-teams"><span class="team-name">'+e(teamLabel(m.home))+'</span><span class="team-name">'+e(teamLabel(m.away))+'</span></span>'+
        '<span class="focus-runner-reason">'+e(runnerReason(m,usedReasons))+'</span></span></button>'
    ).join('')+'</div></div></section>' : '';
    const disclosure = remaining.length ? '<details class="focus-more-disclosure focus-more"><summary><span>'+e(t('focusRemaining',{count:remaining.length}))+'</span>'+icon('down')+'</summary><div class="card-stack">'+remaining.map(m => matchCard(m,{showLeagueIcon:true,showCompetition:false,isHero:false,showTags:false})).join('')+'</div></details>' : '';
    const tail = '<div class="focus-tail">'+disclosure+'<button type="button" class="btn focus-browse" data-act="nav" data-val="matches">'+e(league === 'all' ? t('focusBrowse') : t('focusBrowseLeague',{league:leagueShort(league)}))+'</button></div>';
    return dock+heroHtml+runnerHtml+tail;
  }

  function rankingsView({ catalog, route }) {
    const { league, sort } = route;
    const byAvg = sort === 'avg';
    const { games, seasonSpan } = ratedSeasonGames(catalog);
    const all = league === 'all';
    const leagueList = all ? ['pl', 'll', 'sa', 'bl', 'l1'] : [league];
    const dockIcon = !all ? leagueIcon(league, 'dock-ic') : '';
    const titleMain = all ? t('rankingsTitle') : leagueShort(league);
    const subTitle = all ? t('seasonFmt', { span: seasonSpan || '2026/27' }) : t('rankingsTitle');

    const dock = '<div class="filter-dock round-dock">' +
      '<div class="dock-title">' + dockIcon +
        '<div class="dock-heading">' +
          '<h1>' + e(titleMain) + '<span class="dock-sep" aria-hidden="true">·</span><span class="dock-round">' + e(subTitle) + '</span></h1>' +
          '<span class="dock-span">' + e(t('rankingsSub')) + '</span>' +
        '</div></div>' +
      '<div class="dock-controls">' +
        '<div class="seg-control" role="group">' +
          '<button type="button" class="seg-btn' + (!byAvg ? ' active' : '') + '" data-act="rankSort" data-val="share" aria-pressed="' + String(!byAvg) + '">' + e(t('sortShare')) + '</button>' +
          '<button type="button" class="seg-btn' + (byAvg ? ' active' : '') + '" data-act="rankSort" data-val="avg" aria-pressed="' + String(byAvg) + '">' + e(t('sortAvg')) + '</button>' +
        '</div>' +
      '</div></div>';

    const sectionsHtml = leagueList.map(code => {
      const minGames = code === 'cl' ? 3 : 5;
      const grouped = new Map();
      for (const m of games) {
        if (m.league !== code) continue;
        for (const side of ['home', 'away']) {
          const team = m[side];
          if (!team?.id) continue;
          if (!grouped.has(team.id)) grouped.set(team.id, { team, scores: [] });
          grouped.get(team.id).scores.push(m.rating);
        }
      }
      const rows = [...grouped.values()]
        .filter(item => item.scores.length >= minGames)
        .map(({ team, scores }) => {
          const count = scores.length;
          const full = scores.filter(s => s >= 8).length;
          const share = full / count;
          const avg = scores.reduce((a, b) => a + b, 0) / count;
          return { team, count, full, share, avg };
        })
        .sort((a, b) => byAvg
          ? (b.avg - a.avg || b.share - a.share || teamLabel(a.team).localeCompare(teamLabel(b.team)))
          : (b.share - a.share || b.avg - a.avg || teamLabel(a.team).localeCompare(teamLabel(b.team))));

      const maxShare = Math.max(...rows.map(row => row.share), 0);
      const avgShare = rows.length ? rows.reduce((sum, row) => sum + row.share, 0) / rows.length : 0;
      const avgPos = maxShare > 0 ? Math.round(avgShare / maxShare * 100) : 0;
      const avgMark = avgPos > 4 && avgPos < 96
        ? '<span class="rank-bar-avg" style="left:' + avgPos + '%"></span>' : '';
      const avgLabel = rows.length
        ? '<small class="rank-league-avg">' + e(t('rankingsLeagueAvg', { pct: Math.round(avgShare * 100) })) + '</small>' : '';
      const heading = all
        ? '<header class="round-heading">' + leagueIcon(code, 'heading-ic') + '<h2>' + e(leagueShort(code)) + '</h2><span>' + e(t('seasonFmt', { span: seasonSpan })) + '</span>' + avgLabel + '</header>'
        : '';

      if (!rows.length) {
        return '<section class="rank-section">' + heading + '<p class="state-card">' + e(t('rankingsEmpty')) + '</p></section>';
      }

      const tbody = rows.map((row, idx) => {
        const displayAvg = Number(row.avg.toFixed(1));
        const tier = ratingTier(displayAvg);
        const pct = Math.round(row.share * 100);
        const relPct = maxShare > 0 ? Math.round(row.share / maxShare * 100) : 0;
        const band = row.share === 0 ? 'is-zero' : row.share >= maxShare * 0.78 ? 'is-leader'
          : row.share >= avgShare ? 'is-above' : 'is-below';
        const highAvg = displayAvg >= 7 && displayAvg < 8 ? ' is-high-avg' : '';
        return '<tr' + (idx < 3 ? ' class="is-rank-' + (idx + 1) + '"' : '') + '>' +
          '<td class="col-pos"><span class="rank-position">' + (idx + 1) + '</span></td>' +
          '<td class="col-team"><button type="button" class="rank-team-link" data-act="team" data-val="' + e(row.team.id) + '">' +
            crest(row.team, 'card') + '<span class="rank-team-name">' + e(teamLabel(row.team)) + '</span><span class="rank-team-arrow">' + icon('right') + '</span></button></td>' +
          '<td class="col-rated">' + row.count + '</td>' +
          '<td class="col-share"><span class="rank-share-cell"><span class="rank-bar-track" aria-hidden="true"><span class="rank-bar-fill ' + band + '" style="width:' + relPct + '%"></span>' + avgMark + '</span>' +
            '<span class="rank-share-val' + (row.full === 0 ? ' is-zero' : '') + '">' + pct + '%</span><span class="rank-share-frac">' + row.full + '/' + row.count + '</span></span></td>' +
          '<td class="col-avg"><span class="rank-avg-pill ' + tier.cls + highAvg + '">' + displayAvg.toFixed(1) + '</span></td>' +
        '</tr>';
      }).join('');

      return '<section class="rank-section" data-league="' + e(code) + '">' + heading +
        '<div class="rank-card is-sort-' + (byAvg ? 'avg' : 'share') + '">' +
          (all ? '' : '<div class="rank-card-bar">' + avgLabel + '</div>') +
          '<div class="rank-table-wrap"><table class="rank-table">' +
          '<thead><tr>' +
            '<th class="col-pos" scope="col">' + e(t('colPos')) + '</th>' +
            '<th class="col-team" scope="col">' + e(t('colTeam')) + '</th>' +
            '<th class="col-rated" scope="col">' + e(t('colRated')) + '</th>' +
            '<th class="col-share" scope="col"' + (byAvg ? '' : ' aria-sort="descending"') + '>' + e(t('colFullPicks')) + '</th>' +
            '<th class="col-avg" scope="col"' + (byAvg ? ' aria-sort="descending"' : '') + '>' + e(t('colAvg')) + '</th>' +
          '</tr></thead><tbody>' + tbody + '</tbody>' +
        '</table></div></div></section>';
    }).join('');

    return dock + sectionsHtml + '<p class="rank-note">' + e(t('rankingsNote')) + '</p>';
  }

  function teamView({ catalog, route }) {
    const teamId = route.team;
    const byDate = route.sort === 'date';
    const { games, seasonSpan } = ratedSeasonGames(catalog);
    const teamGames = games.filter(m => m.home.id === teamId || m.away.id === teamId);
    const backBtn = '<button type="button" class="team-back-btn" data-act="backRankings">' + icon('left') + '<span>' + e(t('backToRankings')) + '</span></button>';

    if (!teamGames.length) {
      return backBtn + '<p class="state-card">' + e(t('teamNotFound')) + '</p>';
    }

    const team = catalog.team(teamId);
    const count = teamGames.length;
    const full = teamGames.filter(m => m.rating >= 8).length;
    const avg = teamGames.reduce((sum, m) => sum + m.rating, 0) / count;
    const sorted = [...teamGames].sort((a, b) => byDate
      ? (matchKickoffMs(b) - matchKickoffMs(a) || b.rating - a.rating)
      : (b.rating - a.rating || matchKickoffMs(b) - matchKickoffMs(a) || a.id.localeCompare(b.id)));
    const heroes = pickHeroIds(sorted);

    const hero = '<div class="team-hero-card">' +
      '<div class="team-hero-id">' +
        crest(team, 'lg') +
        '<div class="team-hero-meta">' +
          '<h1>' + e(teamLabel(team)) + '</h1>' +
          '<p class="team-hero-sub">' + e(t('teamSeasonSub', { span: seasonSpan || '2026/27' })) + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="team-kpi-strip">' +
        '<div class="team-kpi"><strong>' + count + '</strong><span>' + e(t('teamKpiRated')) + '</span></div>' +
        '<div class="team-kpi"><strong>' + avg.toFixed(1) + '</strong><span>' + e(t('teamKpiAvg')) + '</span></div>' +
        '<div class="team-kpi"><strong>' + full + '</strong><span>' + e(t('teamKpiFull')) + '</span></div>' +
      '</div>' +
    '</div>';

    const bar = '<div class="filter-dock">' +
      '<div class="dock-title"><div class="dock-heading">' +
        '<span class="dock-span">' + e(dateSpan(teamGames)) + '</span>' +
      '</div></div>' +
      '<div class="dock-controls">' +
        '<div class="seg-control" role="group">' +
          '<button type="button" class="seg-btn' + (!byDate ? ' active' : '') + '" data-act="teamSort" data-val="rating" aria-pressed="' + String(!byDate) + '">' + e(t('teamSortRating')) + '</button>' +
          '<button type="button" class="seg-btn' + (byDate ? ' active' : '') + '" data-act="teamSort" data-val="date" aria-pressed="' + String(byDate) + '">' + e(t('teamSortDate')) + '</button>' +
        '</div>' +
      '</div></div>';

    return backBtn + hero + bar + '<section class="round-group is-merged-group"><div class="card-stack">' +
      sorted.map(m => matchCard(m, { showLeagueIcon: true, showCompetition: true, isHero: !byDate && heroes.has(m.id) })).join('') +
    '</div></section>';
  }

  window.Rate90.views = { roundView, highlightsView, rankingsView, teamView, focusWindow, focusReason, focusDimensions, runnerReason, shortPick, focusPicks };
})();
