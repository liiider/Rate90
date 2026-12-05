import {pressureProfile, shotProfile, validScore} from './shot-profile.mjs';
import {projectMatchDetail} from './match-detail.mjs';
import {hasExtraTime, regulationStats} from './style-stats.mjs';

import {incidentReasons} from './style-tags.mjs';

const HOST = 'https://sports.bzzoiro.com';
const EVENTS = '/api/v2/events/';
const beforeKickoff = new Set(['upcoming','notstarted','not_started','scheduled','postponed','cancelled','canceled','unresolved']);
export const fullEventSource = 'BSD v2 event, stats, incidents and lineups';
export const archivedEventPath = id => 'rate90/bsd-v2/events/'+id;
export const LEAGUES = new Map([[1,'英超'],[3,'西甲'],[4,'意甲'],[5,'德甲'],[6,'法甲'],[7,'欧冠']]);
const hasNumber = Number.isFinite;

export function beijingDate(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function dayBounds(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError('日期无效');
  const end = new Date(day + 'T04:00:00Z');
  if (!hasNumber(end.getTime()) || end.toISOString().slice(0,10) !== day) throw new RangeError('日期无效');
  return [new Date(end.getTime() - 86400000), end];
}

export function summarize(match) {
  const pressure = pressureProfile(match.momentum);
  const extraTime = hasExtraTime(match);
  const styleStats = regulationStats(match,extraTime);
  const scores = [match.home_score, match.away_score];
  const score90 = !extraTime && validScore(scores) ? scores : null;
  return {
    id:String(match.id), stage:LEAGUES.get(match.league?.id) || match.league?.name,
    kickoff:match.event_date, home:match.home_team, away:match.away_team,
    score90, incidentReasons:incidentReasons(match,extraTime), pressureMinutes:pressure?.values ?? null, styleStats,
    matchDetail:projectMatchDetail(match,styleStats,pressure?.values,extraTime), ...shotProfile(match,score90,pressure,extraTime)
  };
}

// Translate BSD's flat foreign keys at the boundary. The same projection then
// serves current responses and archived matches collected under v1.
function fixture(raw) {
  const event = {...raw};
  if (raw.league_id != null) event.league = {id:raw.league_id, name:raw.league_name};
  if (raw.season_id != null) event.season = {id:raw.season_id};
  for (const side of ['home','away']) {
    const key = side+'_team';
    if (raw[key+'_id'] != null) event[key+'_obj'] = {id:raw[key+'_id'],name:raw[key]};
  }
  return event;
}

function statsWithExpectedGoals(stats) {
  if (!stats) return null;
  const result = {...stats};
  for (const side of ['home','away']) {
    const values = stats[side];
    if (values?.xg?.actual != null) result[side] = {...values,expected_goals:values.xg.actual};
  }
  return result;
}

export function createBsdClient(token, fetchImpl = fetch) {
  if (!token) throw new Error('未配置 BSD_API_TOKEN');
  async function get(path, params) {
    const url = new URL(path, HOST);
    url.search = new URLSearchParams(params).toString();
    const response = await fetchImpl(url, {headers:{Authorization:'Token '+token,Accept:'application/json'},
      redirect:'error', signal:AbortSignal.timeout(8000)}).catch(error => {
      throw new Error('BSD 网络请求失败 (' + (error.cause?.code || error.name) + ')',{cause:error});
    });
    if (!response.ok) {
      const error = Object.assign(new Error('BSD HTTP '+response.status+' '+url.pathname), {status:response.status});
      if (response.status === 429) {
        const value = response.headers?.get('retry-after')?.trim();
        const delay = /^\d+$/.test(value) ? Number(value)*1000 : Date.parse(value)-Date.now();
        if (Number.isSafeInteger(delay) && delay >= 0) error.retryAfterMs = delay;
      }
      throw error;
    }
    return response.json();
  }
  async function list(league, start, end, status) {
    const params = {league_id:league, date_from:start.toISOString().slice(0,10),
      date_to:new Date(+end - 1).toISOString().slice(0,10)};
    if (status) params.status = status;
    return (await fixtures(params,50)).filter(event=>{
      const at = Date.parse(event.event_date);
      return event.league?.id === league && Number.isSafeInteger(event.id) && at >= +start && at < +end &&
        (!status || event.status === status);
    });
  }
  async function event(id, full = false) {
    const base = EVENTS+id+'/';
    const result = fixture(await get(base, {}));
    if (result.id !== id) throw new Error('BSD 场次不一致');
    if (!full) return result;
    async function resource(name) {
      const data = await get(base+name+'/', {}).catch(error => { error.resource = name; throw error; });
      if (data?.event_id != null && data.event_id !== id) throw new Error('BSD 场次不一致 '+name);
      return data;
    }
    const sheet = await resource('lineups');
    if (!Object.hasOwn(sheet,'lineups')) throw new Error('BSD 阵容格式异常');
    result.unavailable_players = sheet.unavailable_players;
    result.lineups = sheet.lineups && {...sheet.lineups,confirmed:sheet.lineup_status==='confirmed'};
    if (beforeKickoff.has(result.status)) return result;
    const stats = await resource('stats');
    const timeline = await resource('incidents');
    const incidents = Array.isArray(timeline) ? timeline : timeline.incidents;
    if (!Object.hasOwn(stats,'stats') || incidents === undefined ||
        (incidents !== null && !Array.isArray(incidents))) throw new Error('BSD 比赛统计或事件格式异常');
    result.live_stats = statsWithExpectedGoals(stats.stats);
    for (const half of ['first_half','second_half']) {
      if (stats.stats?.[half]) result.live_stats[half] = statsWithExpectedGoals(stats.stats[half]);
    }
    // v2 identifies the shooter on an own goal. The scoring engine records the beneficiary.
    result.shotmap = stats.shotmap?.map(s => s?.type==='goal' && s.sit==='own-goal'
      ? {...s,gtype:'own',home:typeof s.home==='boolean' ? !s.home : s.home} : s) ?? null;
    result.incidents = incidents?.filter(e => !(e?.type==='card' && e.rescinded===true)) ?? null;
    result.momentum = stats.momentum;
    result.average_positions = stats.average_positions;
    result.xg_per_minute = stats.xg_per_minute;
    return result;
  }
  async function fixtures(params,maxPages=100) {
    const matches = [];
    let offset = 0, limit = 200;
    for (let page = 1; page <= maxPages; page++) {
      const answer = await get(EVENTS, {...params,limit,offset});
      if (!Array.isArray(answer.results)) throw new Error('BSD 赛程格式异常');
      matches.push(...answer.results.map(fixture));
      if (!answer.next) return matches;
      if (!answer.results.length) throw new Error('BSD 赛程未读取完整');
      const query = new URL(answer.next,HOST+EVENTS).searchParams;
      const next = Number(query.get('offset'));
      if (!Number.isSafeInteger(next) || next<=offset) throw new Error('BSD 赛程分页游标无效');
      offset = next;
      const nextLimit = Number(query.get('limit'));
      if (Number.isInteger(nextLimit) && nextLimit>0 && nextLimit<=200) limit = nextLimit;
    }
    throw new Error('BSD 赛程分页超过 '+maxPages+' 页');
  }
  async function season(league) {
    const payload = await get('/api/v2/leagues/'+league+'/season/',{});
    const current = payload && Object.hasOwn(payload,'season') ? payload.season : payload;
    if (!Number.isSafeInteger(current?.id) || current.id <= 0) throw new Error('BSD 赛季 ID 无效 '+league);
    return current;
  }
  return {list, event, season,
    seasonFixtures: (league,season) => fixtures({league_id:league,season_id:season}),
    standings: (league,season) => get('/api/v2/leagues/'+league+'/standings/',{season_id:season}),
    teamFixtures: (team,from,to) => fixtures({team_id:team,date_from:from,date_to:to}),
    legInfo: id => event(id)
  };
}

export async function loadDay(day, token, fetchImpl = fetch) {
  const [start,end] = dayBounds(day);
  const client = createBsdClient(token, fetchImpl);
  const groups = await Promise.all([...LEAGUES.keys()].map(league => client.list(league, start, end, 'finished')));
  const fixtures=[...new Map(groups.flat().map(m=>[m.id,m])).values()];
  const matches=[];
  let failed=0;
  for(let i=0;i<fixtures.length;i+=4) {
    const batch=await Promise.all(fixtures.slice(i,i+4).map(async fixture=>{
      try {
        const detail=await client.event(fixture.id, true);
        return summarize(detail);
      } catch {
        failed++;
        return summarize({...fixture,shotmap:null});
      }
    }));
    matches.push(...batch);
  }
  if (failed>0 && failed===fixtures.length) throw new Error('未取得比赛详情');
  return {day,source:'BSD',updatedAt:new Date().toISOString(),partial:failed>0,matches};
}
