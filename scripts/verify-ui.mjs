// DOM regression suite for the checked-in snapshot. Run with Node and jsdom 26:
// npm install --no-save --package-lock=false jsdom@26 && node scripts/verify-ui.mjs
// RATE90_JSDOM can point to an existing jsdom installation.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {JSDOM, ResourceLoader, VirtualConsole} = require(process.env.RATE90_JSDOM || 'jsdom');
const publicRoot = new URL('../public/', import.meta.url);
const home = 'https://rate90.test/index.html';
const mainMatch = '209642';
const taggedMatch = '209638';
const styles = ['关键先生','流畅配合'];

async function until(check, message) {
  const end = Date.now() + 6000;
  do {
    const result = check();
    if (result) return result;
    await delay(15);
  } while (Date.now() < end);
  assert.fail(message);
}

async function openApp(t, url, stored = {}, now = null, transformAsset = null) {
  const loaded = [];
  const errors = [];
  class LocalAssets extends ResourceLoader {
    fetch(address, options) {
      const target = new URL(address);
      const file = target.protocol === 'file:' ? target : new URL('.' + target.pathname, publicRoot);
      if ((!['file:', 'https:'].includes(target.protocol)) ||
          (target.protocol === 'https:' && target.origin !== new URL(home).origin) ||
          !file.href.startsWith(publicRoot.href)) {
        throw new Error('Unexpected resource ' + address);
      }
      // Validate image files without invoking optional native canvas decoders.
      // jsdom tests DOM behavior; real-browser checks cover image rendering.
      if (options?.element?.localName === 'img') {
        assert.ok(readFileSync(file).byteLength, 'Empty image '+file.href);
        return null;
      }
      const name = file.href.slice(publicRoot.href.length);
      loaded.push(name);
      const result = super.fetch(file.href);
      if (!transformAsset || !name.startsWith('ui/data/')) return result;
      const transformed = result.then(bytes => {
        const prefix = 'document.currentScript.rate90Data = ';
        const data = JSON.parse(bytes.toString().trim().slice(prefix.length,-1));
        transformAsset(name,data);
        return Buffer.from(prefix + JSON.stringify(data) + ';');
      });
      transformed.abort = () => result.abort?.();
      return transformed;
    }
  }
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(await readFile(new URL('index.html', publicRoot), 'utf8'), {
    url, runScripts: 'dangerously', resources: new LocalAssets(), virtualConsole: console,
    beforeParse(w) {
      if (now !== null) w.Date.now = () => now;
      // jsdom provides <details> interaction and localStorage on HTTP origins.
      // It does not implement native dialogs, layout or scrolling.
      w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      w.HTMLDialogElement.prototype.close = function () { this.open = false; };
      w.scrollTo = () => {};
      if (new URL(url).protocol !== 'file:') {
        for (const [key, value] of Object.entries(stored)) w.localStorage.setItem(key, value);
      }
    }
  });
  const {window} = dom;
  const {document} = window;
  t.after(() => { window.close(); assert.deepEqual(errors, []); });
  await until(() => document.querySelector('#view .filter-dock'), 'The application did not load');
  return {window, document, loaded};
}

function action(root, name, value) {
  const selector = '[data-act="' + name + '"]' + (value === undefined ? '' : '[data-val="' + value + '"]');
  const element = root.querySelector(selector);
  assert.ok(element, 'Missing control ' + selector);
  return element;
}

function card(document, id) {
  const entry = action(document.querySelector('#view'), 'details', id).closest('.match-card');
  assert.ok(entry, 'Missing match card for ' + id);
  return entry;
}

function visibleText(element) {
  const clone = element.cloneNode(true);
  clone.querySelectorAll('details:not([open]) > :not(summary), [hidden], [aria-hidden="true"], script, style')
    .forEach(child => child.remove());
  return clone.textContent.replace(/\s+/g, ' ').trim();
}

function assertRanking(group) {
  const ratings = [...group.querySelectorAll('.match-card .score-block')].map(score => {
    const value = Number.parseFloat(score.textContent);
    return Number.isFinite(value) ? value : -1;
  });
  assert.ok(ratings.length > 1);
  assert.deepEqual(ratings, [...ratings].sort((a, b) => b - a));
}

function assertMainCard(document) {
  const entry = card(document, mainMatch);
  assert.match(visibleText(entry), /曼城/);
  assert.match(visibleText(entry), /富勒姆/);
  assert.equal(entry.querySelector('.score-block').textContent.trim(), '6.5');
  const tagged = card(document,taggedMatch);
  for (const label of styles) {
    const icon = tagged.querySelector('[aria-label="' + label + '"]');
    assert.ok(icon?.querySelector('svg') || icon?.matches('svg'), 'Missing icon ' + label);
    assert.ok(!visibleText(tagged).includes(label), 'Visible text on icon-only card: ' + label);
  }
  assert.equal(entry.querySelector('[data-act="watch"]'),null);
  assert.doesNotMatch(visibleText(entry), /超燃必看|看看集锦|焦点之战|评分来源|可跳过|无剧透看点/);
}

