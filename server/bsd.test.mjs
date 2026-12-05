import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {archivedEventPath,createBsdClient,summarize} from './bsd.mjs';
import {importArchivedEvents,openQueue} from './collector.mjs';
import {scheduleGame} from './prematch.mjs';
import {buildTacticalContext} from './tactical-review.mjs';

const match = {id:42,league_id:1,season_id:1058,home_team_id:18,away_team_id:9,
  home_team:'Home',away_team:'Away',home_coach:{name:'Coach'},event_date:'2026-12-04T19:30:00Z',
  stage:'regular-season',round_number:12,status:'finished',home_score:1,away_score:0};
const route = '/api/v2/events/42/';
const stats = {event_id:42,stats:{home:{total_shots:2,xg:{actual:0.3}},away:{total_shots:0,xg:{actual:0}},
  first_half:{home:{xg:{actual:0.1}}},second_half:{home:{xg:{actual:0.2}}}},
  shotmap:[{type:'miss',home:true,min:12,xg:0.1,player_id:81},{type:'save',home:true,min:60,xg:0.2},
    {type:'goal',home:false,min:70,sit:'own-goal',xg:null}],momentum:[{m:1,v:12}],
  average_positions:{home:[{player_id:81,x:43,y:62}]}};
const sheet = {event_id:42,lineup_status:'confirmed',lineups:{home:{formation:'4-3-3',
  players:[{id:81,name:'Forward',position:'F'}]},away:{}},unavailable_players:{home:[],away:[]}};
const timeline = {event_id:42,incidents:[{type:'card',card_type:'red',is_home:true,player:'Forward',
  minute:61,rescinded:true},{type:'substitution',is_home:false,player_in:'In',player_out:'Out',minute:73}]};

function vendor(overrides={}, calls=[]) {
  const routes = {[route]:match,[route+'stats/']:stats,[route+'lineups/']:sheet,[route+'incidents/']:timeline,...overrides};
  return createBsdClient('test',async url=>{
    calls.push(url.pathname);
    assert.ok(Object.hasOwn(routes,url.pathname),url.pathname);
    const value=routes[url.pathname];
    return value instanceof Response ? value : Response.json(value);
  });
}

test('v2 resources feed the same fixture, shot, lineup and tactical projections',async()=>{
  const event=await vendor().event(42,true);
  const game=scheduleGame(event,1);
  assert.deepEqual([game.homeId,game.awayId,game.season,game.round],[18,9,1058,12]);
  const summary=summarize(event);
  assert.deepEqual(summary.styleStats.xg,[0.3,0]);
  assert.equal(summary.shotsByWindow.reduce((a,b)=>a+b,0),2);
  assert.equal(summary.shotEvidence.timeline.source,'shotmap');
  assert.equal(event.shotmap[2].home,true);
  assert.equal(summary.matchDetail.lineups.home.coach,'Coach');
  assert.deepEqual(summary.matchDetail.events.map(e=>e.type),['substitution']);
  const ctx=buildTacticalContext({home:'Home',away:'Away'},event,'home');
  assert.equal(ctx.evidence.find(e=>e.type==='shot').player,'Forward');
  assert.equal(ctx.evidence.find(e=>e.id==='HT').stats.home.expected_goals,0.1);
  assert.equal(ctx.fullTime.averagePositions.home[0].player,'Forward');
});

test('v2 prematch fetches only the sheet and keeps predicted players out of confirmed lineups',async()=>{
  const calls=[];
  const client=vendor({[route]:{...match,status:'notstarted'},[route+'lineups/']:{...sheet,lineup_status:'predicted'}},calls);
  const event=await client.event(42,true);
  assert.deepEqual(calls,[route,route+'lineups/']);
  assert.deepEqual(event.unavailable_players,sheet.unavailable_players);
  assert.equal(summarize(event).matchDetail.lineups,null);
});

test('v2 rejects wrong-match resources and retains retry information on a partial fetch',async()=>{
  await assert.rejects(vendor({[route+'stats/']:{...stats,event_id:43}}).event(42,true),/场次不一致/);
  const limit=new Response(null,{status:429,headers:{'retry-after':'600'}});
  await assert.rejects(vendor({[route+'incidents/']:limit}).event(42,true),
    {status:429,retryAfterMs:600000,resource:'incidents'});
});

test('team history retains the v2 team and date filters across pages',async()=>{
  const offsets=[];
  const client=createBsdClient('test',async url=>{
    assert.equal(url.pathname,'/api/v2/events/');
    assert.equal(url.searchParams.get('team_id'),'18');
    assert.equal(url.searchParams.get('date_from'),'2026-12-01');
    assert.equal(url.searchParams.get('date_to'),'2026-12-05');
    const offset=Number(url.searchParams.get('offset'));
    offsets.push(offset);
    return Response.json({results:[{...match,id:42+offset}],next:offset ? null : '?limit=1&offset=1'});
  });
  const games=await client.teamFixtures(18,'2026-12-01','2026-12-05');
  assert.deepEqual(offsets,[0,1]);
  assert.deepEqual(games.map(e=>[e.id,e.league.id]),[[42,1],[43,1]]);
});

test('archive replay selects the newest complete observation per match across versions',async t=>{
  const archive=new DatabaseSync(':memory:'), db=openQueue(':memory:');
  t.after(()=>{archive.close();db.close();});
  archive.exec('CREATE TABLE bodies(hash TEXT PRIMARY KEY,json TEXT); CREATE TABLE captures(path TEXT,observed_at INTEGER,hash TEXT)');
  const event=await vendor().event(42,true), at=Date.parse(event.event_date)+3*86400000;
  const capture=(path,stamp,body)=>{
    const hash=path+'-'+stamp;
    archive.prepare('INSERT INTO bodies VALUES (?,?)').run(hash,JSON.stringify(body));
    archive.prepare('INSERT INTO captures VALUES (?,?,?)').run(path,stamp,hash);
  };
  capture('/api/events/42/?full=true',at,{...event,status:'notstarted'});
  capture(archivedEventPath(42),at+1,event);
  capture(route+'stats/',at+2,stats);
  capture('/api/events/43/?full=true',at,{...event,id:43});
  const report=importArchivedEvents(db,archive);
  assert.deepEqual(report,{finished:2,imported:2,retained:0,through:at+1});
  assert.equal(JSON.parse(db.prepare('SELECT facts FROM games WHERE id=42').get().facts).shotmap.length,3);
  assert.equal(importArchivedEvents(db,archive,report.through).imported,0);
});
