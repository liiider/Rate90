import {aiSettings, englishText, jsonInput, openaiRequest} from './prematch-ai.mjs';
import {editLaunchReview} from './collected-feed.mjs';

const sides = ['home','away'];
// Season 2026/27, rounds in scope when tactical coverage opened on 24 November.
const openingRounds = new Map([[1,11],[3,13],[4,12],[5,10],[6,11],[7,5]]);
export function tacticalFixture(f) {
  if (!openingRounds.has(f.league) || f.replacedBy || f.status !== 'finished' ||
      !Number.isFinite(f.kickoff) || f.kickoff < Date.parse('2026-07-01T00:00:00+08:00')) return false;
  if (f.kickoff >= Date.parse('2027-07-01T00:00:00+08:00')) return true;
  if (Number.isInteger(f.round)) return f.round >= openingRounds.get(f.league);
  return f.league === 7 && /knockout|play.?off|round of|final/i.test(f.round || '') &&
    f.kickoff >= Date.parse('2026-11-24T00:00:00+08:00');
}

export const tacticalPromptVersion = 'coach-review-4';
export const tacticalInstructions = `你为中立球迷写赛后一队一篇的教练席复盘，只评价 targetSide 的主帅。找出这场最值得讨论的一次取舍，按时间带读者看懂开场方案、暴露的问题、主帅的决定和后续效果。
每个节点的 analysis 写一两条场上事实。comment 给一个不同的判断：以当时的局面，这一手保住了什么，又要付出什么代价？只评教练能影响的选择。只报换人名单的节点略过。
赛前只用双方已知阵型及人选，讲一种可能的对位和取舍。场上事件到发生的节点才写。换人先写当时的选择，评价效果时找替补后来实际参与的回合，比较换人前是否已有同类机会。一次参与只能说明那一次。进球助攻以 assist 为准，moves 说明参与了哪一步。比分按[主,客]读，写清谁领先或落后。终场如从3比1变为3比2，就写“两球优势缩为一球”。只有此前未失球才可能谈零封。
把射门地点写成起脚位置；压迫、跑位和阵型变化各自需要直接证据。换人没有明示伤病就直接写谁换下谁。有几分依据就写到哪一步，删掉“不能证明”“没有记录”等编辑说明。中间节点只读 teams 和截至该节点的 evidence；统计只能引用已经出现的 HT。fullTime（含整个下半场的统计）专属 FT，即使写到第88分钟也先不用。终场写决定走势的变化，用一项值得肯定的选择和仍待解决的问题解释 score（0–10）。
按此 JSON 骨架填，每个中间节点都复制中间一行。填入的证据 id 来自 evidence 对应的 time；id 中的数字不是分钟。若只讲一次换人或射门，两个 id 都抄该事件；讲一段变化才分别取首末事件。按实际时间排序，区间不重叠。
{"side":"填写 targetSide","nodes":[
{"from":"XI","to":"XI","analysis":"开场人选提供的选择","comment":"这套首发的取舍","analysisEn":"…","commentEn":"…"},
{"from":"实际事件id","to":"实际事件id","analysis":"截至这个时刻发生的事","comment":"对此时主帅选择的判断","analysisEn":"…","commentEn":"…"},
{"from":"FT","to":"FT","analysis":"终场回看比赛","comment":"解释给主帅的评分","analysisEn":"…","commentEn":"…"}
],"score":0}
用实际评分替换示例数字。XI、FT 各占独立一行。用球迷熟悉的中文名，两个英文字段分别翻译本节点对应的中文段落，保留事实、时间、比分和判断力度。只返回 JSON。`;

const list = v => Array.isArray(v) ? v : [];
const sideOf = home => home === true ? 'home' : home === false ? 'away' : undefined;
const clockRank = (minute, added = 0) => minute * 1000 + added;
function position(value) {
  return Number.isFinite(value?.x) && Number.isFinite(value?.y) ? [value.x,value.y] : undefined;
}
function clock(minute, added) {
  if (!Number.isInteger(minute) || minute < 0 || minute > 120) return null;
  const extra = Number.isInteger(added) && added > 0 && added < 100 ? added : 0;
  return {time:minute + (extra ? '+' + extra : '') + '′',rank:clockRank(minute,extra)};
}

function phaseStats(period) {
  if (!period) return null;
  const keys=['ball_possession','final_third_entries','shots_inside_box','big_chances','expected_goals',
    'total_shots','long_balls','through_balls','crosses','clearances'];
  const result={};
  for (const side of sides) {
    const stats=Object.fromEntries(keys.filter(k=>period[side]?.[k]!=null).map(k=>[k,period[side][k]]));
    if (Object.keys(stats).length) result[side]=stats;
  }
  return Object.keys(result).length ? result : null;
}

