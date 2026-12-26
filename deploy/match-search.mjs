// Build a response for the existing share URL. Only public fixture data goes in.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

export const source = fileURLToPath(new URL('../public/', import.meta.url));
export const origin = 'https://r90.liderrr.cc';
export const matchUrl = (id, lang) => origin + '/?lang=' + lang + '&match=' + id;
const locale = {zh:'zh-CN', en:'en'};
const kickoff = m => m.date + 'T' + m.time + ':00+08:00';
const jsonForScript = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');

async function asset(file) {
  const text = (await readFile(join(source, 'ui/data', file + '.js'), 'utf8')).trim();
  const prefix = 'document.currentScript.rate90Data = ';
  if (!text.startsWith(prefix) || !text.endsWith(';')) throw Error('Invalid snapshot: ' + file);
  return JSON.parse(text.slice(prefix.length,-1));
}

export function eligible(m, updated) {
  return m.status === 'finished' && !m.replacedBy && /^\d{1,12}$/.test(m.id) &&
    Number.isFinite(m.rating) && m.rating >= 0 && m.rating <= 10 &&
    /^\d{4}-\d{2}-\d{2}$/.test(m.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time) &&
    Date.parse(kickoff(m)) <= updated && Array.isArray(m.radar) && m.radar.length === 6 &&
    m.radar.every(n=>Number.isFinite(n) && n >= 0 && n <= 100);
}

export function unratedIds(fixtures, rated) {
  const ids = fixtures.flatMap(m => [m.id,m.alias,m.replacedBy])
    .filter(id => /^\d{1,12}$/.test(id)).map(String);
  return [...new Set(ids)].filter(id => !rated.has(id));
}

export async function loadSite() {
  // Use the same translations, rating tiers and short reasons as the browser.
  // Run only the project's modules, never JavaScript from a data snapshot.
  const context = vm.createContext({window:{}, location:new URL(origin), URLSearchParams});
  for (const file of ['i18n','catalog','components','views']) {
    const path = join(source,'ui',file+'.js');
    vm.runInContext(await readFile(path,'utf8'), context, {filename:path});
  }
  const ui = context.window.Rate90;
  const template = await readFile(join(source,'index.html'),'utf8');
  const index = await asset('collected-index');
  const teams = new Map((await asset('teams')).map(t=>[String(t.id),t]));
  const updated = Date.parse(index.updatedAt);
  const games = [];
  const ids = new Set();
  for (const m of index.fixtures) {
    if (!eligible(m, updated) || !ui.catalog.isValidDate(m.date) ||
        !Object.hasOwn(ui.catalog.leagues, m.league)) continue;
    const home = teams.get(String(m.home)), away = teams.get(String(m.away));
    if (!home?.en || !away?.en || home === away) continue;
    const id = String(m.id);
    if (ids.has(id)) throw Error('Duplicate match: ' + id);
    ids.add(id);
    games.push({id, home, away, league:m.league, date:m.date, time:m.time, status:m.status,
      round:m.round, rating:m.rating, radar:m.radar, styleIds:Array.isArray(m.styleIds) ? m.styleIds : [],
      capturedAt:m.capturedAt, stylesCapturedAt:m.stylesCapturedAt});
  }
  if (!games.length) throw Error('Refusing to publish an empty match sitemap');
  const archived = await asset('process-ratings');
  const schedule = await asset('fixtures');
  const shellIds = unratedIds([...index.fixtures,...schedule,...(archived.fixtures ?? [])], ids);
  return {ui, template, games, updated, shellIds};
}

function replaceOnce(html, pattern, value) {
  const result = html.replace(pattern, () => value);
  if (result === html) throw Error('Missing or unchanged template section: ' + pattern);
  return result;
}

function alternates(id, e) {
  return ['zh','en','x-default'].map(lang =>
    '<link rel="alternate" hreflang="' + (locale[lang] || lang) + '" href="' +
    e(matchUrl(id, lang === 'en' ? 'en' : 'zh')) + '">').join('\n  ');
}

function withSummary(html, data, summary) {
  // Keep the original loading card and DOM for interactive sessions. The
  // ordinary HTML fallback and machine-readable data describe the same game.
  const ld = '<script type="application/ld+json">' + jsonForScript(data) + '</script>';
  const loading = '        <div class="state-card">正在载入比赛评分…</div>';
  html = replaceOnce(html,'</head>', '  ' + ld + '\n</head>');
  return replaceOnce(html, loading, loading + '\n        <noscript><style>#view>.state-card{display:none}</style>' +
    '<article class="state-card">' + summary + '</article></noscript>');
}

