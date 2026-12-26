import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const i18nSource=await readFile(new URL('../public/ui/i18n.js',import.meta.url),'utf8');
const detailsSource=await readFile(new URL('../public/ui/match-detail.js',import.meta.url),'utf8');

function app(url, saved='zh') {
  const values=new Map([['rate90.v2.lang',JSON.stringify(saved)]]);
  const window={};
  const document={documentElement:{}};
  const location=new URL(url);
  const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  const context=vm.createContext({window,document,location,localStorage,URLSearchParams});
  vm.runInContext(i18nSource,context);
  window.Rate90.catalog={escapeHtml:value=>String(value??'')};
  window.Rate90.components={icon:()=>''};
  vm.runInContext(detailsSource,context);
  return {i18n:window.Rate90.i18n,render:window.Rate90.renderMatchFacts,values,document,location};
}

test('explicit link language applies to the route without overwriting the saved preference',()=>{
  const {i18n,values,document,location}=app('https://rate90.example/?lang=en');
  assert.equal(i18n.getLang(),'en');
  assert.equal(document.documentElement.lang,'en');
  assert.equal(values.get('rate90.v2.lang'),'"zh"');
  location.search='';
  i18n.setLang(i18n.readLang(),{persist:false});
  assert.equal(i18n.getLang(),'zh');
  i18n.setLang('en');
  assert.equal(values.get('rate90.v2.lang'),'"en"');
  assert.equal(app('file:///index.html#lang=en').i18n.getLang(),'en');
});

test('English tactical timestamps translate halftime within ranges and single points',()=>{
  const {render}=app('https://rate90.example/?lang=en');
  const m={home:{en:'Home',zh:'主队'},away:{en:'Away',zh:'客队'},tacticalCoverage:true};
  const nodes=['赛前','35′–中场','中场','中场–60′','终场'].map(time=>({
    time,analysis:'分析',comment:'点评',analysisEn:'Analysis',commentEn:'Comment',
  }));
  const html=render(m,{tactics:{home:{score:8,nodes}}},{activeTab:'tactics'});
  assert.match(html,/35′–HT/);
  assert.match(html,/HT–60′/);
  assert.match(html,/>HT</);
  assert.doesNotMatch(html,/中场|赛前|终场/);
});