test('dates resolve to whole competition rounds and selectors preserve card scores', async t => {
  const {document, window, loaded} = await openApp(t, home + '?view=date&date=2026-11-21');
  assert.equal(action(document,'league','all').getAttribute('aria-pressed'),'true');
  assert.deepEqual([...document.querySelectorAll('.round-group')].map(el => el.dataset.league + '/' + el.dataset.round).sort(),
    ['bl/10','l1/11','ll/13','pl/11','sa/12']);
  assertMainCard(document);
  assert.ok(action(document,'prevRound').disabled && action(document,'nextRound').disabled);
  assert.equal(document.querySelectorAll('[data-act="search"],[data-act="view"],.step-btn,.shortcut-hint,#snapshot-date').length,0);
  action(document,'league','pl').click();
  action(document,'toggleCal').click();
  action(document,'pickDate','2026-11-22').click();
  const group = document.querySelector('.round-group');
  assert.equal(group.dataset.round,'11');
  assert.equal(group.querySelectorAll('.match-card').length,10);
  assertRanking(group);
  assertMainCard(document);
  const select = document.querySelector('#round-picker');
  select.value = '10';
  select.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(document.querySelector('.round-group').dataset.round,'10');
  assert.ok(!loaded.some(x => /ui\/data\/(collected|rounds)\//.test(x)));
  action(document,'league','all').click();
  const currentGroups = [...document.querySelectorAll('.round-group')];
  assert.deepEqual(currentGroups.map(el=>el.dataset.league).sort(),['bl','cl','l1','ll','pl','sa']);
  const catalog = await window.Rate90.catalog.loadCatalog();
  for (const group of currentGroups) {
    const league = group.dataset.league;
    assert.equal(group.dataset.round,String(window.Rate90.catalog.latestPlayedRound(catalog,league)));
  }
  action(document,'toggleCal').click();
  for (const month of ['10','09','08','07']) action(document,'calMonth','2026-' + month).click();
  const early = action(document,'pickDate','2026-07-08');
  assert.match(early.title,/暂无评分/);
  early.click();
  assert.equal(document.activeElement,action(document,'toggleCal'));
  assert.equal(document.querySelectorAll('.round-group').length,1);
  assert.equal(document.querySelector('.round-group').dataset.league,'cl');
  assert.equal(document.querySelector('.round-group').dataset.round,'Qualification Round 1');
  assert.equal(action(document,'league','all').getAttribute('aria-pressed'),'true');
  assert.equal(document.querySelector('.round-group').querySelectorAll('.match-card').length,28);
  action(document,'method').click();
  const overlay = document.querySelector('#overlay');
  assert.match(overlay.textContent,/分数怎么看/);
  assert.equal(overlay.querySelectorAll('.method-dim').length,6);
  action(overlay,'close').click();
  const linked = await openApp(t,home + '?match=' + taggedMatch);
  const reasons = linked.document.querySelector('#overlay .detail-hero-tags');
  assert.deepEqual([...reasons.querySelectorAll('b')].map(el => el.textContent),[...catalog.byId.get(taggedMatch).styles]);
  assert.ok([...reasons.querySelectorAll('small')].every(el => el.textContent.length > 5));
  action(linked.document.querySelector('#overlay'),'detailTab','lineups').click();
  await until(() => linked.document.querySelector('.starters li'),'The linked match did not load');
});

test('each spoiler tab unlocks separately per match and the tactical panel displays one team', async t => {
  const oldAnalysis = '3比1后，穆里尼奥在70分钟用卡马文加换下居莱尔，80分钟再用卜拉欣·迪亚斯换下迪奥曼德。两次换人之间，埃因霍温仅有一次被封堵的射门；这些记录不足以证明皇马主动回收了防线。';
  const review = name => ({score:7,nodes:[{time:'终场',analysis:name,comment:'点评'}]});
  const {document} = await openApp(t, home + '?view=date&date=2026-11-21&match=' + mainMatch,{},null,(name,data)=>{
    if (name === 'ui/data/collected-index.js') data.fixtures.find(f=>f.id===mainMatch).tacticalCoverage=true;
    if (!name.startsWith('ui/data/collected/') || name.endsWith('-preview.js')) return;
    const match=data.matches.find(m=>m.id===mainMatch);
    if (match?.details) {
      match.details.tactics={home:review('主队独立分析'),away:review('客队独立分析')};
      match.details.tactics.home.nodes.unshift({time:'70′–80′',analysis:oldAnalysis,comment:'领先时保留向前接应点。'});
    }
  });
  const overlay = document.querySelector('#overlay');
  assert.ok(overlay.querySelector('.radar-svg'));
  action(overlay,'detailTab','lineups').click();
  await until(() => overlay.querySelectorAll('.starters li').length === 22, 'Expected both complete starting lineups');
  await until(() => overlay.querySelector('.starters')?.textContent.includes('鲁本·迪亚斯'), 'Expected Chinese squad names');
  for (const [side, formation, coach, captain] of [
    ['home', '4-2-3-1', '恩佐·马雷斯卡', '鲁本·迪亚斯'],
    ['away', '4-3-3', '阿尔瓦罗·阿韦洛亚', '巴锡']
  ]) {
    const team = overlay.querySelector('.lineup-team[data-side="' + side + '"]');
    assert.equal(team.querySelectorAll('.starters li').length, 11);
    assert.match(team.querySelector('.formation').textContent, new RegExp(formation));
    assert.ok(team.querySelector('.coach').textContent.includes(coach));
    const captainMark = team.querySelector('.starters .captain');
    assert.ok(captainMark?.closest('li').textContent.includes(captain));
    assert.ok([...team.querySelectorAll('.starters li')].every(row => /^\d+$/.test(row.querySelector('.shirt-number')?.textContent)));
  }
  assert.equal(overlay.querySelector('.detail-hero-tags'),null);
  assert.doesNotMatch(visibleText(overlay), /切尔基|116\.6|119\.0|揭晓|全场比分/);
  action(overlay,'detailTab','substitutes').click();
  assert.match(visibleText(overlay.querySelector('[data-panel="substitutes"]')), /切尔基/);
  action(overlay,'detailTab','stats').click();
  assert.ok(overlay.querySelector('[data-panel="guard"]'));
  assert.equal(document.activeElement,action(overlay,'cancelPeek'));
  assert.equal(overlay.querySelector('.match-stats'), null);
  action(overlay,'cancelPeek').click();
  assert.equal(document.activeElement,action(overlay,'detailTab','substitutes'));
  assert.ok(overlay.querySelector('[data-panel="substitutes"]'));
  action(overlay,'detailTab','stats').click();
  action(overlay,'confirmPeek','stats').click();
  assert.equal(document.activeElement,action(overlay,'detailTab','stats'));
  const statsText = visibleText(overlay.querySelector('[data-panel="stats"]'));
  for (const value of ['116.6','射门','射正','预期进球','控球','传中','抢断']) assert.ok(statsText.includes(value),value);
  assert.doesNotMatch(statsText,/全场比分|乌龙球|xG/);
  const minutes = [...overlay.querySelectorAll('.pressure-chart svg rect title')].map(item => Number.parseInt(item.textContent, 10));
  // The archived provider response for 209642 ends in minute 89.
  assert.deepEqual(minutes, Array.from({length: 89}, (_, i) => i + 1));
  action(overlay,'detailTab','events').click();
  assert.ok(overlay.querySelector('[data-panel="guard"]'));
  action(overlay,'confirmPeek','events').click();
  const eventText = visibleText(overlay.querySelector('[data-panel="events"]'));
  for (const value of ['换人','黄牌','费尔南德斯']) assert.ok(eventText.includes(value),value);
  assert.doesNotMatch(eventText,/进球|点球大战|全场比分/);
  assert.equal(action(overlay,'detailTab','events').textContent,'比赛动态');
  action(overlay,'detailTab','tactics').click();
  assert.ok(overlay.querySelector('[data-panel="guard"]'));
  assert.doesNotMatch(overlay.textContent,/主队独立分析|客队独立分析/);
  action(overlay,'confirmPeek','tactics').click();
  assert.match(overlay.textContent,/主队独立分析/);
  assert.match(overlay.textContent,/埃因霍温只完成一脚射门/);
  assert.doesNotMatch(overlay.textContent,/不足以证明/);
  assert.doesNotMatch(overlay.textContent,/客队独立分析/);
  action(overlay,'tacticalSide','away').click();
  assert.match(overlay.textContent,/客队独立分析/);
  assert.doesNotMatch(overlay.textContent,/主队独立分析/);
  action(overlay,'detailTab','stats').click();
  assert.ok(overlay.querySelector('[data-panel="stats"]'));
  action(overlay,'detailTab','tactics').click();
  assert.match(overlay.textContent,/客队独立分析/);
  action(overlay, 'close').click();
  action(document,'league','sa').click();
  action(document.querySelector('#view'), 'details', '210170').click();
  action(overlay,'detailTab','lineups').click();
  await until(() => overlay.querySelectorAll('.starters li').length === 22, 'Expected Como lineup');
  for (const tab of ['events','tactics']) {
    action(overlay,'detailTab',tab).click();
    assert.ok(overlay.querySelector('[data-panel="guard"]'));
    action(overlay,'cancelPeek').click();
  }
  action(overlay,'detailTab','stats').click();
  assert.ok(overlay.querySelector('[data-panel="guard"]'));
  action(overlay,'confirmPeek','stats').click();
  const stats = overlay.querySelector('[data-panel="stats"]');
  assert.doesNotMatch(visibleText(stats), /跑动距离|公里|\bkm\b/i);
});

test('wheeling over substitutions and cards uses the event panel scroll boundaries', async t => {
  const {document, window} = await openApp(t, home + '?match=' + mainMatch);
  const overlay = document.querySelector('#overlay');
  action(overlay,'detailTab','lineups').click();
  await until(() => overlay.querySelector('.starters li'), 'Expected match details');
  action(overlay, 'detailTab', 'events').click();
  action(overlay, 'confirmPeek', 'events').click();
  const panel = overlay.querySelector('[data-panel="events"]');
  // jsdom does not calculate layout. Model 500 pixels of available scrolling.
  Object.defineProperties(panel, {clientHeight: {value: 300}, scrollHeight: {value: 800}});
  for (const selector of ['.tl-sub-in', '.tl-icon.is-card']) {
    const target = panel.querySelector(selector);
    assert.ok(target, selector);
    for (const [top, deltaY, allowed] of [
      [0, -50, false], [0, 50, true], [250, -50, true], [250, 50, true],
      [500, -50, true], [500, 50, false]
    ]) {
      panel.scrollTop = top;
      const wheel = new window.WheelEvent('wheel', {bubbles: true, cancelable: true, deltaY});
      assert.equal(target.dispatchEvent(wheel), allowed, `${selector} at ${top}, wheel ${deltaY}`);
    }
  }
});

test('language switches teams, match details and guard labels and survives a reload', async t => {
  const {document, window} = await openApp(t, home + '?view=date&date=2026-11-21');
  assert.equal(document.documentElement.lang,'zh-CN');
  const route = window.location.href;
  action(document,'lang').click();
  assert.equal(document.documentElement.lang,'en');
  assert.equal(window.location.href,route);
  assert.match(visibleText(card(document,mainMatch)),/Manchester City/);
  assert.match(visibleText(card(document,mainMatch)),/Fulham/);
  assert.equal(document.querySelector('[data-act="watched"]'),null);
  const saved = Object.fromEntries(Object.entries(window.localStorage));
  const reloaded = await openApp(t, home + '?match=' + mainMatch, saved);
  const page = reloaded.document;
  const overlay = page.querySelector('#overlay');
  action(overlay,'detailTab','lineups').click();
  await until(() => overlay.querySelector('.starters li'),'Expected English lineups');
  assert.equal(page.documentElement.lang,'en');
  assert.match(overlay.querySelector('.coach').textContent,/Enzo Maresca/);
  assert.match(overlay.querySelector('.starters').textContent,/Rúben Dias/);
  assert.equal(action(overlay,'detailTab','lineups').textContent,'Lineups');
  action(overlay,'detailTab','events').click();
  assert.equal(action(overlay,'confirmPeek','events').textContent,'Take a peek');
  action(overlay,'close').click();
  action(page,'lang').click();
  assert.equal(page.documentElement.lang,'zh-CN');
  assert.doesNotMatch(visibleText(page.querySelector('#view')),/曼城/);
  page.querySelector('.focus-more-disclosure > summary').click();
  assert.match(visibleText(page.querySelector('#view')),/曼城/);
});

test('English guide links retain the chosen route language without changing the saved language', async t => {
  const saved={'rate90.v2.lang':'"zh"'};
  const {window,document}=await openApp(t,home+'?lang=en',saved);
  assert.equal(document.documentElement.lang,'en');
  assert.equal(window.localStorage.getItem('rate90.v2.lang'),'"zh"');
  action(document,'league','pl').click();
  assert.equal(new URL(window.location.href).searchParams.get('lang'),'en');
  assert.equal(window.localStorage.getItem('rate90.v2.lang'),'"zh"');
  const returned=await openApp(t,home,Object.fromEntries(Object.entries(window.localStorage)));
  assert.equal(returned.document.documentElement.lang,'zh-CN');
  assert.equal(action(returned.document,'nav','highlights').textContent,'精选');
});

test('direct-file entry supports the old top link and hash-addressed match details', async t => {
  const index = new URL('index.html', publicRoot);
  const legacy = await openApp(t, index.href + '#view=top');
  const groups = [...legacy.document.querySelectorAll('.round-group')];
  assert.equal(new Set(groups.map(el => el.dataset.league)).size,6);
  assert.equal(new Set(groups.map(el => el.dataset.league + '/' + el.dataset.round)).size,groups.length);
  assert.equal(legacy.document.querySelector('#round-picker').value,'current');
  assert.equal(groups.length,6);
  const allRounds = await openApp(t, index.href + '#round=all');
  const games = [...allRounds.document.querySelectorAll('.match-card [data-act="details"]')].map(el => el.dataset.val);
  assert.equal(new Set(games).size,games.length);
  assert.equal(games.length,(await allRounds.window.Rate90.catalog.loadCatalog()).matches.length);
  assert.equal(allRounds.document.querySelector('#round-picker').value,'all');
  assertRanking(legacy.document.querySelector('.round-group[data-league="pl"]'));
  const linked = await openApp(t, index.href + '#view=date&date=2026-11-21&match=' + mainMatch);
  const overlay = linked.document.querySelector('#overlay');
  assert.ok(overlay.querySelector('.radar-svg'));
  action(overlay,'detailTab','lineups').click();
  await until(() => overlay.open && overlay.querySelectorAll('.starters li').length === 22, 'File hash did not restore match details');
  assert.equal(overlay.querySelector('[data-act="watch"]'),null);
});

test('back and forward reopen the linked match; closing a direct link removes the match from the URL', async t => {
  const {document, window} = await openApp(t, home + '?view=date&date=2026-11-21');
  const overlay = document.querySelector('#overlay');
  action(document.querySelector('#view'), 'details', mainMatch).click();
  const matchParam = () => new URL(window.location.href).searchParams.get('match');
  assert.equal(matchParam(), mainMatch);
  window.history.back();
  await until(() => !overlay.open && matchParam() === null, 'Back did not restore the match list');
  window.history.forward();
  await until(() => overlay.open && matchParam() === mainMatch && overlay.querySelector('.radar-svg'), 'Forward did not restore the same match');

  const direct = await openApp(t, window.location.href);
  const shared = direct.document.querySelector('#overlay');
  await until(() => shared.querySelector('.radar-svg'), 'Direct match details did not finish loading');
  action(shared, 'close').click();
  assert.equal(shared.open, false);
  assert.equal(new URL(direct.window.location.href).searchParams.get('match'), null);
});

test('one round picker selects upcoming and historical fixtures and survives scope and history changes',async t=>{
  const now=Date.parse('2026-11-23T09:00:00Z');
  const {document,window}=await openApp(t,home+'?league=pl',{},now);
  const picker=()=>document.querySelector('#round-picker');
  const select=value=>{
    picker().value=value;
    picker().dispatchEvent(new window.Event('change',{bubbles:true}));
  };
  await until(()=>[...picker().options].some(o=>o.value==='next' && /12/.test(o.textContent)),'Upcoming round labels did not load');
  assert.equal(picker().options[0].textContent,'全部轮次');
  assert.equal(picker().querySelector('option[value="next"]').textContent,'第 12 轮');
  assert.equal(picker().querySelector('option[value="following"]').textContent,'第 13 轮');
  assert.equal(document.querySelector('.watch-mode,[data-act="future"],[data-act="historyView"]'),null);
  select('next');
  await until(()=>document.querySelector('.preview-row'),'Future schedule did not load');
  assert.equal(document.querySelectorAll('.preview-row').length,10);
  assert.equal(picker().value,'next');
  action(document,'nextRound').click();
  assert.equal(picker().value,'following');
  assert.match(document.querySelector('.preview-round').textContent,/13/);
  action(document,'league','all').click();
  assert.equal(picker().value,'current');
  select('following');
  assert.equal(document.querySelectorAll('.preview-round').length,5);
  assert.equal(document.querySelectorAll('.preview-row').length,48);
  const catalog = await window.Rate90.catalog.loadCatalog();
  const prematch = await window.Rate90.catalog.loadPrematch(catalog.prematchFile);
  const nextPl = window.Rate90.upcoming.sections(prematch,{league:'pl',horizon:1},now)[0];
  const upcomingDate = window.Rate90.upcoming.day(nextPl.games[0]);
  action(document,'toggleCal').click();
  action(document,'pickDate',upcomingDate).click();
  assert.ok(document.querySelectorAll('.preview-row').length>0);
  assert.ok([...document.querySelectorAll('.preview-row time')].every(t=>t.textContent.startsWith(window.Rate90.catalog.cnDate(upcomingDate))));
  window.history.back();
  await until(()=>picker().value==='following','Back did not restore the second future round');
  select('10');
  assert.ok(document.querySelector('.round-group[data-round="10"]'));
  select('all');
  assert.equal(picker().value,'all');
});

test('upcoming picks distinguish an empty selection, an unassessed date and a league-specific selection',async t=>{
  const now=Date.parse('2026-11-23T09:00:00Z');
  const {window,document}=await openApp(t,home,{},now);
  const {catalog,upcoming}=window.Rate90;
  const data=await catalog.loadCatalog();
  const feed=await catalog.loadPrematch(data.prematchFile);
  const first=feed.rounds.find(r=>r.league==='pl').games[0];
  const other={...feed.rounds.find(r=>r.league==='cl').games[0],kickoff:first.kickoff};
  const date=upcoming.day(first);
  const scope='date/'+date, record={ids:[first.id,other.id],items:[]};
  const preview={rounds:[],extra:[first,other],picks:{[scope]:record}};
  const render=league=>{
    const sections=upcoming.sections(preview,{date,league},now);
    const panel=document.createElement('div');
    panel.innerHTML=upcoming.view({...data,prematch:preview},sections);
    return panel;
  };
  assert.match(render('all').textContent,/暂无全场推荐/);
  assert.doesNotMatch(render('pl').textContent,/暂无全场推荐/);
  preview.picks[scope+'/pl']={ids:[first.id],items:[{id:first.id,reason:'双方近期都在末段创造机会。',reasonEn:'Both sides create late chances.'}]};
  assert.equal(render('pl').querySelectorAll('.pick-card').length,1);
  assert.equal(render('pl').querySelector('.pick-reason').textContent,'双方近期都在末段创造机会。');
  assert.equal(render('cl').querySelector('.pick-card'),null);
  window.Rate90.i18n.setLang('en');
  assert.equal(render('pl').querySelector('.pick-reason').textContent,'Both sides create late chances.');
});

test('highlights keep lineups and the upcoming feed off the initial load', async t => {
  const {document,window,loaded}=await openApp(t,home);
  const data=await window.Rate90.catalog.loadCatalog();
  assert.ok(!loaded.includes('ui/data/players-zh.js'));
  assert.ok(!loaded.some(name=>name.startsWith('ui/data/prematch-')));
  if (!data.prematchFile) return;
  action(document,'nav','matches').click();
  await until(()=>loaded.includes('ui/data/'+data.prematchFile+'.js'),'Opening fixtures should load the upcoming feed');
  assert.equal(loaded.filter(name=>name.startsWith('ui/data/prematch-')).length,1);
  assert.ok(!loaded.includes('ui/data/players-zh.js'));
});

test('focus homepage supports periods, copy, league shortcuts, logo and shared match closure',async t=>{
  const {window,document}=await openApp(t,home);
  assert.ok(document.querySelector('.focus-hero'));
  assert.ok(document.querySelector('.page-shell.is-focus-home'));
  assert.equal(document.querySelector('#promo-rail').hidden,true);
  assert.equal(document.querySelectorAll('.focus-stage-card .focus-radar-label').length,6 * document.querySelectorAll('.focus-stage-card').length);
  assert.equal(document.querySelector('.focus-tags,.focus-eyebrow,.focus-verdict'),null);
  const title=document.querySelector('.focus-stage-title');
  const range=document.createRange();
  range.selectNodeContents(title);
  window.getSelection().addRange(range);
  title.click();
  assert.equal(document.querySelector('#overlay').open,false);
  window.getSelection().removeAllRanges();
  for (const entry of ['.focus-primary','.focus-runner-card']) {
    const id=document.querySelector(entry).dataset.val;
    document.querySelector(entry).click();
    await until(()=>document.querySelector('#overlay').open,'Focus detail did not open');
    assert.equal(new URL(window.location.href).searchParams.get('match'),id);
    action(document.querySelector('#overlay'),'close').click();
  }
  assert.equal(document.querySelector('#top-nav button').dataset.val,'highlights');
  let copied='';
  Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async value=>{copied=value;}}});
  action(document,'copyPick').click();
  await until(()=>copied && document.querySelector('.focus-copy-status').textContent,'Pick was not copied');
  assert.match(copied,/无剧透足球回看指南/);
  assert.match(copied,/观赏评分/);
  const feedback=action(document,'copyPick').previousElementSibling;
  assert.equal(feedback.getAttribute('role'),'status');
  assert.equal(feedback.textContent,window.Rate90.i18n.t('copiedLink'));
  assert.doesNotMatch(copied,/比分|射门|射正|xG|进球数/);
  const pick = action(document, 'copyPick').dataset.val;
  const permalink = window.Rate90.search.match(pick, 'zh');
  if (permalink) {
    const url = new URL(permalink, home);
    assert.ok(copied.endsWith(url.href));
    assert.equal(document.querySelector('.focus-primary').href, url.href);
    assert.equal(url.search, '');
    assert.match(url.pathname, /^\/zh\/matches\/[a-z0-9-]+\/$/);
  } else {
    assert.match(copied,/match=/);
  }
  assert.equal(action(document,'copyPick').querySelector('.morph-path').dataset.morph,'check');
  assert.ok(document.querySelector('#live-status').textContent);
  for (const period of ['7d','auto']) {
    action(document,'period',period).click();
    assert.equal(action(document,'period',period).getAttribute('aria-pressed'),'true');
  }
  action(document,'league','bl').click();
  assert.ok(document.querySelector('.page-shell.is-focus-home'));
  assert.equal(document.querySelector('#promo-rail').hidden,true);
  assert.ok(document.querySelector('.focus-hero'));
  assert.equal(new URL(window.location.href).searchParams.get('view'),'highlights');
  assert.equal(new URL(window.location.href).searchParams.get('league'),'bl');
  action(document,'nav','highlights').click();
  assert.equal(new URL(window.location.href).searchParams.get('league'),'bl');
  action(document,'home').click();
  assert.ok(document.querySelector('.focus-hero'));
  assert.equal(document.querySelector('.focus-jump,.focus-secondary-grid'),null);
  action(document,'league','pl').click();
  assert.ok(document.querySelector('.focus-hero'));
  action(document.querySelector('.focus-tail'),'nav','matches').click();
  assert.ok(document.querySelector('#date-picker'));
  assert.equal(new URL(window.location.href).searchParams.get('league'),'pl');
  assert.equal(document.querySelector('.page-shell.is-focus-home'),null);
  assert.equal(document.querySelector('#promo-rail').hidden,false);
  action(document,'home').click();
  action(document.querySelector('.focus-tail'),'nav','matches').click();
  assert.ok(document.querySelector('#date-picker'));
  const linked=await openApp(t,home+'?match='+mainMatch);
  await until(()=>linked.document.querySelector('#overlay').open,'Shared match did not open');
  action(linked.document.querySelector('#overlay'),'close').click();
  assert.ok(linked.document.querySelector('.focus-hero'));
});



