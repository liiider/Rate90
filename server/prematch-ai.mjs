import {request as httpsRequest} from 'node:https';

const system = `你是写给中立球迷的足球编辑。比较 games 中的候选，按从开球看整场的观看优先级选 0–2 场。第二场也要有独立的推荐理由。
先找本场独有的较量：一队反复创造的机会会遇上怎样的防守？首回合、人员或赛程的变化让哪一方要做选择？用双方同赛事逐场记录检验，也看反例。去掉末段描述后仍应有从开球看整场的理由。只靠名气、排名或单场异常表现就跳过。
用 teams 的“赛事代码/英文队名”找双方。recent 由近到远，venue 是该队当场的主客场，for/against 分别是本队创造/让给对手的数据。npxg 是该队在该场的非点球预期进球总量，chances 是六个十五分钟段的威胁机会数。null 表示缺资料。引用同主客场趋势时，games.home 取其 recent 中 venue=home 的场次，games.away 取 venue=away。先认清本场谁主谁客，再逐场核对有效样本和反例。“每场”逐场成立，“场均”才用平均值。
pattern 的分母是 samples 场有效比赛。twoSided 指同一场双方都出过机会，bothHalves 指一场的两个半场各有任一方出过机会。lateThreatFor/Against 指本队在第76分钟起创造/让出机会的场数。统计反映机会的数量和时段；写压迫、反击或个人对位须有对应证据。确认缺阵和预计复出分开写。
reason 用给定的中文队名，以第三人称写一两句可刊登的赛前短评，用一组最能说明这场交锋的事实把双方联系起来。数字带上赛事、样本和主客场范围。对比本身能说明悬念就收笔。省掉通用的“能否延续”、观赛口号、比分预测和评分规则。reasonEn 用原英文名翻译同一理由，数字、范围和语气一致。
只返回 JSON 对象 {"picks":[{"id":"候选的原ID","reason":"中文短评","reasonEn":"English translation"}]}。无推荐返回 {"picks":[]}。`;
export const promptVersion='watch-editor-6';
export const previousPromptVersion='watch-editor-5';
export function englishText(value,max=1000) {
  return typeof value==='string' && value.trim().length>0 && value.length<=max &&
    /\p{Script=Latin}/u.test(value) && !/\p{Script=Han}/u.test(value);
}
export function aiSettings(env=process.env) {
  const model='gpt-6-luna';
  const key=env.RATE90_AI_KEY || env.OPENAI_API_KEY;
  if (!key) return null;
  const url=new URL((env.RATE90_AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/,'')+'/responses');
  if (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) throw new Error('AI 地址须使用 HTTPS 或本机服务');
  return {model,key,url,socket:env.RATE90_OPENAI_SOCKET || null};
}

// The optional Unix socket forwards encrypted TCP. Node still verifies api.openai.com's certificate.
export function openaiRequest(url, options, socket) {
  if (!socket) return fetch(url, options);
  const target = new URL(url);
  if (target.origin !== 'https://api.openai.com' || target.username || target.password) {
    throw Error('OpenAI 专用网络仅允许官方 HTTPS 地址');
  }
  return new Promise((resolve,reject)=>{
    const req = httpsRequest(target, {method:options.method, headers:options.headers, signal:options.signal,
      socketPath:socket, servername:target.hostname, rejectUnauthorized:true, agent:false}, async res=>{
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size>2*1024*1024) throw Error('OpenAI 响应超过大小限制');
          chunks.push(chunk);
        }
        const body = [204,205,304].includes(res.statusCode) ? null : Buffer.concat(chunks);
        resolve(new Response(body,{status:res.statusCode,headers:res.headers}));
      } catch (error) { reject(error); }
    });
    req.on('error',reject);
    req.end(options.body);
  });
}
export function jsonInput(context) {
  return [{role:'user',content:[
    {type:'input_text',text:'请按要求返回一个 JSON 对象。以下是比赛资料。'},
    {type:'input_text',text:JSON.stringify(context)}
  ]}];
}
export async function selectGames(settings,context,fetchImpl=(url,opts)=>openaiRequest(url,opts,settings.socket)) {
  const response=await fetchImpl(settings.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),
    headers:{'Content-Type':'application/json',...(settings.key ? {Authorization:'Bearer '+settings.key} : {})},
    body:JSON.stringify({model:settings.model,store:false,instructions:system,input:jsonInput(context),
      text:{format:{type:'json_object'}}})});
  if (!response.ok) throw new Error('AI HTTP '+response.status);
  const answer=await response.json();
  const content=answer.output?.flatMap(item=>item.content??[]).filter(c=>c.type==='output_text').map(c=>c.text).join('');
  const picks=JSON.parse(String(content).trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi,'')).picks;
  const ids=new Set(context.games.map(g=>g.id));
  if (!Array.isArray(picks) || picks.length>Math.min(2,ids.size)) throw new Error('AI 推荐数量异常');
  return picks.map(p=>{
    if (!ids.delete(p?.id) || typeof p.reason!=='string' || !p.reason.trim() || p.reason.length>320 ||
        !englishText(p.reasonEn,850)) throw new Error('AI 双语推荐内容无效');
    return {id:p.id,reason:p.reason.trim(),reasonEn:p.reasonEn.trim()};
  });
}
