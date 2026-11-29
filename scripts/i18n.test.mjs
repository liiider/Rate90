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
  window.Rate90.catalog={
    leagues:{pl:{name:'英超',short:'英超',image:'pl.svg'},ll:{name:'西甲',short:'西甲',image:'ll.svg'},sa:{name:'意甲',short:'意甲',image:'sa.svg'},bl:{name:'德甲',short:'德甲',image:'bl.svg'},l1:{name:'法甲',short:'法甲',image:'l1.png'},cl:{name:'欧冠',short:'欧冠',image:'cl.svg'}},
    escapeHtml:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
    ratingTier:r=>r>=9?{cls:'tier-inferno'}:r>=8?{cls:'tier-great'}:r>=6.5?{cls:'tier-good'}:{cls:'tier-mid'},
    cnDate:d=>d,
    dateSpan:window.Rate90.i18n.formatSpan,
    roundName:(l,r)=>'第 '+r+' 轮',
    sortMatches:rows=>rows,
    pickHeroIds:rows=>new Set(rows.slice(0,1).map(m=>m.id)),
    latestPlayedRound:()=>11
  };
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
  assert.match(rkZh,/100%/);
  assert.match(rkZh,/crests\/18\.png/);

  const tmZh=teamView({catalog,route:{tab:'team',team:'18',league:'pl',sort:'rating'}});
  assert.match(tmZh,/返回榜单/);
  assert.match(tmZh,/阿森纳/);

  window.Rate90.i18n.setLang('en',{persist:false});
  const rkEn=rankingsView({catalog,route:{tab:'rankings',league:'pl',sort:'avg'}});
  assert.match(rkEn,/Watchability Rankings/);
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
  assert.match(enLondon,/Nov 20 20:00/);

  // Switch to US Eastern (EST = UTC-5 in November): Sun Nov 22 14:45
  i18n.setTimeZone('America/New_York');
  const enNy=window.Rate90.views.highlightsView({catalog:{matches:[sat,sunLate]},route:{league:'all',period:'weekend'}});
  assert.match(enNy,/Nov 22 14:45/);
});