test('every league stays in highlights, preserves periods and restores the schedule context',async t=>{
  const {window,document}=await openApp(t,home);
  for (const period of ['7d','auto']) {
    action(document,'period',period).click();
    for (const league of ['pl','cl','ll','sa','bl','l1','all']) {
      action(document,'league',league).click();
      const params=new URL(window.location.href).searchParams;
      assert.equal(params.get('view'),'highlights');
      assert.equal(params.get('league')||'all',league);
      assert.equal(params.get('period')||'auto',period);
      assert.equal(action(document,'period',period).getAttribute('aria-pressed'),'true');
      assert.equal(document.querySelector('#promo-rail').hidden,true);
      assert.ok(document.querySelector('.page-shell.is-focus-home'));
      assert.ok(document.querySelector('.focus-stage-card'),league+' '+period);
      if (league!=='all') assert.ok(document.querySelector('[data-focus] .dock-ic'));
    }
  }
  const catalog=await window.Rate90.catalog.loadCatalog();
  for (const lang of ['zh','en']) {
    if(window.Rate90.i18n.getLang()!==lang) action(document,'lang').click();
    for (const league of ['pl','cl']) {
      action(document,'league',league).click();
      assert.ok(document.querySelector('.focus-stage-card'));
      assert.ok(document.querySelector('.focus-runner-card'));
      const label=lang==='zh'?(league==='pl'?'浏览英超完整赛程 →':'浏览欧冠完整赛程 →'):
        (league==='pl'?'Full Premier League Schedule →':'Full Champions League Schedule →');
      assert.equal(document.querySelector('.focus-browse').textContent,label);
      document.querySelector('.focus-browse').click();
      assert.equal(new URL(window.location.href).searchParams.get('view'),'matches');
      assert.equal(new URL(window.location.href).searchParams.get('league'),league);
      assert.equal(document.querySelector('.round-group').dataset.round,String(window.Rate90.catalog.latestPlayedRound(catalog,league)));
      assert.equal(document.querySelector('#promo-rail').hidden,false);
      assert.equal(document.querySelector('.page-shell.is-focus-home'),null);
      action(document,'nav','highlights').click();
      action(document,'nav','rankings').click();
      assert.equal(new URL(window.location.href).searchParams.get('league'),league);
      assert.equal(document.querySelector('#promo-rail').hidden,false);
      action(document,'nav','highlights').click();
      action(document,'nav','matches').click();
      assert.equal(new URL(window.location.href).searchParams.get('league'),league);
      assert.equal(document.querySelector('#promo-rail').hidden,false);
      action(document,'nav','highlights').click();
    }
  }
});