export function buildTacticalContext(f, raw, targetSide, names = new Map()) {
  const namesById = new Map();
  const teams = {};
  for (const side of sides) {
    const team = raw.lineups?.confirmed === true ? raw.lineups[side] : null;
    const players = rows => list(rows).filter(p => p?.name).map(p => {
      const id = p.player_id ?? p.id;
      if (id != null) namesById.set(id,p.name);
      return {name:p.name,role:p.specific_position ?? p.position};
    });
    teams[side] = {name:names.get(f[side]) || f[side],nameEn:f[side],coach:raw[side+'_coach']?.name,
      formation:team?.formation,starters:players(team?.players),bench:players(team?.substitutes)};
  }
  const evidence = [];
  for (const e of list(raw.incidents)) {
    if (!e || !['substitution','card','goal','penalty_missed','formation_change','position_change','tactical_change'].includes(e.type)) continue;
    const at = clock(e.minute,e.added_time);
    if (!at || !sideOf(e.is_home)) continue;
    const entry = {id:'E'+evidence.length,...at,side:sideOf(e.is_home),type:e.type,player:e.player,
      playerIn:e.player_in,playerOut:e.player_out,card:e.card_type,goalType:e.goal_type,assist:e.type==='goal' ? e.assist : undefined,
      score:e.type==='goal' ? [e.home_score,e.away_score] : undefined,
      formation:e.formation,position:e.new_position,description:e.description};
    if (e.type==='goal') entry.moves = list(e.sequence).map(p => ({action:p.event,player:p.player,position:position(p.pos),end:position(p.end)}));
    evidence.push(entry);
  }
  for (const s of list(raw.shotmap)) {
    if (!s || !sideOf(s.home) || /shoot.?out/i.test(s.sit || '') || s.period===5) continue;
    const at=clock(s.min,s.added);
    if (at) evidence.push({id:'S'+evidence.length,...at,side:sideOf(s.home),type:'shot',player:namesById.get(s.player_id),
      situation:s.sit,result:s.type,xg:Number.isFinite(s.xg)?Number(s.xg.toFixed(2)):undefined,
      position:position(s.pos)});
  }
  const half=phaseStats(raw.live_stats?.first_half);
  if (half) evidence.push({id:'HT',time:'中场',rank:clockRank(45,999),type:'first_half_stats',stats:half});
  evidence.sort((a,b)=>a.rank-b.rank);
  const averagePositions=Object.fromEntries(sides.map(side=>[side,list(raw.average_positions?.[side]).map(p=>({
    player:namesById.get(p.player_id) || p.name,position:position(p)}))]));
  return {targetSide,teams,evidence,fullTime:{averagePositions,secondHalf:phaseStats(raw.live_stats?.second_half),score:[raw.home_score,raw.away_score],extraTime:raw.extra_time_score,
    shootout:raw.penalty_shootout}};
}

// Keep checks about the available evidence out of published prose. Match
// editorial language specifically so a real weakness such as 无法推进 survives.
const editorialAside = /(?:不足以|不能|无法|难以|无从)(?:据此|就此|单独|直接|仅凭[^，。；]{1,10})?(?:证明|确认|断定|判定|推断|断言|认定)|(?:资料|数据|名单|记录|证据)(?:本身)?(?:还)?不足以|(?:资料|数据|名单|记录)(?:并未|未|没有)(?:交代|说明原因|提供站位)|(?:没有|缺少|缺乏)(?:足够|直接|明确|分段站位|连续回合)?证据/u;
function reviewParagraph(text) {
  // A semicolon can separate an observation from an unrelated editorial aside.
  const kept = (text.match(/[^。！？；]+[。！？；]?/gu) || []).filter(sentence => !editorialAside.test(sentence));
  return kept.join('').trim().replace(/；$/u,'。');
}