export function renderMatch(site, m, lang) {
  const {i18n, catalog, components, views} = site.ui;
  const e = catalog.escapeHtml;
  i18n.setLang(lang, {persist:false});
  const en = lang === 'en';
  const home = i18n.teamName(m.home), away = i18n.teamName(m.away);
  const duel = home + ' vs ' + away;
  const league = i18n.leagueName(m.league,'name');
  const round = m.round ? i18n.formatRound(m.league,m.round) : '';
  const time = kickoff(m);
  const when = en ? new Date(time).toISOString().slice(0,16).replace('T',' ') + ' UTC'
    : m.date + ' ' + m.time + ' 北京时间';
  const label = [league, round, when].filter(Boolean).join(' · ');
  const rating = i18n.t('focusRating') + ' ' + m.rating.toFixed(1) + '/10';
  const decision = components.matchVerdict(m).label;
  const reason = views.focusReason(m);
  const review = [rating, decision, reason].join(' · ');
  const dims = i18n.t('radarDims').map(([name], i)=>name + ' ' + m.radar[i] + '/100');
  const title = duel + ' · ' + label + (en ? ' | Spoiler-free rating | Rate90' : ' | 无剧透观赏评分 | Rate90');
  const description = duel + ' · ' + label + ' · ' + review;
  const url = matchUrl(m.id, lang);
  const data = {
    '@context':'https://schema.org', '@type':'WebPage', name:title, url, inLanguage:locale[lang],
    description, mainEntity:{
      '@type':'Review', author:{'@type':'Organization',name:'Rate90',url:origin+'/'},
      reviewRating:{'@type':'Rating',ratingValue:m.rating,bestRating:10,worstRating:0},
      reviewBody:review + ' · ' + dims.join(' · '),
      itemReviewed:{
        '@type':'SportsEvent', name:duel, sport:'Football', startDate:time,
        homeTeam:{'@type':'SportsTeam',name:home}, awayTeam:{'@type':'SportsTeam',name:away},
        superEvent:{'@type':'SportsEvent',name:league}
      }
    }
  };
  const meta = [
    '<title>' + e(title) + '</title>',
    '<link rel="canonical" href="' + e(url) + '">', alternates(m.id,e),
    '<meta name="description" content="' + e(description) + '">',
    '<meta property="og:title" content="' + e(title) + '">',
    '<meta property="og:description" content="' + e(description) + '">',
    '<meta property="og:url" content="' + e(url) + '">'
  ].join('\n  ');
  const html = replaceOnce(site.template, /<meta name="description"[^>]*>[\s\S]*?<\/title>/, meta)
    .replace('lang="zh-CN"', 'lang="' + locale[lang] + '"');
  return withSummary(html, data, '<h1>' + e(duel) + '</h1><p>' + e(label) + '</p><p>' +
    e(review) + '</p><p>' + e(dims.join(' · ')) + '</p>');
}

export function renderHome(site) {
  const {i18n, catalog, views} = site.ui;
  i18n.setLang('zh', {persist:false});
  const all = views.focusWindow({matches:site.games}).games;
  const {heroPicks,runnerPicks} = views.focusPicks(all);
  const picks = [...heroPicks,...runnerPicks];
  const items = picks.map((m,i)=>({
    '@type':'ListItem', position:i+1, url:matchUrl(m.id,'zh'),
    name:[i18n.teamName(m.home)+' vs '+i18n.teamName(m.away),m.date,
      '观赏评分 '+m.rating.toFixed(1)+'/10',views.focusReason(m)].join(' · ')
  }));
  const e = catalog.escapeHtml;
  const list = items.map(item=>'<li><a href="'+e(item.url)+'">'+e(item.name)+'</a></li>').join('');
  return withSummary(site.template, {
    '@context':'https://schema.org','@type':'CollectionPage',url:origin+'/',name:'Rate90 足球比赛回看推荐',
    inLanguage:'zh-CN',mainEntity:{'@type':'ItemList',itemListElement:items}
  }, '<h1>Rate90 足球比赛回看推荐</h1><ol>'+list+'</ol>');
}

const xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
const ns = 'http://www.sitemaps.org/schemas/sitemap/0.9';

export function sitemap(games, lang) {
  const rows = [...games].sort((a,b)=>Number(a.id)-Number(b.id)).map(m=>{
    const changed = [m.capturedAt,m.stylesCapturedAt].map(s=>Date.parse(s)).filter(Number.isFinite);
    const last = changed.length ? '<lastmod>'+new Date(Math.max(...changed)).toISOString()+'</lastmod>' : '';
    return '<url><loc>'+matchUrl(m.id,lang).replaceAll('&','&amp;')+'</loc>'+last+'</url>';
  });
  return xml+'<urlset xmlns="'+ns+'">\n'+rows.join('\n')+'\n</urlset>\n';
}

export function sitemapIndex() {
  return xml + '<sitemapindex xmlns="'+ns+'">\n' +
    ['sitemap.xml','sitemap-matches-zh.xml','sitemap-matches-en.xml'].map(name=>
      '<sitemap><loc>'+origin+'/'+name+'</loc></sitemap>').join('\n') +
    '\n</sitemapindex>\n';
}