test('ranking scales and mean markers stay local to each league across sorts and languages', async t => {
  const {document} = await openApp(t, home + '?view=rankings');
  for (const [lang, sort] of [['zh', 'share'], ['en', 'avg']]) {
    if (lang === 'en') {
      action(document, 'lang').click();
      action(document, 'rankSort', sort).click();
    }
    const sections = document.querySelectorAll('.rank-section[data-league]');
    assert.ok(sections.length > 1);
    for (const section of sections) {
      assert.ok(section.querySelector('.rank-card.is-sort-' + sort));
      assert.equal(section.querySelector('th[aria-sort]').className, 'col-' + sort);
      const rows = [...section.querySelectorAll('tbody tr')];
      const shares = rows.map(row => {
        const [full, count] = row.querySelector('.rank-share-frac').textContent.split('/').map(Number);
        assert.equal(count, Number(row.querySelector('.col-rated').textContent));
        return full / count;
      });
      const max = Math.max(...shares);
      const mean = shares.reduce((sum, share) => sum + share, 0) / shares.length;
      const pos = max ? Math.round(mean / max * 100) : 0;
      const label = (lang === 'en' ? 'League avg ' : '联赛均值 ') + Math.round(mean * 100) + '%';
      assert.equal(section.querySelector('.round-heading .rank-league-avg').textContent, label);
      rows.forEach((row, idx) => {
        assert.equal(row.className, idx < 3 ? 'is-rank-' + (idx + 1) : '');
        assert.equal(row.querySelector('.rank-bar-fill').style.width, (max ? Math.round(shares[idx] / max * 100) : 0) + '%');
        assert.equal(row.querySelector('.rank-bar-avg')?.style.left, pos > 4 && pos < 96 ? pos + '%' : undefined);
        assert.equal(row.querySelector('.rank-share-val').textContent, Math.round(shares[idx] * 100) + '%');
      });
    }
  }
  action(document, 'league', 'pl').click();
  assert.match(document.querySelector('.rank-card-bar .rank-league-avg').textContent, /^League avg \d+%$/);

  const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]);
  const phoneRules = rules.filter(rule => rule.media?.mediaText === '(max-width: 640px)')
    .flatMap(rule => [...rule.cssRules]);
  const track = phoneRules.find(rule => rule.selectorText === '.rank-bar-track').style;
  assert.equal(rules.find(rule => rule.selectorText === '.rank-bar-track').style.width, '120px');
  assert.equal(phoneRules.find(rule => rule.selectorText === '.rank-table .col-rated').style.display, 'none');
  assert.notEqual(track.display, 'none');
  assert.equal(track.width, '64px');
  assert.equal(track.height, '4px');
  assert.equal(track.getPropertyValue('grid-row'), '2');
  const name = rules.find(rule => rule.selectorText === '.rank-team-name').style;
  assert.equal(name.getPropertyValue('white-space'), 'nowrap');
  assert.equal(name.getPropertyValue('text-overflow'), 'ellipsis');
});