test('integrated Highlights, Rankings, and Team views render in both Chinese and English using Rate90 tiers',async()=>{
  const componentsSource=await readFile(new URL('../public/ui/components.js',import.meta.url),'utf8');
  const viewsSource=await readFile(new URL('../public/ui/views.js',import.meta.url),'utf8');
  const values=new Map([['rate90.v2.lang','"zh"']]);
  const window={};
  const document={documentElement:{}};
  const location=new URL('https://rate90.example/');
  const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
  const context=vm.createContext({window,document,location,localStorage,URLSearchParams});
  vm.runInContext(i18nSource,context);
  vm.runInContext(await readFile(new URL('../public/ui/catalog.js',import.meta.url),'utf8'),context);
  vm.runInContext(componentsSource,context);
  vm.runInContext(viewsSource,context);
  const home={id:'18',en:'Arsenal',zh:'阿森纳',crest:'18.png'};
  const away={id:'12',en:'Manchester City',zh:'曼城',crest:'12.png'};
  const matches=Array.from({length:5},(_,i)=>({
    id:String(100+i),league:'pl',round:7+i,date:`2026-11-${18+i}`,time:'22:00',status:'finished',
    home,away,rating:i===0?9.1:8.2,styles:['对攻大战'],styleIds:['end-to-end']
  }));
  const catalog={matches,team:id=>id==='18'?home:away};
  const {highlightsView,rankingsView,teamView}=window.Rate90.views;

  const hlZh=highlightsView({catalog,route:{tab:'highlights',league:'all',period:'7d'}});
  assert.match(hlZh,/精选回看/);
  assert.match(hlZh,/阿森纳/);
  assert.match(hlZh,/tier-inferno/);

  const monday = [
    {...matches[0], id:'late-sunday', date:'2026-11-23', time:'03:45'},
    {...matches[0], id:'after-weekend', date:'2026-11-23', time:'08:00'},
  ];
  const weekend = highlightsView({catalog:{matches:[...matches,...monday]},route:{league:'all',period:'weekend'}});
  assert.match(weekend,/11月20日 – 11月23日/);
  assert.match(weekend,/data-val="late-sunday"/);
  assert.doesNotMatch(weekend,/data-val="after-weekend"/);

  const rkZh=rankingsView({catalog,route:{tab:'rankings',league:'pl',sort:'share'}});
  assert.match(rkZh,/球队观赏性榜/);
  assert.match(rkZh,/联赛均值 100%/);
  assert.match(rkZh,/rank-avg-pill great">8.4/);
  assert.doesNotMatch(rkZh,/class="rank-bar-avg"/);
  assert.match(rkZh,/crests\/18\.png/);

  const tmZh=teamView({catalog,route:{tab:'team',team:'18',league:'pl',sort:'rating'}});
  assert.match(tmZh,/返回榜单/);
  assert.match(tmZh,/阿森纳/);

  window.Rate90.i18n.setLang('en',{persist:false});
  const rkEn=rankingsView({catalog,route:{tab:'rankings',league:'pl',sort:'avg'}});
  assert.match(rkEn,/Watchability Rankings/);
  assert.match(rkEn,/League avg 100%/);
  assert.match(rkEn,/Arsenal/);
  const tmEn=teamView({catalog,route:{tab:'team',team:'18',league:'pl',sort:'date'}});
  assert.match(tmEn,/Back to Rankings/);
  assert.match(tmEn,/Manchester City/);

  // Brand manifesto sticky card & 6-axis Hexagon Radar (both EN and ZH)
  const {promoRail,radarSvg,matchCard}=window.Rate90.components;
  const promoEn=promoRail();
  assert.match(promoEn,/NO SPOILERS · NO DULL 90S/);
  assert.match(promoEn,/90 minutes of pure classics!/);
  const sampleMatch={...matches[0],radar:[94,91,88,95,84,80]};
  const radarEn=radarSvg(sampleMatch);
  for (const label of ['Goal Threat','Nonstop Action','Match Drama','End-to-End','Match Tempo','Big Moments']) {
    assert.ok(radarEn.includes(label),label);
  }
  assert.doesNotMatch(radarEn,/%|\/25|\/15/);

  window.Rate90.i18n.setLang('zh',{persist:false});
  const promoZh=promoRail();
  assert.match(promoZh,/没有剧透 · 告别平庸/);
  assert.match(promoZh,/只看 90 分钟神仙爽局！/);
  assert.match(promoZh,/怎么打分 →/);
  const radarZh=radarSvg(sampleMatch);
  for (const label of ['门前杀机','全程高能','悬念迭起','精彩对攻','攻防节奏','高光瞬间']) {
    assert.ok(radarZh.includes(label),label);
  }
  const cardZh=matchCard(sampleMatch,{isHero:true});
  assert.match(cardZh,/score-popover" aria-hidden="true"/);
  assert.match(cardZh,/radar-svg is-inferno/);
  assert.doesNotMatch(hlZh,/score-legend/);
});

test('timezone selector defaults to Beijing and converts card times and weekend spans consistently',async()=>{
  const componentsSource=await readFile(new URL('../public/ui/components.js',import.meta.url),'utf8');
  const viewsSource=await readFile(new URL('../public/ui/views.js',import.meta.url),'utf8');
  const values=new Map();
  const window={};
  const document={documentElement:{}};
  const location=new URL('https://rate90.example/');
  const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
  const context=vm.createContext({window,document,location,localStorage,URLSearchParams});
  vm.runInContext(i18nSource,context);
  const i18n=window.Rate90.i18n;
  assert.equal(i18n.getTimeZone(),'Asia/Shanghai');

  window.Rate90.catalog={
    leagues:{l1:{name:'法甲',short:'法甲',image:'l1.png'},pl:{name:'英超',short:'英超',image:'pl.svg'}},
    escapeHtml:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    ratingTier:r=>r>=8?{cls:'tier-great'}:{cls:'tier-good'},
    cnDate:d=>i18n.formatDate(d),
    dateSpan:rows=>i18n.formatSpan(rows),
    roundName:(l,r)=>i18n.formatRound(l,r),
    sortMatches:rows=>rows,
    pickHeroIds:rows=>new Set(rows.slice(0,1).map(m=>m.id)),
    latestPlayedRound:()=>11
  };
  vm.runInContext(componentsSource,context);
  vm.runInContext(viewsSource,context);

  const sat={id:'sat',league:'pl',round:11,date:'2026-11-21',time:'04:00',status:'finished',
    home:{id:'1',en:'Arsenal',zh:'阿森纳'},away:{id:'2',en:'Chelsea',zh:'切尔西'},rating:8.2,styles:[],styleIds:[]};
  const sunLate={id:'sun-late',league:'l1',round:11,date:'2026-11-23',time:'03:45',status:'finished',
    home:{id:'3',en:'Marseille',zh:'马赛'},away:{id:'4',en:'Le Mans',zh:'勒芒'},rating:8.5,styles:[],styleIds:[]};

  // Default Beijing (UTC+8): Saturday 04:00 & Monday 03:45 → span 11月21日 – 11月23日
  const zhBeijing=window.Rate90.views.highlightsView({catalog:{matches:[sat,sunLate]},route:{league:'all',period:'weekend'}});
  assert.match(zhBeijing,/11月21日 – 11月23日/);
  assert.match(zhBeijing,/11月23日 03:45/);

  // Switch to London (GMT = UTC+0 in November) + English: Fri Nov 20 20:00 & Sun Nov 22 19:45 → span Nov 20 – Nov 22
  i18n.setTimeZone('Europe/London');
  assert.equal(values.get('rate90.v2.tz'),'"Europe/London"');
  i18n.setLang('en',{persist:false});
  const enLondon=window.Rate90.views.highlightsView({catalog:{matches:[sat,sunLate]},route:{league:'all',period:'weekend'}});
  assert.match(enLondon,/Nov 20 – Nov 22/);
  assert.match(enLondon,/Nov 22 19:45/);
  assert.equal(i18n.matchTimeHm(sat),'20:00');

  // Switch to US Eastern (EST = UTC-5 in November): Sun Nov 22 14:45
  i18n.setTimeZone('America/New_York');
  const enNy=window.Rate90.views.highlightsView({catalog:{matches:[sat,sunLate]},route:{league:'all',period:'weekend'}});
  assert.match(enNy,/Nov 22 14:45/);
});

async function focusApp() {
  const window = {}, document = {documentElement:{}};
  const context = vm.createContext({window,document,location:new URL('https://rate90.example/'),localStorage:{getItem:()=>null,setItem:()=>{}},URLSearchParams});
  for (const file of ['i18n','catalog','components','views']) vm.runInContext(await readFile(new URL('../public/ui/'+file+'.js',import.meta.url),'utf8'),context);
  return window.Rate90;
}
const focusMatch = (id,date,extra={}) => ({id,date,time:'20:00',league:'pl',round:10,status:'finished',rating:8.2,home:{zh:'主队',en:'Home'},away:{zh:'客队',en:'Away'},styleIds:[],styles:[],radar:[50,60,70,80,90,75],...extra});

test('dynamic focus chooses UCL, live and completed weekends, and recent fallback deterministically',async()=>{
  const {views} = await focusApp();
  const ucl = [1,2,3].map(n=>focusMatch('cl'+n,'2026-11-18',{league:'cl'}));
  const domestic = focusMatch('domestic','2026-11-17');
  assert.equal(views.focusWindow({matches:[...ucl,domestic]}).kind,'ucl-midweek');
  assert.equal(views.focusWindow({matches:[...ucl,domestic]}).games.length,4);
  assert.equal(views.focusWindow({matches:ucl.slice(0,2)}).kind,'recent-7d');
  const fri = focusMatch('fri','2026-11-20'), sun = focusMatch('sun','2026-11-22');
  assert.equal(views.focusWindow({matches:[fri,focusMatch('sat','2026-11-21')]}).kind,'weekend-live');
  assert.equal(views.focusWindow({matches:[fri,sun]}).kind,'weekend-done');
  assert.equal(views.focusWindow({matches:[fri,sun,focusMatch('pending','2026-11-22',{status:'scheduled',rating:null})]}).kind,'weekend-live');
  assert.equal(views.focusWindow({matches:[fri,sun,focusMatch('monday','2026-11-23')]}).kind,'recent-7d');
  assert.equal(views.focusWindow({matches:[]}).games.length,0);
  const fallback=views.focusWindow({matches:[...ucl,focusMatch('old','2026-11-08',{league:'bl'})]},'bl');
  assert.equal(fallback.games[0].id,'old');
  assert.equal(views.focusWindow({matches:[...ucl,focusMatch('older','2026-09-01',{league:'bl'})]},'bl').games[0].id,'older');
});


test('single-league auto focus uses the global window or exactly the latest played round',async()=>{
  const {views,catalog:helpers}=await focusApp();
  for (const league of ['cl','pl','ll','sa','bl','l1']) {
    for (const latestDate of ['2026-11-18','2026-11-04']) {
      const old=focusMatch('old','2026-11-03',{league,round:4,rating:9.9});
      const latest=[1,2,3,4,5,6].map(n=>focusMatch('latest'+n,latestDate,{league,round:5,rating:9.6-n/2}));
      const pending=focusMatch('pending','2026-11-25',{league,round:6,status:'scheduled',rating:null});
      const weekend=[focusMatch('fri','2026-11-20',{league:'other'}),focusMatch('sun','2026-11-22',{league:'other'})];
      const catalog={matches:[old,...latest,pending,...weekend],roundsByLeague:{[league]:[4,5,6]},groups:new Map([[league,new Map([[4,[old]],[5,latest],[6,[pending]]])]])};
      assert.equal(helpers.latestPlayedRound(catalog,league),5);
      const focus=views.focusWindow(catalog,league);
      assert.deepEqual(Array.from(focus.games,m=>m.id),latest.map(m=>m.id));
      assert.equal(focus.kind,league==='cl'?'ucl-midweek':'recent-7d');
      assert.equal(focus.span,helpers.dateSpan(latest));
      assert.deepEqual(Array.from(views.focusWindow(catalog,league,'weekend').games,m=>m.id),latest.map(m=>m.id));
      assert.equal(views.focusWindow(catalog,league,'7d').games.length,latestDate==='2026-11-18'?6:7);
      const html=views.highlightsView({catalog,route:{league,period:'auto'}});
      for (const part of ['dock-ic','focus-hero','focus-runner-card','focus-browse']) assert.ok(html.includes(part),part);
      assert.equal((html.match(/class="focus-runner-card /g)||[]).length,5);
      assert.doesNotMatch(html,/focus-more-disclosure/);
      // A played game inside the global window takes priority over the round fallback.
      const current=focusMatch('current','2026-11-22',{league,round:6});
      catalog.matches.push(current);
      assert.deepEqual(Array.from(views.focusWindow(catalog,league).games,m=>m.id),['current']);
    }
  }
});

test('weekend links find the last populated weekend and an unrated round cannot hide rated games',async()=>{
  const {views}=await focusApp();
  const games=[focusMatch('global','2026-11-22'),focusMatch('fri','2026-10-30',{league:'cl',round:3}),
    focusMatch('sun','2026-11-01',{league:'cl',round:3}),focusMatch('midweek','2026-11-04',{league:'cl',round:4}),
    focusMatch('unrated','2026-11-11',{league:'cl',round:5,rating:null})];
  const catalog={matches:games,roundsByLeague:{cl:[3,4,5]},groups:new Map([['cl',new Map([[5,[games.at(-1)]]])]])};
  assert.deepEqual(Array.from(views.focusWindow(catalog,'cl','weekend').games,m=>m.id),['sun','fri']);
  assert.deepEqual(Array.from(views.focusWindow(catalog,'cl','auto').games,m=>m.id),['midweek']);
  assert.deepEqual(Array.from(views.focusWindow(catalog,'cl','7d').games,m=>m.id),['midweek','sun','fri']);
  for (const period of ['auto','7d','weekend']) assert.equal(views.focusWindow(catalog,'bl',period).games.length,0);
});

test('local seven-day fallback crosses rounds and reports only the actual dates',async()=>{
  const {views}=await focusApp();
  const catalog={matches:[
    focusMatch('global','2026-11-22'),
    focusMatch('old','2026-10-29',{league:'cl',round:2}),
    focusMatch('boundary','2026-10-30',{league:'cl',round:3}),
    focusMatch('first','2026-11-04',{league:'cl',round:4}),
    focusMatch('last','2026-11-05',{league:'cl',round:4})
  ]};
  assert.equal(views.focusWindow(catalog,'cl','auto').span,'11月4日 – 11月5日');
  const week=views.focusWindow(catalog,'cl','7d');
  assert.equal(week.span,'10月30日 – 11月5日');
  assert.deepEqual(Array.from(week.games,m=>m.id),['last','first','boundary']);
});

test('runner metadata uses compact Chinese dates and localized English dates in the selected timezone',async()=>{
  const {views,i18n}=await focusApp();
  const matches=[9.5,8.8,8.6,8.4,7.5,7].map((rating,i)=>focusMatch('time'+i,'2026-11-22',{league:'sa',rating,time:'01:00'}));
  for (const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    for (const tz of ['Asia/Shanghai','Europe/London']) {
      i18n.setTimeZone(tz,{persist:false});
      const html=views.highlightsView({catalog:{matches},route:{league:'sa'}});
      const metadata=[...html.matchAll(/class="focus-runner-meta">([\s\S]*?)<\/span><\/span>/g)];
      assert.equal(metadata.length,5);
      const date=tz==='Asia/Shanghai'?(lang==='zh'?'11/22 01:00':'Nov 22 01:00'):(lang==='zh'?'11/21 17:00':'Nov 21 17:00');
      for (const [,meta] of metadata) assert.ok(meta.includes(date),meta);
    }
  }
});

function assertFocusReasonLength(reason,lang) {
  const count=lang==='zh' ? Array.from(reason.replace(/[\s\p{P}]/gu,'')).length : reason.split(/\s+/).length;
  assert.ok(count > 0 && count <= (lang==='zh'?18:10),reason);
  assert.doesNotMatch(reason,/[。.!！?？]$/);
  assert.doesNotMatch(reason.replace(/90 分钟|\b(?:all|the|the full) 90\b/g,''),/\d/);
}

test('focus reasons and hero remain spoiler-free in both languages',async()=>{
  const {views,i18n} = await focusApp();
  const m=focusMatch('hero','2026-11-22',{rating:9.2,styleIds:['end-to-end','late-drama'],styles:['对攻大战','尾声悬念'],score:'3-2',shots:30,xG:4.5});
  for (const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const reason=views.focusReason(m);
    assert.doesNotMatch(reason,/3-2|比分|射门|射正|xG|shots|goalscorer/i);
    assertFocusReasonLength(reason,lang);
    const html=views.highlightsView({catalog:{matches:[m]},route:{league:'all',period:'auto'}});
    assert.match(html,/focus-hero/);
    assert.doesNotMatch(html,/3-2|射门|射正|xG|shots/i);
    assert.doesNotMatch(html,/focus-mobile-guide|focus-tags|focus-verdict|focus-eyebrow/);
    assert.doesNotMatch(html,/focus-jump|focus-secondary-grid|data-act="focusLeague"/);
    assert.match(html,/class="btn focus-browse" data-act="nav" data-val="matches"/);
    assert.doesNotMatch(views.focusReason({...m,styleIds:[]}),/undefined|NaN/);
  }
});

test('short picks exclude hero, prioritize highlight tags then radar with stable rating ties',async()=>{
  const {views}=await focusApp();
  const hero=focusMatch('hero','2026-11-22',{rating:9.5});
  const a=focusMatch('a','2026-11-22',{rating:7,styleIds:['highlight-reel'],radar:[0,0,0,0,0,20]});
  const b=focusMatch('b','2026-11-22',{rating:7.9,radar:[0,0,0,0,0,95]});
  assert.equal(views.shortPick([hero,a,b],'hero').id,'a');
  assert.equal(views.shortPick([hero,{...a,styleIds:[]},b],'hero').id,'b');
  assert.equal(views.shortPick([hero,{...a,rating:8.5},{...b,rating:8.1}],'hero'),undefined);
  assert.equal(views.shortPick([hero],'hero'),undefined);
  for (const exclude of [new Set(['hero','a']), ['hero','a']]) assert.equal(views.shortPick([hero,a,b],exclude).id,'b');
  assert.equal(views.shortPick([hero,a,b],new Set(['hero','a','b'])),undefined);
});

test('all eleven focus styles have distinct localized reasons without match outcomes or statistics',async()=>{
  const {views,i18n}=await focusApp();
  const styles=['heavyweights','rivalry','talisman','flashpoint-player','contested-call','var-spotlight','end-to-end','team-move','keeper-show','late-drama','highlight-reel'];
  const spoiler=/3[-:–]2|比分|射门|射正|进球|获胜|扳平|逆转|xG|shots?|goals?\b|score\b|winner|equalis|comeback/i;
  for (const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const reasons=styles.map(id=>{
      const reason=views.focusReason(focusMatch(id,'2026-11-22',{
        styleIds:[id],radar:undefined,score:'3-2',shots:30,shotsOnTarget:12,xG:4.5,goals:5
      }));
      assert.equal(reason,i18n.t('focusStyleHooks')[id]);
      assertFocusReasonLength(reason,lang);
      assert.doesNotMatch(reason,spoiler,id);
      if(lang==='en') assert.doesNotMatch(reason,/[\u3400-\u9fff]/);
      return reason;
    });
    assert.equal(new Set(reasons).size,11);
    for (const ids of [['team-move','talisman'],['talisman','team-move'],['keeper-show','late-drama','talisman','team-move'],['talisman','keeper-show','team-move','late-drama']]) {
      assert.equal(views.focusReason({styleIds:ids}),i18n.t('focusCombinationHook'));
    }
    assert.notEqual(i18n.t('focusCombinationHook'),views.focusReason({styleIds:['talisman']}));
    assert.equal(views.focusReason({styleIds:['team-move','keeper-show','late-drama']}),i18n.t('focusStyleHooks')['team-move']);
    for (const first of styles) for (const second of styles) {
      assertFocusReasonLength(views.focusReason({styleIds:[first,second]}),lang);
    }
    for (let i=0;i<6;i++) {
      const radar=Array.from({length:6},(_,j)=>i===j?90:0);
      assert.equal(views.focusReason({radar}),i18n.t('focusAxisHooks')[i]);
      assertFocusReasonLength(views.focusReason({radar}),lang);
      for (const id of styles) assertFocusReasonLength(views.focusReason({styleIds:[id],radar}),lang);
    }
    const radar=views.focusReason({styleIds:['unknown'],radar:[10,90,20,30,95,40]});
    assert.equal(radar,i18n.t('focusPairHooks')['1-4']);
    for (const hook of Object.values(i18n.t('focusPairHooks'))) {
      assertFocusReasonLength(hook,lang);
      assert.doesNotMatch(hook,spoiler);
    }
    assert.doesNotMatch(radar,spoiler);
    assert.doesNotMatch(views.focusReason({radar:[NaN,null]}),/undefined|NaN/);
    assertFocusReasonLength(views.focusReason({radar:[NaN,null]}),lang);
  }
});

test('focus stage shows a six-axis poster, native score, one judgment and an expanded remaining list',async()=>{
  const {views,i18n}=await focusApp();
  const hero=focusMatch('hero','2026-11-23',{time:'03:45',league:'l1',round:11,rating:9.2,styleIds:['team-move','late-drama']});
  const short=focusMatch('short','2026-11-22',{time:'03:45',league:'sa',round:12,rating:7.5,styleIds:['keeper-show']});
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const html=views.highlightsView({catalog:{matches:[hero,...[1,2,3,4,5,6].map(n=>focusMatch('runner'+n,'2026-11-22',{rating:9-n/10})),short]},route:{league:'all',period:'auto'}});
    const heroCard=html.match(/<article class="focus-stage-card[\s\S]*?<\/article>/)[0];
    assert.doesNotMatch(html,/focus-short|focus-cross/);
    assert.match(heroCard,/viewBox="0 0 340 176"/);
    assert.match(heroCard,/<radialGradient/);
    assert.match(heroCard,/focus-radar-sheen/);
    assert.equal((heroCard.match(/class="focus-radar-halo"/g)||[]).length,2);
    assert.equal((heroCard.match(/class="crest hero /g)||[]).length,2);
    assert.equal((heroCard.match(/class="focus-reason"/g)||[]).length,1);
    assert.equal((heroCard.match(/class="focus-radar-label/g)||[]).length,6);
    assert.equal((heroCard.match(/class="focus-radar-peak"/g)||[]).length,2);
    const axes=[...heroCard.matchAll(/<text[^>]+>([^<]+)<\/text>/g)].map(m=>m[1]);
    const expectedAxes=Array.from(i18n.t('radarDims'),d=>d[1]);
    assert.deepEqual(Array.from(i18n.t('focusRadarAxes')),expectedAxes);
    assert.deepEqual(axes,expectedAxes);
    assert.match(heroCard,/score-block inferno/);
    assert.doesNotMatch(html,/focusStep/);
    assert.match(heroCard,/class="btn focus-primary" data-act="details" data-val="hero"/);
    assert.match(heroCard,/data-act="copyPick"[^>]+aria-label=/);
    assert.doesNotMatch(heroCard,/card-glow|watch-link|focus-tags|focus-eyebrow|focus-verdict/);
    assert.match(heroCard,lang==='zh'?/法甲 · 第 11 轮 · 11月23日 03:45/:/Ligue 1 · Matchday 11 · Nov 23 03:45/);
    assert.match(html,lang==='zh'?/更多推荐 · 1 场/:/More Picks · 1/);
    assert.match(html,/<details[^>]*\bopen\b/);
    assert.equal((html.match(/data-act="details" data-val="short"/g)||[]).length,1);
    if(lang==='en') assert.doesNotMatch(heroCard,/[\u3400-\u9fff]/);
  }
});

test('focus dimensions handle missing data and style hooks take priority',async()=>{
  const {views,i18n}=await focusApp();
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const m=focusMatch('lead','2026-11-22',{styleIds:['end-to-end','late-drama','keeper-show'],radar:[40,30,100,50,95,20]});
    assert.equal(views.focusReason(m),i18n.t('focusStyleHooks')['end-to-end']);
    assert.deepEqual(Array.from(views.focusDimensions(m),x=>x.i),[2,4]);
    for(const radar of [undefined,[],[NaN,1,2,3,4,5],[0,0,0,0,0,0]]) {
      const html=views.highlightsView({catalog:{matches:[{...m,radar}]},route:{league:'all'}});
      assert.doesNotMatch(html,/<meter|undefined|NaN/);
    }
    const bounded=views.focusDimensions({...m,radar:[-1,500,25,25,25,25]});
    assert.deepEqual(Array.from(bounded,x=>[x.i,x.v]),[[1,100],[2,25]]);
  }
});

test('focus keeps unique picks and localized period controls without secondary card decorations',async()=>{
  const {views,i18n}=await focusApp();
  const hero=focusMatch('lead','2026-11-22',{rating:9.5,styleIds:['team-move','talisman','heavyweights','late-drama','end-to-end']});
  const short=focusMatch('short','2026-11-22',{rating:7,styleIds:['highlight-reel']});
  const more=focusMatch('more','2026-11-22',{rating:8.5,styleIds:['keeper-show']});
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const html=views.highlightsView({catalog:{matches:[hero,short,more]},route:{league:'all',period:'auto'}});
    assert.doesNotMatch(html,/focus-tags|focus-verdict|focus-eyebrow|focus-mobile-guide|focus-live-status|card-tags-inline/);
    for(const id of ['lead','short','more']) assert.equal((html.match(new RegExp('data-act="details" data-val="'+id+'"','g'))||[]).length,1);
    const captions=[...html.matchAll(/data-act="period"[^>]+>([^<]+)<\/button>/g)].map(m=>m[1]);
    assert.deepEqual(captions,lang==='zh'?['本轮','近7天']:['Latest','7 Days']);
    assert.match(html,lang==='zh'?/>浏览完整赛程 →<\//:/>Full Schedule →<\//);
    const league=views.highlightsView({catalog:{matches:[hero,short,more]},route:{league:'pl'}});
    assert.doesNotMatch(league,/card-tags-inline/);
    for (const part of ['focus-hero','focus-runner-card','dock-ic']) assert.ok(league.includes(part),part);
    assert.match(league,lang==='zh'?/>浏览英超完整赛程 →<\//:/>Full Premier League Schedule →<\//);
    const empty=views.highlightsView({catalog:{matches:[]},route:{league:'all'}});
    assert.match(empty,/state-card/);
    assert.doesNotMatch(empty,/focus-hero|focus-short/);
  }
});

test('default route and legacy filters preserve navigation and shared match intent',async()=>{
  const source=await readFile(new URL('../public/ui/app.js',import.meta.url),'utf8');
  const fn=source.slice(source.indexOf('  function routeFromUrl('),source.indexOf('  const state ='));
  let params=new URLSearchParams();
  const context=vm.createContext({routeParams:()=>params,leagues:{pl:{},bl:{}},isValidDate:v=>/^\d{4}-\d{2}-\d{2}$/.test(v||''),latestPlayedRound:()=>12,window:{Rate90:{upcoming:{day:()=> '2026-12-03'}}}});
  vm.runInContext(fn,context);
  const catalog={byId:new Map([['shared',{league:'pl',round:10}]]),roundsByLeague:{pl:[10,12],all:[10,12]}};
  const route=query=>{params=new URLSearchParams(query);return context.routeFromUrl(catalog);};
  for (const query of ['', 'lang=en', 'league=all', 'match=shared']) {
    const r=route(query);
    assert.equal(r.tab,'highlights');
    assert.equal(r.league,'all');
    assert.equal(r.period,'auto');
  }
  assert.equal(route('match=shared').match,'shared');
  for (const query of ['view=matches','view=date','view=future','view=top','round=10','date=2026-11-22','league=pl']) assert.equal(route(query).tab,'matches',query);
  assert.equal(route('league=pl').round,12);
  assert.equal(route('period=weekend&league=pl').tab,'highlights');
  assert.equal(route('period=7d&league=pl').tab,'highlights');
  for (const view of ['highlights','rankings','team']) assert.equal(route('view='+view+'&league=pl').tab,view);
  for (const period of ['7d','weekend']) assert.equal(route('view=highlights&period='+period).period,period);
});


test('focus fills six grid slots in rating order after the heroes, without repeating matches',async()=>{
  const {views,i18n}=await focusApp();
  const scenarios = [
    {ratings:[7.9],hero:1,runner:0,rest:0},
    {ratings:[8.9,8.6,8.2,7.8,7.5,7],hero:1,runner:5,rest:0},
    {ratings:[9.2,8.9,8.5,8.2,7.8],hero:1,runner:4,rest:0},
    {ratings:[9.2,8.9,8.5,8.2,8.1],hero:1,runner:4,rest:0},
    {ratings:[9.2,8.9,8.5,8.2,8.1,8,7.8],hero:1,runner:6,rest:0},
    {ratings:[8.6,8.4,8.4,8.2,8.2,8,7.7,7.6],hero:1,runner:6,rest:1},
    {ratings:[7.9,7.8,7.7,7.2,6.8,6.7,6.1,6,5.9],hero:1,runner:6,rest:2},
    {ratings:[9.5,9.2,8.8,8.6,8.4,8.2,8.1,8,7.8,7.2],hero:2,runner:6,rest:2},
    {ratings:[9.8,9.6,9.4,9.2,9,8.8,8.6,8.4,8.2,8,7.8,7],hero:4,runner:6,rest:2},
    {ratings:[9.8,9.2],hero:2,runner:0,rest:0},
    {ratings:[8.9,8.8,8.7,8.6,8.5,8.4,8.3,8.2],hero:1,runner:6,rest:1},
  ];
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    for(const scenario of scenarios) {
      const {ratings,hero,runner,rest}=scenario;
      const games=ratings.map((rating,i)=>focusMatch('pick'+i,'2026-11-22',{rating,styleIds:['end-to-end','late-drama']}));
      const picks=views.focusPicks(games);
      assert.equal(picks.heroPicks.length,hero);
      assert.equal(picks.runnerPicks.length,runner);
      assert.equal(picks.remaining.length,rest);
      assert.deepEqual(Array.from(picks.heroPicks,m=>m.id),games.slice(0,hero).map(m=>m.id));
      assert.deepEqual(Array.from(picks.runnerPicks,m=>m.id),games.slice(hero,hero+runner).map(m=>m.id));
      const html=views.highlightsView({catalog:{matches:games.slice().reverse()},route:{league:'all'}});
      const ids=[...html.matchAll(/data-act="details" data-val="([^"]+)"/g)].map(m=>m[1]);
      assert.equal(ids.length,games.length);
      assert.equal(new Set(ids).size,games.length);
      assert.equal((html.match(/class="focus-stage-card /g)||[]).length,hero);
      assert.equal((html.match(/class="focus-runner-card /g)||[]).length,runner);
      assert.equal((html.match(/data-act="focusStep"/g)||[]).length,hero>1?2:0);
      assert.equal(html.includes('class="focus-runner-grid"'),Boolean(runner));
      assert.equal(html.includes('class="focus-short"'),false);
      assert.equal(html.includes('class="focus-more-disclosure focus-more"'),Boolean(rest));
      assert.equal(/<details[^>]*\bopen\b/.test(html),Boolean(rest));
      if(rest) assert.ok(html.includes(i18n.t('focusRemaining',{count:rest})));
      assert.deepEqual(Array.from(picks.remaining,m=>m.id),games.slice(hero+runner).map(m=>m.id));
      assert.equal((html.match(/data-act="nav" data-val="matches"/g)||[]).length,1);
    }
  }
});

test('runner reasons are short, localized and spoiler-free with radar and missing-data fallbacks',async()=>{
  const {views,i18n}=await focusApp();
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    for(const id of Object.keys(i18n.t('focusRunnerReasons'))) {
      const reason=views.runnerReason({styleIds:[id],score:'3-2',shots:31,xG:4.5});
      assert.doesNotMatch(reason,/3-2|比分|射门|射正|进球|xG|shots?|goals?|winner/i);
      if(lang==='zh') assert.ok(reason.length>=4 && reason.length<=6,reason);
      else assert.doesNotMatch(reason,/[\u3400-\u9fff]/);
    }
    assert.equal(views.runnerReason({radar:[10,90,20,30,40,50]}),i18n.t('focusRadarReasons')[1]);
    assert.equal(views.runnerReason({radar:[NaN]}),i18n.t('focusRunnerFallback'));
  }
});


test('runner reasons use unused styles then descending radar dimensions without adjacent repeats',async()=>{
  const {views,i18n,components}=await focusApp();
  for(const lang of ['zh','en']) {
    i18n.setLang(lang,{persist:false});
    const used=new Set();
    const m=focusMatch('repeated','2026-11-22',{styleIds:['end-to-end','late-drama'],radar:[20,30,40,50,100,90]});
    const reasons=Array.from({length:6},()=>views.runnerReason(m,used));
    assert.equal(reasons[0],i18n.t('focusRunnerReasons')['end-to-end']);
    assert.equal(reasons[1],i18n.t('focusRunnerReasons')['late-drama']);
    assert.equal(reasons[2],i18n.t('focusRadarReasons')[4]);
    assert.equal(new Set(reasons).size,6);
    for(let i=1;i<reasons.length;i++) assert.notEqual(reasons[i],reasons[i-1]);
    for(const radar of [undefined,[],[NaN,1,2,3,4,5]]) {
      const svg=components.focusRadarSvg({...m,radar});
      assert.doesNotMatch(svg,/NaN|undefined|class="focus-radar-shape"/);
    }
    const mini=components.focusRadarSvg(m,{mini:true});
    assert.doesNotMatch(mini,/<text|score|shots|goals|xG/i);
    assert.match(mini,/focus-radar-shape/);
  }
});