const editorialAsideEn = /\b(?:cannot|can't|could not|couldn't|unable to)\s+(?:(?:reliably|conclusively|definitively)\s+)?(?:prove|confirm|infer|conclude|determine whether|establish (?:that|whether|why))\b|\b(?:data|records?|evidence|line-?ups?|statistics|reports?)\b[^.!?;]{0,60}\b(?:do not|does not|did not|don't|doesn't|didn't|cannot|can't|could not|couldn't|are insufficient to|is insufficient to)\s+(?:prove|confirm|establish|demonstrate|infer|determine|explain why)\b|\b(?:not enough|insufficient|no (?:direct|clear|conclusive|reliable|sufficient))\s+(?:evidence|data|records?)\b/i;
const englishSentences = new Intl.Segmenter('en',{granularity:'sentence'});
function reviewEnglish(text) {
  if (!englishText(text,1600)) return '';
  const normalized = text.replaceAll('’',"'");
  if (!editorialAsideEn.test(normalized)) return text.trim();
  return [...englishSentences.segment(text)].flatMap(({segment})=>segment.match(/[^;]+;?/g)??[])
    .filter(sentence=>!editorialAsideEn.test(sentence.replaceAll('’',"'")))
    .map(sentence=>sentence.trim()).filter(Boolean).join(' ').replace(/;$/u,'.');
}

export function checkedReview(answer, context) {
  if (answer?.side !== context.targetSide || !Number.isFinite(answer.score) || answer.score<0 || answer.score>10 ||
      !Array.isArray(answer.nodes) || answer.nodes.length<3 || answer.nodes.length>24) throw Error('战术复盘格式无效');
  const byId = new Map(context.evidence.map(e=>[e.id,e]));
  byId.set('XI',{time:'赛前',rank:-1});
  byId.set('FT',{time:'终场',rank:Infinity});
  let last = -Infinity;
  const nodes = answer.nodes.map((node,i) => {
    const start = byId.get(node?.from), end = byId.get(node?.to);
    const endpoint = i===0 ? 'XI' : i===answer.nodes.length-1 ? 'FT' : null;
    if (!start || !end || start.rank<last || end.rank<start.rank ||
        (endpoint ? node.from!==endpoint || node.to!==endpoint : ['XI','FT'].includes(node.from) || ['XI','FT'].includes(node.to)) ||
        ![node.analysis,node.comment].every(s=>typeof s==='string' && s.trim() && s.length<=650)) throw Error('战术时间线或点评无效');
    const analysis = reviewParagraph(node.analysis);
    const comment = reviewParagraph(node.comment);
    if (!analysis || !comment || analysis===comment) throw Error('战术节点缺少独立分析或点评');
    const analysisEn = reviewEnglish(node.analysisEn);
    const commentEn = reviewEnglish(node.commentEn);
    if (!analysisEn || !commentEn || analysisEn===commentEn) throw Error('战术节点缺少英文分析或点评');
    last=end.rank;
    return {time:start.rank===end.rank ? start.time : start.time+'–'+end.time,analysis,comment,
      analysisEn,commentEn};
  });
  return {nodes,score:answer.score};
}

async function requestReview(ai, context, instructions) {
  const response=await openaiRequest(ai.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+ai.key},
    body:JSON.stringify({model:ai.model,store:false,reasoning:{effort:'low'},max_output_tokens:10000,
      instructions,input:jsonInput(context),text:{format:{type:'json_object'}}})},ai.socket);
  if (!response.ok) throw Error('AI HTTP '+response.status);
  const data=await response.json();
  const output=data.output?.flatMap(item=>item.content ?? []).filter(c=>c.type==='output_text').map(c=>c.text).join('');
  return {answer:JSON.parse(output || 'null'),usage:data.usage};
}

const askTactics = (ai, context) => requestReview(ai,context,tacticalInstructions);
const translateTactics = (ai, context) => requestReview(ai,context,`Translate each existing Chinese tactical review paragraph into natural football English. Preserve the published text's facts, scope, judgments, names, figures and chronological order. Use the provided English names where applicable. Return only JSON {"nodes":[{"analysisEn":"…","commentEn":"…"}]}, with one entry in exactly the same order for each input node. Do not alter the rating, add analysis or introduce source-limit disclaimers.`);

export function translatedReview(review, answer) {
  if (!Array.isArray(answer?.nodes) || answer.nodes.length!==review.nodes?.length) throw Error('英文复盘节点数量异常');
  return {...review,nodes:review.nodes.map((node,i)=>{
    const analysisEn = reviewEnglish(answer.nodes[i]?.analysisEn);
    const commentEn = reviewEnglish(answer.nodes[i]?.commentEn);
    if (!analysisEn || !commentEn || analysisEn===commentEn)
      throw Error('英文复盘内容无效');
    return {...node,analysisEn,commentEn};
  })};
}