test('ranking bars show exact hit counts, zero hits, and score tiers at display precision', async t => {
  const {window, document} = await openApp(t, home);
  const {rankingsView} = window.Rate90.views;
  const teams = [
    {id: 'first', count: 11, hits: 3, other: 6},
    {id: 'second', count: 5, hits: 1, other: 7.5},
    {id: 'third', count: 11, hits: 2, other: 6.8},
    {id: 'fourth', count: 11, hits: 1, other: 6},
    {id: 'fifth', count: 5, hits: 0, other: 4}
  ];
  const matches = teams.flatMap(({id, count, hits, other}) => Array.from({length: count}, (_, i) => ({
    league: 'pl', status: 'finished', date: '2026-11-20', time: '18:00',
    home: {id, en: id, zh: id}, away: {id: id + i}, rating: i < hits ? 8 : other
  })));
  const host = document.createElement('div');
  function render(games) {
    host.innerHTML = rankingsView({catalog: {matches: games}, route: {league: 'pl', sort: 'share'}});
  }
  render(matches);
  assert.equal(host.querySelector('.rank-share-frac').textContent, '3/11');
  assert.equal(host.querySelector('.rank-league-avg').textContent, '联赛均值 15%');
  const fills = [...host.querySelectorAll('.rank-bar-fill')];
  assert.deepEqual(fills.map(el => el.style.width), ['100%', '73%', '67%', '33%', '0%']);
  assert.deepEqual(fills.map(el => el.classList[1]), ['is-leader', 'is-above', 'is-above', 'is-below', 'is-zero']);
  assert.equal(host.querySelector('.rank-share-val.is-zero').textContent, '0%');
  assert.equal(host.querySelector('.rank-bar-avg').style.left, '55%');

  const css = await readFile(new URL('ui/site.css', publicRoot), 'utf8');
  assert.doesNotMatch(css, /\.rank-avg-pill\.tier-|transition\s*:\s*all\b/i);
  for (const score of [4, 6.4, 6.5, 6.9, 6.96, 7.6, 7.96, 9]) {
    render(matches.map(m => ({...m, rating: score})));
    const pill = host.querySelector('.rank-avg-pill');
    const displayed = Number(score.toFixed(1));
    assert.equal(Number(pill.textContent), displayed);
    const tier = window.Rate90.catalog.ratingTier(displayed).cls;
    assert.ok(pill.classList.contains(tier));
    assert.ok([...document.styleSheets].some(sheet =>
      [...sheet.cssRules].some(rule => rule.selectorText === '.rank-avg-pill.' + tier && rule.style.background)));
    assert.equal(pill.classList.contains('is-high-avg'), displayed >= 7 && displayed < 8);
    assert.equal(host.querySelector('.rank-bar-avg'), null);
    assert.equal(host.querySelector('.rank-bar-fill').style.width, score >= 8 ? '100%' : '0%');
  }
  render([]);
  assert.ok(host.querySelector('.state-card'));
  assert.equal(host.querySelector('.rank-league-avg'), null);
});

test('legacy weekend links keep a rated pick for every league',async t=>{
  const {document,window}=await openApp(t,home+'?period=weekend');
  for (const league of ['all','pl','cl','ll','sa','bl','l1']) {
    action(document,'league',league).click();
    assert.equal(new URL(window.location.href).searchParams.get('period'),'weekend');
    assert.deepEqual([...document.querySelectorAll('[data-act="period"]')].map(b=>b.dataset.val),['auto','7d']);
    assert.ok(document.querySelector('.focus-stage-card'),league);
    assert.equal(document.querySelector('#view .state-card'),null);
  }
});

