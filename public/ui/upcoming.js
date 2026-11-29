(() => {
  'use strict';
  const {escapeHtml:e,leagues,cnDate,roundName}=window.Rate90.catalog;
  const {crest,leagueIcon}=window.Rate90.components;
  const i18n=window.Rate90.i18n;
  const t=(key,vars)=>i18n ? i18n.t(key,vars) : key;
  const teamLabel=team=>i18n ? i18n.teamName(team) : (team?.zh || team?.en || '');
  const leagueShort=id=>i18n ? i18n.leagueName(id,'short') : (leagues[id]?.short || '');
  const partsOf=ms=>{
    if (i18n?.partsInTz) return i18n.partsInTz(ms);
    const iso=new Date(ms+8*3600000).toISOString();
    return {ymd:iso.slice(0,10), hm:iso.slice(11,16)};
  };
  const day=g=>partsOf(g.kickoff)?.ymd || '';
  const label=g=>roundName(g.league,g.round)+(g.leg?(' · '+(g.leg===1?t('leg1'):t('leg2'))):'');
  const gameSpan=games=>{
    const dates=games.map(day).filter(Boolean).sort();
    if (!dates.length) return '';
    const first=cnDate(dates[0]), last=cnDate(dates.at(-1));
    return first===last ? first : first+' – '+last;
  };

  function sections(feed,route,now=Date.now()) {
    if (!feed) return [];
    const inLeague=g=>route.league==='all' || g.league===route.league;
    const rounds=feed.rounds.filter(inLeague);
    if (route.date) {
      const games=rounds.flatMap(r=>r.games.map(g=>({...g,leg:r.leg})))
        .concat((feed.extra||[]).filter(inLeague))
        .filter(g=>g.kickoff>now && day(g)===route.date)
        .sort((a,b)=>a.kickoff-b.kickoff || a.id.localeCompare(b.id));
      const scope='date/'+route.date;
      return games.length?[{scope:route.league==='all'?scope:scope+'/'+route.league,dayScope:scope,games,span:cnDate(route.date)}]:[];
    }
    const byLeague=new Map();
    for (const r of rounds) {
      if (!r.games.length || r.games.some(g=>g.kickoff<=now)) continue;
      if (!byLeague.has(r.league)) byLeague.set(r.league,[]);
      byLeague.get(r.league).push(r);
    }
    return [...byLeague.values()].map(list=>list[route.horizon-1]).filter(Boolean)
      .sort((a,b)=>a.games[0].kickoff-b.games[0].kickoff)
      .map(r=>{
        const games=r.games.map(g=>({...g,leg:r.leg}));
        return {
          scope:'round/'+r.key,
          league:r.league,
          roundLabel:label(r),
          title:leagueShort(r.league)+' · '+label(r),
          span:gameSpan(games),
          games
        };
      });
  }

  function formatKickoff(g) {
    const p=partsOf(g.kickoff);
    const d=cnDate(p?.ymd || '');
    return g.timeKnown
      ? e(d)+' '+e(p?.hm || '')
      : e(d)+' <span class="time-tbd">'+e(t('tbd'))+'</span>';
  }

  function view(catalog,sections,{merged=false,showLeagueIcon=false}={}) {
    if (!sections.length) return '<p class="state-card">'+e(t('noFixtures'))+'</p>';
    const team=tm=>({...catalog.team(tm.id),zh:tm.zh || catalog.team(tm.id).zh});
    return sections.map(section=>{
      const byId=new Map(section.games.map(g=>[g.id,g]));
      const picks=catalog.prematch.picks;
      const record=picks?.[section.scope]??picks?.[section.dayScope];
      const validPicks=Boolean(Array.isArray(record?.ids) && record.ids.length===byId.size &&
        new Set(record.ids).size===byId.size &&
        record.ids.every(id=>byId.has(id)) &&
        Array.isArray(record.items) && record.items.every(p=>byId.has(p?.id) && typeof p.reason==='string'));
      const pickMap=new Map();
      if (validPicks) record.items.forEach((p,i)=>pickMap.set(p.id,{rank:i,
        reason:i18n?.getLang()==='en' ? p.reasonEn || t('translationPending') : p.reason}));

      const ordered=validPicks && record.items.length
        ? [...record.items.map(p=>byId.get(p.id)), ...section.games.filter(g=>!pickMap.has(g.id))]
        : section.games;

      const heading=(!merged && section.title)
        ? '<header class="round-heading preview-round">'+(section.league?leagueIcon(section.league,'heading-ic'):'')+
            '<h2>'+e(section.title)+'</h2>'+(section.span?'<span>'+e(section.span)+'</span>':'')+'</header>'
        : '';

      const emptyNote=(validPicks && !record.items.length)
        ? '<p class="preview-empty-picks"><span class="picks-spark" aria-hidden="true">✦</span><span>'+e(t('emptyPicks'))+'</span></p>'
        : '';

      const listHtml='<div class="preview-list card-stack">'+ordered.map(g=>{
        const home=team(g.home), away=team(g.away);
        const pick=pickMap.get(g.id);
        const isPrimary=pick?.rank===0;
        const isSecondary=pick?.rank===1;
        const crestSize=isPrimary?'hero':'card';

        let statusHtml='';
        if (isPrimary) {
          statusHtml='<span class="ai-plaque is-primary" aria-label="'+e(t('aiMustWatchAria'))+'"><b>'+e(t('mustWatch'))+'</b><small>✦ AI</small></span>';
        } else if (isSecondary) {
          statusHtml='<span class="ai-plaque is-secondary" aria-label="'+e(t('aiWorthWatchingAria'))+'"><b>'+e(t('worthWatching'))+'</b><small>✦ AI</small></span>';
        } else if (g.leg) {
          statusHtml='<span class="preview-leg">'+e(g.leg===1?t('leg1'):t('leg2'))+'</span>';
        } else {
          statusHtml='<span class="preview-upcoming-tag">'+e(t('notStarted'))+'</span>';
        }

        const reasonHtml=pick
          ? '<p class="preview-reason"><span class="preview-reason-tag">✦ AI</span><span class="pick-reason">'+e(pick.reason)+'</span></p>'
          : '';

        return '<article class="preview-row'+(pick?' pick-card':'')+(isPrimary?' is-pick-primary':isSecondary?' is-pick-secondary':'')+'">'+
          (isPrimary?'<span class="card-glow pick-glow" aria-hidden="true"></span>':'')+
          '<div class="preview-main">'+
            '<div class="preview-time">'+(showLeagueIcon?leagueIcon(g.league,'card-ic'):'')+
              '<time class="time-val">'+formatKickoff(g)+'</time>'+
            '</div>'+
            '<span class="side home"><span class="team-name">'+e(teamLabel(home))+'</span>'+crest(home,crestSize)+'</span>'+
            '<span class="vs">vs</span>'+
            '<span class="side away">'+crest(away,crestSize)+'<span class="team-name">'+e(teamLabel(away))+'</span></span>'+
            '<div class="preview-status">'+statusHtml+'</div>'+
          '</div>'+
          reasonHtml+
        '</article>';
      }).join('')+'</div>';

      return '<section class="round-group preview-group"'+(section.league?' data-league="'+e(section.league)+'"':'')+'>'+
        heading+emptyNote+listHtml+'</section>';
    }).join('');
  }
  function leagueRounds(feed,league,now=Date.now()) {
    if (!feed || league==='all') return [];
    return feed.rounds
      .filter(r=>r.league===league && r.games.length && !r.games.some(g=>g.kickoff<=now))
      .slice(0,2)
      .map(r=>({round:r.round,leg:r.leg,label:label(r),key:r.key}));
  }

  window.Rate90.upcoming={sections,view,day,leagueRounds};
})();
