import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {loadSite, eligible, renderHome, renderMatch, sitemap, sitemapIndex, matchUrl, unratedIds} from './match-search.mjs';

const site = await loadSite();
const game = site.games.find(m => m.id === '209691') ?? site.games[0];
const graph = html => JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);

test('the original home, navigation, dialogs, loader and script order survive rendering', () => {
  const body = html => html.slice(html.indexOf('<body>')).replace(/\s*<noscript>[\s\S]*?<\/noscript>/g,'');
  const home = renderHome(site);
  for (const html of [home,renderMatch(site,game,'zh'),renderMatch(site,game,'en')]) {
    assert.equal(body(html),body(site.template));
  }
  const picks = graph(home).mainEntity.itemListElement;
  assert.ok(picks.length > 0);
  assert.ok(picks.every(item=>site.games.some(m=>matchUrl(m.id,'zh')===item.url)));
  assert.equal((sitemapIndex().match(/<sitemap>/g)??[]).length,3);
  for (const name of ['sitemap.xml','sitemap-matches-en.xml','sitemap-matches-zh.xml']) {
    assert.ok(sitemapIndex().includes('/'+name+'</loc>'));
  }
});

test('match responses use the existing UI, score, verdict and six dimensions in both languages', () => {
  for (const lang of ['zh', 'en']) {
    const html = renderMatch(site, game, lang);
    const data = graph(html);
    const url = matchUrl(game.id, lang);
    const rating = data.mainEntity;
    assert.equal(data.url, url);
    assert.ok(html.includes('rel="canonical" href="' + url.replace('&', '&amp;') + '"'));
    assert.equal(rating['@type'], 'Rating');
    assert.equal(rating.author.name, 'Rate90');
    assert.equal(rating.ratingValue, game.rating);
    assert.equal(rating.bestRating, 10);
    assert.equal(rating.worstRating, 0);
    assert.equal(data.temporalCoverage, game.date + 'T' + game.time + ':00+08:00');
    assert.deepEqual(data.about.map(t=>t.name), [game.home[lang], game.away[lang]]);
    assert.ok(rating.name.includes(site.ui.i18n.leagueName(game.league,'name')));
    assert.ok(rating.ratingExplanation.includes(site.ui.views.focusReason(game)));
    assert.ok(rating.ratingExplanation.includes(site.ui.components.matchVerdict(game).label));
    assert.doesNotMatch(JSON.stringify(data), /"@type":"(Sports)?Event"|"superEvent"|"location"/);
    for (const [i, [label]] of site.ui.i18n.t('radarDims').entries()) {
      assert.ok(html.includes(label + ' ' + game.radar[i] + '/100'));
      assert.ok(rating.description.includes(label + ' ' + game.radar[i] + '/100'));
    }
    assert.doesNotMatch(html, /replay-guides|g-directory|night-shortcut|guides\.css/);
  }
});

test('reject unscored, invalid, replaced or future matches and never interpolate result data', () => {
  for (const override of [{status:'live'}, {rating:null}, {rating:11}, {rating:true},
    {replacedBy:'99'}, {id:'../123'}, {date:'2999-12-31'}, {time:'25:00'}, {radar:[1,2]},
    {radar:[1,2,3,4,5,101]}, {radar:[1,2,3,4,5,false]}]) {
    assert.equal(eligible({...game, ...override}, site.updated), false);
  }
  const unsafe = {...game, home:{...game.home, zh:'</script><img src=x> & "球队"'},
    score:'PRIVATE_RESULT', winner:'PRIVATE_RESULT', events:['PRIVATE_RESULT']};
  const html = renderMatch(site, unsafe, 'zh');
  assert.doesNotMatch(html, /<img src=x>|PRIVATE_RESULT|home_score|away_score|score90/);
  assert.equal(graph(html).about[0].name, unsafe.home.zh);
});

test('one stable URL per eligible game per language, with the original publisher sitemap untouched', async () => {
  const base = await readFile(new URL('../public/sitemap.xml',import.meta.url), 'utf8');
  assert.ok(base.includes('<urlset'));
  assert.ok(site.games.length > 0);
  for (const lang of ['zh','en']) {
    const map = sitemap(site.games, lang);
    const locs = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1].replaceAll('&amp;', '&'));
    assert.equal(locs.length, site.games.length);
    assert.deepEqual(new Set(locs), new Set(site.games.map(m=>matchUrl(m.id,lang))));
    assert.doesNotMatch(map, /&(?!amp;)|undefined|<lastmod>Invalid/);
    assert.equal(map, sitemap([...site.games].reverse(), lang));
  }
});

test('numeric share links outside the rated set still receive the original app', () => {
  const rated = new Set(site.games.map(m=>m.id));
  assert.ok(site.shellIds.every(id=>/^\d{1,12}$/.test(id) && !rated.has(id)));
  const fixtures = [{id:209695,status:'notstarted'}, {id:'209680',replacedBy:'642951'},
    {id:'642951',alias:'900'}, {id:'../1'}, {id:209695}];
  assert.deepEqual(unratedIds(fixtures,new Set(['642951'])),['209695','209680','900']);
});