test('weekend UCL selection falls back to one played round and seven days includes both played rounds',async t=>{
  const {window,document}=await openApp(t,home,{},null,(name,data)=>{
    if(name!=='ui/data/collected-index.js') return;
    const source=data.fixtures.find(m=>m.rating>=8 && m.league==='pl');
    for (const [round,date] of [[20,'2026-12-01'],[21,'2026-12-02']]) {
      [9.5,8.8,8.6,8.4,7.5,7].forEach((rating,i)=>data.fixtures.push({...source,
        id:'ucl-fallback-'+round+'-'+i,alias:undefined,league:'cl',round,date,day:date,time:'20:00',rating,
        capturedAt:'2026-12-07T00:00:00Z',observedAt:'2026-12-07T00:00:00Z',stylesCapturedAt:'2026-12-07T00:00:00Z'}));
    }
    for (const date of ['2026-12-05','2026-12-06']) data.fixtures.push({...source,
      id:'weekend-anchor-'+date,alias:undefined,round:30,date,day:date,time:'20:00',rating:9.5,
      capturedAt:'2026-12-07T00:00:00Z',observedAt:'2026-12-07T00:00:00Z',stylesCapturedAt:'2026-12-07T00:00:00Z'});
  });
  action(document,'league','cl').click();
  const catalog=await window.Rate90.catalog.loadCatalog();
  assert.equal(window.Rate90.catalog.latestPlayedRound(catalog,'cl'),21);
  const ids=()=>[...document.querySelectorAll('#view [data-act="details"]')].map(el=>el.dataset.val);
  assert.equal(ids().length,6);
  assert.ok(ids().every(id=>id.startsWith('ucl-fallback-21-')));
  assert.equal(document.querySelector('[data-focus]').dataset.focus,'ucl-midweek');
  assert.equal(document.querySelector('.dock-round').textContent,'12月2日');
  for (const selector of ['.focus-stage-card','.focus-runner-card','.focus-more-disclosure','.focus-browse']) assert.ok(document.querySelector(selector),selector);
  action(document,'period','7d').click();
  assert.equal(ids().length,12);
  action(document,'period','auto').click();
  assert.equal(ids().length,6);
  assert.ok(ids().every(id=>id.startsWith('ucl-fallback-21-')));
});

test('legacy query and hash links stay on schedules while explicit highlights links use posters',async t=>{
  for (const suffix of ['?league=pl','?round=10','?date=2026-11-21','?view=matches','#view=top']) {
    const {document}=await openApp(t,home+suffix);
    assert.equal(action(document,'nav','matches').getAttribute('aria-current'),'page');
    assert.ok(document.querySelector('#date-picker'));
    assert.equal(document.querySelector('#promo-rail').hidden,false);
    assert.equal(document.querySelector('.focus-hero'),null);
  }
  for (const base of [home,new URL('index.html',publicRoot).href]) {
    const {document}=await openApp(t,base+(base.startsWith('file:')?'#':'?')+'view=highlights&league=pl');
    assert.equal(action(document,'nav','highlights').getAttribute('aria-current'),'page');
    assert.ok(document.querySelector('.focus-stage-card'));
    assert.ok(document.querySelector('.focus-runner-card'));
    assert.equal(document.querySelector('#promo-rail').hidden,true);
    assert.equal(document.querySelector('.focus-browse').textContent,'浏览英超完整赛程 →');
  }
});

test('focus layout resets for rankings and teams; copy failure stays visible in both languages',async t=>{
  const {window,document}=await openApp(t,home);
  Object.defineProperty(window.navigator,'clipboard',{value:{writeText:async()=>{throw new Error('Unavailable');}}});
  for (const lang of ['zh','en']) {
    if(window.Rate90.i18n.getLang()!==lang) action(document,'lang').click();
    action(document,'copyPick').click();
    await until(()=>document.querySelector('.focus-copy-status').textContent,'Copy failure did not appear');
    assert.equal(action(document,'copyPick').previousElementSibling.textContent,window.Rate90.i18n.t('focusCopyFailed'));
  }
  action(document,'nav','rankings').click();
  assert.equal(document.querySelector('#promo-rail').hidden,false);
  assert.equal(document.body.classList.contains('is-focus-home'),false);
  action(document,'team').click();
  assert.equal(document.querySelector('#promo-rail').hidden,false);
  assert.equal(document.querySelector('.page-shell.is-focus-home'),null);
  action(document,'home').click();
  assert.equal(document.querySelector('#promo-rail').hidden,true);
});


test('focus posters contain only crests and localized axes; metadata and judgments appear once',async t=>{
  const {window,document}=await openApp(t,home);
  for (const lang of ['zh','en']) {
    const {i18n}=window.Rate90;
    if(i18n.getLang()!==lang) action(document,'lang').click();
    const axes=Array.from(i18n.t('radarDims'),d=>d[1]);
    assert.deepEqual(Array.from(i18n.t('focusRadarAxes')),axes);
    for(const card of document.querySelectorAll('.focus-stage-card')) {
      const poster=card.querySelector('.focus-stage-poster');
      assert.equal(poster.querySelectorAll('.crest').length,2);
      assert.deepEqual(Array.from(poster.querySelectorAll('.focus-radar-label'),el=>el.textContent),axes);
      assert.equal(poster.textContent.replace(/\s/g,''),axes.join(''));
      assert.deepEqual([...card.querySelector('.focus-stage-info').children].map(el=>el.classList[0]),['focus-info-head','focus-stage-title','focus-judgment','focus-actions']);
      assert.equal(card.querySelectorAll('.focus-stage-title > span').length,2);
      assert.equal(card.querySelector('.focus-versus').textContent,'vs');
      assert.equal(card.querySelector('.focus-primary').textContent,lang==='zh'?'看本场详情':'Match Details');
      assert.ok(card.querySelector('.focus-primary svg'));
      const share=card.querySelector('.focus-info-head > .focus-meta + .focus-share-wrap > .focus-copy-status + .focus-copy');
      const label=lang==='zh'?'分享':'Share';
      assert.equal(share.getAttribute('aria-label'),label);
      assert.equal(share.title,label);
      assert.equal(share.textContent,'');
      assert.ok(share.querySelector('svg'));
      assert.equal(card.querySelector('.focus-actions').childElementCount,1);
      assert.doesNotMatch(card.querySelector('.focus-meta').textContent,/CST|\//);
      assert.equal(card.querySelectorAll('.score-block').length,1);
      assert.equal(card.querySelectorAll('.focus-reason').length,1);
      assert.equal(card.querySelectorAll('.focus-primary').length,1);
      assert.doesNotMatch(card.textContent,/WEEKEND PICK|FULL MATCH|比分|射门|射正|xG|goals?|winner/i);
    }
  }
});

test('hero title switches layout with localized names and visual width thresholds',async t=>{
  const {window,document}=await openApp(t,home);
  const {catalog,i18n,views}=window.Rate90;
  const source=(await catalog.loadCatalog()).matches.find(m=>m.status==='finished' && Number.isFinite(m.rating));
  const root=document.createElement('div');
  for (const [homeName,awayName,stacked] of [
    ['马赛','勒芒',false],['埃因霍温','布鲁日',false],['考文垂','水晶宫',false],
    ['甲乙丙丁戊己','ＡＢＣ',false],['甲乙丙丁戊己','ＡＢＣD',true],
    ['甲乙丙丁戊己A','队',true],['FC','Real Racing Club',true]
  ]) {
    const m={...source,home:{zh:homeName,en:'Olympique de Marseille'},away:{zh:awayName,en:'Le Mans'}};
    for (const lang of ['zh','en']) {
      i18n.setLang(lang,{persist:false});
      root.innerHTML=views.highlightsView({catalog:{matches:[m]},route:{league:'all'}});
      const title=root.querySelector('.focus-stage-title');
      assert.equal(title.classList.contains('is-stacked'),lang==='en'||stacked,homeName+' vs '+awayName);
      assert.equal(title.textContent,i18n.teamName(m.home)+' vs '+i18n.teamName(m.away));
    }
  }
});

test('hero rating tiers use localized labels and each radar resolves its own gradients',async t=>{
  const {window,document}=await openApp(t,home);
  const catalog=await window.Rate90.catalog.loadCatalog();
  const source=catalog.matches.find(m=>m.status==='finished' && m.radar?.length===6);
  for (const lang of ['zh','en']) {
    window.Rate90.i18n.setLang(lang,{persist:false});
    for (const [rating,tier,zh,en] of [[9,'inferno','神仙局','Instant Classic'],[8,'focus','必看全场','Full-Match Pick'],[7.9,'highlights','精选回看','Top Replay']]) {
      const matches=['first','second'].map(id=>({...source,id,rating}));
      const root=document.createElement('div');
      root.innerHTML=window.Rate90.views.highlightsView({catalog:{matches},route:{league:'all'}});
      const card=root.querySelector('.focus-stage-card.tier-'+tier);
      assert.equal(card.querySelector('.focus-judgment strong').textContent,lang==='zh'?zh:en);
      const ids=[...root.querySelectorAll('svg defs [id]')].map(n=>n.id);
      assert.equal(ids.length,new Set(ids).size);
      for (const svg of root.querySelectorAll('.focus-radar')) {
        const fill=svg.querySelector('.focus-radar-shape').getAttribute('fill');
        const gradient=svg.querySelector(fill.slice(4,-1));
        assert.ok(gradient);
        assert.deepEqual([...gradient.children].map(stop=>Number(stop.getAttribute('stop-opacity'))),
          svg.classList.contains('is-mini')?[.26,.22]:[.78,.22]);
      }
    }
  }
});

test('expanded recommendations use a distinct score color for each rating tier in both themes',async t=>{
  const {window,document}=await openApp(t,home);
  const source=(await window.Rate90.catalog.loadCatalog()).matches.find(m=>m.status==='finished' && Number.isFinite(m.rating));
  const ratings=[...Array(10).fill(9.5),9,8,7.9,6.4,4.4];
  const matches=ratings.map((rating,i)=>({...source,id:'rating-'+i,rating}));
  const root=document.createElement('div');
  root.innerHTML=window.Rate90.views.highlightsView({catalog:{matches},route:{league:'all'}});
  document.body.append(root);
  root.querySelector('summary').click();
  const scores=root.querySelectorAll('.focus-more .match-card .score-block');
  assert.equal(scores.length,5);
  const tierRules=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules])
    .filter(rule=>rule.selectorText?.includes('.focus-more') && rule.selectorText.includes('.score-block') && rule.style.color);
  for(const theme of ['dark','light']) {
    document.documentElement.dataset.theme=theme;
    const colors=[theme==='dark'?'#FB7185':'#DC2626','var(--brand)','var(--ink)','var(--ink-2)','var(--ink-3)'];
    assert.deepEqual([...scores].map(score=>tierRules.findLast(rule=>score.matches(rule.selectorText))?.style.color),colors);
  }
});