// The collector's process lock covers inference and publishing. Completed sides survive process restarts.
export async function generateTactics(db, base, {ai=aiSettings(),ask=askTactics,translate=translateTactics,now=Date.now(),limit=4,gameIds=null}={}) {
  const report={generated:0,translated:0,attempted:0,errors:[]};
  if (!ai) return {...report,ai:'unconfigured'};
  if (limit<=0) return report;
  const names=new Map(base.teams.map(t=>[t.en,t.zh]));
  const jobs=db.prepare(`SELECT g.id,g.fixture,g.phase,s.side FROM games g CROSS JOIN
      (SELECT 'home' AS side UNION ALL SELECT 'away') s
    LEFT JOIN tactical_reviews t ON t.game_id=g.id AND t.side=s.side
    WHERE g.facts IS NOT NULL AND g.phase NOT IN ('check','stopped','fetch','backfill')
      AND json_extract(g.fixture,'$.status')='finished' AND json_extract(g.fixture,'$.replacedBy') IS NULL
      AND json_extract(g.fixture,'$.kickoff')>=? AND t.result IS NULL AND COALESCE(t.retry_at,0)<=?
      ${gameIds === null ? '' : 'AND g.id IN (SELECT value FROM json_each(?))'}
    ORDER BY COALESCE(t.retry_at,0),json_extract(g.fixture,'$.kickoff'),g.id,s.side DESC`).all(
      Date.parse('2026-07-01T00:00:00+08:00'),now,...(gameIds === null ? [] : [JSON.stringify(gameIds)]));
  const facts=db.prepare('SELECT facts FROM games WHERE id=?');
  const claim=db.prepare(`INSERT INTO tactical_reviews(game_id,side,retry_at) VALUES(?,?,?)
    ON CONFLICT(game_id,side) DO UPDATE SET retry_at=excluded.retry_at WHERE result IS NULL AND retry_at<=?`);
  const finish=db.prepare(`UPDATE tactical_reviews SET result=?,model=?,prompt_version=?,usage=?,retry_at=0
    WHERE game_id=? AND side=? AND result IS NULL`);
  for (const job of jobs) {
    const f=JSON.parse(job.fixture);
    if (!tacticalFixture(f) || f.kickoff>=now) continue;
    const raw=JSON.parse(facts.get(job.id).facts);
    const context=buildTacticalContext(f,raw,job.side,names);
    if (!context.evidence.length || (!context.teams[job.side].starters.length && job.phase!=='done')) continue;
    if (!claim.run(job.id,job.side,now+15*60000,now).changes) continue;
    report.attempted++;
    try {
      const {answer,usage}=await ask(ai,context);
      const review=checkedReview(answer,context);
      finish.run(JSON.stringify(review),ai.model,tacticalPromptVersion,JSON.stringify(usage??null),job.id,job.side);
      report.generated++;
    } catch (error) {
      report.errors.push({id:job.id,side:job.side,error:error.message});
    }
    if (report.attempted>=limit) break;
  }
  // Upgrade previously published reviews in the same bounded background queue.
  // The original rating, node times and edited Chinese copy are kept verbatim.
  if (gameIds===null && report.attempted<limit) {
    const legacy=db.prepare(`SELECT t.game_id AS id,t.side,t.result,g.fixture,g.facts FROM tactical_reviews t
      JOIN games g ON g.id=t.game_id WHERE t.result IS NOT NULL AND t.retry_at<=? AND EXISTS (
        SELECT 1 FROM json_each(t.result,'$.nodes') n WHERE COALESCE(json_extract(n.value,'$.analysisEn'),'')=''
          OR COALESCE(json_extract(n.value,'$.commentEn'),'')='')
      ORDER BY t.retry_at,json_extract(g.fixture,'$.kickoff') DESC,t.game_id,t.side`).all(now);
    const claimTranslation=db.prepare(`UPDATE tactical_reviews SET retry_at=? WHERE game_id=? AND side=? AND result=? AND retry_at<=?`);
    const finishTranslation=db.prepare(`UPDATE tactical_reviews SET result=?,retry_at=0 WHERE game_id=? AND side=? AND result=?`);
    for (const job of legacy) {
      const f=JSON.parse(job.fixture);
      if (!tacticalFixture(f) || f.kickoff>=now) continue;
      if (!claimTranslation.run(now+15*60000,job.id,job.side,job.result,now).changes) continue;
      report.attempted++;
      try {
        const day=new Date(f.kickoff+20*3600000).toISOString().slice(0,10);
        const review=await editLaunchReview(JSON.parse(job.result),day);
        const {teams}=buildTacticalContext(f,JSON.parse(job.facts || '{}'),job.side,names);
        const {answer}=await translate(ai,{teams,targetSide:job.side,nodes:review.nodes.map(({time,analysis,comment})=>({time,analysis,comment}))});
        report.translated+=finishTranslation.run(JSON.stringify(translatedReview(review,answer)),job.id,job.side,job.result).changes;
      } catch (error) {
        report.errors.push({id:job.id,side:job.side,error:error.message});
      }
      if (report.attempted>=limit) break;
    }
  }
  return report;
}
