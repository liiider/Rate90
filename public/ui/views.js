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
    if (!rated.length) return { games: [], latestMs: Date.now(), seasonSpan: '' };
    const latestDate = rated.reduce((max, m) => m.date > max ? m.date : max, '');
    const y = Number(latestDate.slice(0, 4));
    const mo = Number(latestDate.slice(5, 7));
    const startYear = mo >= 7 ? y : y - 1;
    const startStr = startYear + '-07-01';
    const endStr = (startYear + 1) + '-07-01';
    const games = rated.filter(m => m.date >= startStr && m.date < endStr);
    const latestMs = Math.max(...games.map(m => Date.parse(m.date + 'T' + (m.time || '12:00') + ':00+08:00')).filter(Number.isFinite));
    const seasonSpan = startYear + '/' + String((startYear + 1) % 100).padStart(2, '0');
    return { games, latestMs, seasonSpan };
  }

  function matchKickoffMs(m) {
    return Date.parse(m.date + 'T' + (m.time || '12:00') + ':00+08:00') || 0;
  }

  function highlightsView({ catalog, route }) {
    const { league, period } = route;
    const isWeekend = period === 'weekend';
    const { games, latestMs } = ratedSeasonGames(catalog);
    const scoped = league === 'all' ? games : games.filter(m => m.league === league);

    let filtered = [];
    let spanText = '';
    if (isWeekend) {
      const asOfUtc = new Date(latestMs);
      const dayOfWeek = asOfUtc.getUTCDay(); // 0=Sun..6=Sat; Friday=5
      const daysSinceFri = (dayOfWeek - 5 + 7) % 7;
      const fri = new Date(Date.UTC(asOfUtc.getUTCFullYear(), asOfUtc.getUTCMonth(), asOfUtc.getUTCDate() - daysSinceFri));
      const mon = new Date(fri.getTime() + 3 * 86400000);
      filtered = scoped.filter(m => {
        const ms = matchKickoffMs(m);
        return ms >= fri.getTime() && ms < mon.getTime();
      });
      spanText = dateSpan(filtered);
    } else {
      const endYmd = i18n?.partsInTz ? (i18n.partsInTz(latestMs)?.ymd || '') : new Date(latestMs + 8 * 3600000).toISOString().slice(0, 10);
      const startYmd = i18n?.partsInTz ? (i18n.partsInTz(latestMs - 6 * 86400000)?.ymd || '') : new Date(latestMs - 6 * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
      filtered = scoped.filter(m => {
        const md = matchDay(m);
        return md && md >= startYmd && md <= endYmd;
      });
      const first = cnDate(startYmd);
      const last = cnDate(endYmd);
      spanText = first && last ? (first === last ? first : first + ' – ' + last) : dateSpan(filtered);
    }

    const sorted = [...filtered].sort((a, b) => b.rating - a.rating || matchKickoffMs(b) - matchKickoffMs(a) || a.id.localeCompare(b.id)).slice(0, 24);
    const heroes = pickHeroIds(sorted);
    const all = league === 'all';
    const dockIcon = !all ? leagueIcon(league, 'dock-ic') : '';
    const titleMain = all ? t('highlightsTitle') : leagueShort(league);
    const subTitle = spanText || (isWeekend ? t('periodWeekend') : t('period7d'));
    const dockSub = all ? (isWeekend ? t('highlightsSubWeekend') : t('highlightsSub7d')) : t('highlightsTitle');

    const dock = '<div class="filter-dock round-dock">' +
      '<div class="dock-title">' + dockIcon +
        '<div class="dock-heading">' +
          '<h1>' + e(titleMain) + '<span class="dock-sep" aria-hidden="true">·</span><span class="dock-round">' + e(subTitle) + '</span></h1>' +
          '<span class="dock-span">' + e(dockSub) + '</span>' +
        '</div></div>' +
      '<div class="dock-controls">' +
        '<div class="seg-control" role="group">' +
          '<button type="button" class="seg-btn' + (!isWeekend ? ' active' : '') + '" data-act="period" data-val="7d" aria-pressed="' + String(!isWeekend) + '">' + e(t('period7d')) + '</button>' +
          '<button type="button" class="seg-btn' + (isWeekend ? ' active' : '') + '" data-act="period" data-val="weekend" aria-pressed="' + String(isWeekend) + '">' + e(t('periodWeekend')) + '</button>' +
        '</div>' +
      '</div></div>';

    if (!sorted.length) {
      return dock + '<p class="state-card">' + e(t('highlightsEmpty')) + '</p>';
    }

    return dock + '<section class="round-group is-merged-group"><div class="card-stack">' +
      sorted.map(m => matchCard(m, { showLeagueIcon: all, showCompetition: true, isHero: heroes.has(m.id) })).join('') +
    '</div></section>';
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

      const heading = all
        ? '<header class="round-heading">' + leagueIcon(code, 'heading-ic') + '<h2>' + e(leagueShort(code)) + '</h2><span>' + e(t('seasonFmt', { span: seasonSpan })) + '</span></header>'
        : '';

      if (!rows.length) {
        return '<section class="rank-section">' + heading + '<p class="state-card">' + e(t('rankingsEmpty')) + '</p></section>';
      }

      const tbody = rows.map((row, idx) => {
        const displayAvg = Number(row.avg.toFixed(1));
        const tier = ratingTier(displayAvg);
        const pct = Math.round(row.share * 100);
        return '<tr class="' + (idx < 3 ? 'is-top-rank' : '') + '">' +
          '<td class="col-pos">' + (idx + 1) + '</td>' +
          '<td class="col-team"><button type="button" class="rank-team-link" data-act="team" data-val="' + e(row.team.id) + '">' +
            crest(row.team, 'card') + '<span>' + e(teamLabel(row.team)) + '</span></button></td>' +
          '<td>' + row.count + '</td>' +
          '<td><span class="rank-share-cell"><span class="rank-bar-track" aria-hidden="true"><span class="rank-bar-fill" style="width:' + pct + '%"></span></span><span class="rank-share-val">' + pct + '%</span></span></td>' +
          '<td><span class="rank-avg-pill ' + tier.cls + '">' + displayAvg.toFixed(1) + '</span></td>' +
        '</tr>';
      }).join('');

      return '<section class="rank-section" data-league="' + e(code) + '">' + heading +
        '<div class="rank-card"><div class="rank-table-wrap"><table class="rank-table">' +
          '<thead><tr>' +
            '<th class="col-pos" scope="col">' + e(t('colPos')) + '</th>' +
            '<th class="col-team" scope="col">' + e(t('colTeam')) + '</th>' +
            '<th scope="col">' + e(t('colRated')) + '</th>' +
            '<th scope="col">' + e(t('colFullPicks')) + '</th>' +
            '<th scope="col">' + e(t('colAvg')) + '</th>' +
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

  window.Rate90.views = { roundView, highlightsView, rankingsView, teamView };
})();