test('focus shelf follows rating tiers, keeps every remaining pick, and opens the remaining list',async t=>{
  const {window,document}=await openApp(t,home);
  const catalog=await window.Rate90.catalog.loadCatalog();
  for(const lang of ['zh','en']) {
    if(window.Rate90.i18n.getLang()!==lang) action(document,'lang').click();
    const games=window.Rate90.views.focusWindow(catalog).games;
    const picks=window.Rate90.views.focusPicks(games);
    const runners=[...document.querySelectorAll('.focus-runner-card')];
    assert.deepEqual(runners.map(el=>el.dataset.val),Array.from(picks.runnerPicks,m=>m.id));
    assert.equal(document.querySelector('#focus-runners-title').textContent,lang==='zh'?'精彩对决':'Top Matchups');
    for (const el of runners) {
      const route=window.Rate90.search.match(el.dataset.val,lang);
      assert.equal(el.querySelector('button,a'),null);
      if (route) {
        assert.equal(el.tagName,'A');
        assert.equal(el.href,new URL(route,home).href);
        assert.ok(el.pathname.startsWith('/'+lang+'/matches/'));
      } else {
        assert.equal(el.tagName,'BUTTON');
        assert.equal(el.type,'button');
      }
    }
    assert.ok(runners.every(el=>el.querySelectorAll('.focus-runner-teams .team-name').length===2));
    const stage=document.querySelector('.focus-hero');
    const shelf=document.querySelector('.focus-runners');
    assert.equal(document.querySelector('.focus-short'),null);
    const tail=document.querySelector('.focus-tail');
    assert.equal(stage.nextElementSibling,shelf);
    assert.equal(shelf.nextElementSibling,tail);
    const ids=[...document.querySelectorAll('#view [data-act="details"]')].map(el=>el.dataset.val);
    assert.equal(ids.length,games.length);
    assert.equal(new Set(ids).size,ids.length);
    const disclosure=tail.querySelector('details');
    assert.equal(disclosure.open,false);
    assert.equal(disclosure.querySelectorAll('.match-card').length,picks.remaining.length);
    assert.equal(disclosure.querySelector('summary').textContent,window.Rate90.i18n.t('focusRemaining',{count:picks.remaining.length}));
    assert.equal(disclosure.querySelector('[data-act="nav"]'),null);
    assert.equal(tail.querySelector('.focus-browse').textContent,lang==='zh'?'浏览完整赛程 →':'Full Schedule →');
    disclosure.querySelector('summary').click();
    assert.equal(disclosure.open,true);
    const row=disclosure.querySelector('[data-act="details"]');
    const id=row.dataset.val;
    row.click();
    await until(()=>document.querySelector('#overlay').open,'Remaining match did not open');
    assert.equal(new URL(window.location.href).searchParams.get('match'),id);
    action(document.querySelector('#overlay'),'close').click();
  }
});

// Synthetic latest-window fixtures leave production snapshot data untouched.
function focusScene(ratings) {
  return (name,data) => {
    if(name!=='ui/data/collected-index.js') return;
    const source=data.fixtures.find(m=>m.rating>=8 && m.league==='pl');
    ratings.forEach((rating,i)=>data.fixtures.push({...source,id:'focus-test-'+i,alias:undefined,
      date:'2026-12-04',day:'2026-12-04',time:'20:00',round:20,rating,
      capturedAt:'2026-12-05T00:00:00Z',observedAt:'2026-12-05T00:00:00Z',stylesCapturedAt:'2026-12-05T00:00:00Z',
      radar:[20+i*5,40,65,85-i*3,95,75],styleIds:['end-to-end','late-drama'],styles:['对攻','悬念'],
      score:'SPOILER_SCORE',winner:'SPOILER_WINNER',shots:123456,xG:654321
    }));
  };
}

// jsdom has no layout engine: model only browser geometry/scroll APIs here.
// Selection, events, state, navigation and disclosure all run the shipping app.
function layoutRail(window,rail,width=900) {
  const track=rail.querySelector('.focus-track'), cards=[...track.children];
  const hero=rail.dataset.focusRail==='hero';
  let viewport=width;
  const gap=()=>viewport<760?10:hero?14:12;
  const cardWidth=()=>hero?(cards.length>1?viewport-(viewport<760?32:80):viewport):
    viewport<760&&cards.length>1?Math.min(viewport*.78,288):cards.length>3?(viewport-24-64)/3:(viewport-(cards.length-1)*12)/cards.length;
  const total=()=>Math.max(viewport,cards.length*cardWidth()+(cards.length-1)*gap());
  Object.defineProperties(track,{clientWidth:{get:()=>viewport},scrollWidth:{get:total}});
  track.getBoundingClientRect=()=>({left:0,right:viewport,width:viewport});
  cards.forEach((card,i)=>{
    Object.defineProperties(card,{offsetLeft:{get:()=>i*(cardWidth()+gap())},offsetWidth:{get:cardWidth}});
    card.getBoundingClientRect=()=>({left:card.offsetLeft-track.scrollLeft,right:card.offsetLeft-track.scrollLeft+cardWidth(),width:cardWidth()});
  });
  const calls=[];
  track.scrollTo=options=>{
    calls.push(options);
    track.scrollLeft=Math.max(0,Math.min(total()-viewport,options.left));
    track.dispatchEvent(new window.Event('scroll'));
    track.dispatchEvent(new window.Event('scrollend'));
  };
  window.dispatchEvent(new window.Event('resize'));
  return {track,cards,calls,resize(width){viewport=width;track.scrollLeft=Math.min(track.scrollLeft,total()-viewport);window.dispatchEvent(new window.Event('resize'));}};
}

test('single hero and up to three runners have no desktop controls; mobile runners still slide',async t=>{
  for(const ratings of [[9.2],[8.9,8.5],[9.2,8.8,8.4,7.5,7.2]]) {
    const {window,document}=await openApp(t,home,{},null,focusScene(ratings));
    const hero=document.querySelector('.focus-hero'), runners=document.querySelector('.focus-runners');
    const heroLayout=layoutRail(window,hero);
    assert.equal(heroLayout.cards.length,1);
    assert.equal(hero.querySelector('.focus-rail-controls'),null);
    assert.equal(hero.dataset.scrollable,'false');
    assert.equal(hero.dataset.canPrev,'false');
    assert.equal(hero.dataset.canNext,'false');
    if(!runners) continue;
    const runnerLayout=layoutRail(window,runners);
    assert.equal(runners.querySelector('.focus-rail-controls'),null);
    assert.equal(runners.dataset.scrollable,'false');
    assert.equal(runners.dataset.canNext,'false');
    if(runnerLayout.cards.length>1) {
      runnerLayout.resize(362);
      assert.equal(runners.dataset.scrollable,'true');
      assert.equal(runners.dataset.canNext,'true');
      runnerLayout.cards[1].click();
      assert.equal(document.querySelector('#overlay').open,false);
      assert.ok(runnerLayout.track.scrollLeft>0);
      assert.equal(runnerLayout.cards[1].dataset.active,'true');
      runnerLayout.resize(900);
      assert.equal(runners.dataset.canNext,'false');
      assert.equal(runners.dataset.canPrev,'false');
    }
  }
});

test('both rails synchronize edge clicks, arrows, keyboard, native scroll and end fades in both languages',async t=>{
  const {window,document}=await openApp(t,home,{},null,focusScene([9.8,9.5,9.2,8.9,8.8,8.6,8.5,8.3,8.1,7.8,7.2]));
  for(const lang of ['zh','en']) {
    if(window.Rate90.i18n.getLang()!==lang) action(document,'lang').click();
    const hero=document.querySelector('.focus-hero'), runners=document.querySelector('.focus-runners');
    const h=layoutRail(window,hero), r=layoutRail(window,runners);
    assert.equal(h.cards.length,3);
    assert.equal(r.cards.length,6);
    const ids=[...document.querySelectorAll('#view [data-act="details"]')].map(el=>el.dataset.val);
    assert.equal(ids.length,11);
    assert.equal(new Set(ids).size,11);
    const reasons=r.cards.map(card=>card.querySelector('.focus-runner-reason').textContent);
    assert.equal(new Set(reasons).size,6);
    assert.doesNotMatch(document.querySelector('#view').innerHTML,/SPOILER_SCORE|SPOILER_WINNER|123456|654321/);
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'1 / 3');
    assert.equal(hero.dataset.canPrev,'false');
    assert.equal(hero.dataset.canNext,'true');
    assert.equal(action(hero,'focusStep','-1').disabled,true);
    // Mouse focus must not scroll the exposed button before click interception.
    const pointer=new window.Event('pointerdown',{bubbles:true,cancelable:true});
    Object.defineProperty(pointer,'pointerType',{value:'mouse'});
    h.cards[1].querySelector('.focus-primary').dispatchEvent(pointer);
    assert.equal(pointer.defaultPrevented,true);
    assert.equal(h.track.scrollLeft,0);
    // Even the primary button in a non-active card switches without opening.
    h.cards[1].querySelector('.focus-primary').click();
    assert.equal(document.querySelector('#overlay').open,false);
    assert.equal(h.cards[1].dataset.active,'true');
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'2 / 3');
    assert.equal(hero.dataset.canPrev,'true');
    assert.equal(hero.dataset.canNext,'true');
    action(hero,'focusStep','1').click();
    assert.equal(h.cards[2].dataset.active,'true');
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'3 / 3');
    assert.equal(hero.dataset.canNext,'false');
    assert.equal(action(hero,'focusStep','1').disabled,true);
    h.cards[1].click();
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'2 / 3');
    hero.dispatchEvent(new window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'1 / 3');
    // Model a touch/trackpad gesture ending at the last snap position.
    h.track.scrollLeft=h.track.scrollWidth-h.track.clientWidth;
    h.track.dispatchEvent(new window.Event('scroll'));
    h.track.dispatchEvent(new window.Event('scrollend'));
    assert.equal(hero.querySelector('.focus-rail-count').textContent,'3 / 3');
    assert.equal(hero.dataset.canNext,'false');
    h.cards[2].querySelector('.focus-stage-title').click();
    await until(()=>document.querySelector('#overlay').open,'Active hero content did not open details');
    assert.equal(new URL(window.location.href).searchParams.get('match'),h.cards[2].dataset.pickId);
    action(document.querySelector('#overlay'),'close').click();
    action(runners,'focusStep','1').click();
    assert.ok(r.track.scrollLeft>0);
    assert.equal(runners.dataset.canPrev,'true');
    action(runners,'focusStep','-1').click();
    assert.equal(r.track.scrollLeft,0);
    // The partial fourth runner switches; a fully visible runner opens.
    r.cards[3].click();
    assert.equal(document.querySelector('#overlay').open,false);
    assert.ok(r.track.scrollLeft>0);
    assert.equal(runners.dataset.canNext,'false');
    assert.equal(action(runners,'focusStep','1').disabled,true);
    r.cards[4].click();
    await until(()=>document.querySelector('#overlay').open,'Visible runner did not open details');
    action(document.querySelector('#overlay'),'close').click();
    const count=hero.querySelector('.focus-rail-count').textContent;
    action(document,'theme').click();
    assert.equal(hero.querySelector('.focus-rail-count').textContent,count);
    assert.equal(document.querySelector('.focus-more-disclosure').open,false);
    assert.equal(document.querySelector('.focus-short'),null);
    assert.ok(document.querySelector('.focus-more-disclosure [data-val="focus-test-9"]'));
    document.querySelector('.focus-more-disclosure > summary').click();
    assert.equal(document.querySelector('.focus-more-disclosure').open,true);
  }
});

test('focus rail honors reduced motion and settles without native scrollend',async t=>{
  const {window,document}=await openApp(t,home,{},null,focusScene([9.5,9.2]));
  window.matchMedia=()=>({matches:true});
  const hero=document.querySelector('.focus-hero'), h=layoutRail(window,hero);
  action(hero,'focusStep','1').click();
  assert.equal(h.calls.at(-1).behavior,'instant');
  h.track.scrollLeft=0;
  h.track.dispatchEvent(new window.Event('scroll'));
  await delay(160);
  assert.equal(hero.querySelector('.focus-rail-count').textContent,'1 / 2');
  assert.equal(hero.dataset.canPrev,'false');
  assert.equal(h.cards[0].dataset.active,'true');
});
