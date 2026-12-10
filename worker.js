const markets = ['us','jp','kr','gb'];
const day = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short'}).format(new Date());
const json = (value,status=200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const source = market => 'https://itunes.apple.com/'+market+'/rss/topfreeapplications/limit=100/genre=6014/json';
const storageKey = market => 'games-free:' + market;

async function collect(db,market) {
  const date = day();
  let response;
  try {
    response = await fetch(source(market),{signal:AbortSignal.timeout(18000)});
  } catch(error) {
    throw Error(error.name === 'TimeoutError' ? '���� Apple ��Ϸ��ʱ�����Ժ����ԡ�' : '�޷����� Apple ��Ϸ�����������ܷ���� itunes.apple.com��');
  }
  if (!response.ok) throw Error('Apple ��Ϸ�񷵻� HTTP '+response.status+'�����Ժ����ԡ�');
  const entries = (await response.json()).feed?.entry;
  if (!Array.isArray(entries) || !entries.length) throw Error('Apple ��Ϸ��δ������Ч���ݡ�');
  const games = entries.flatMap((item,index) => {
    const id = item.id?.attributes?.['im:id'];
    const name = item['im:name']?.label;
    if (!/^\d+$/.test(id) || !name) return [];
    return [{
      id, name, studio:item['im:artist']?.label,
      released:item['im:releaseDate']?.label?.slice(0,10),
      icon:item['im:image']?.at(-1)?.label,
      url:'https://apps.apple.com/'+market+'/app/id'+id,
      rank:index+1
    }];
  });
  if (!games.length) throw Error('Apple ��Ϸ���ʽ�����仯���޷���ȡ��λ��');
  const fetched = new Date().toISOString();
  await db.prepare('INSERT INTO snapshots VALUES (?, ?, ?, ?) ON CONFLICT(market,day) DO UPDATE SET fetched=excluded.fetched,payload=excluded.payload WHERE excluded.fetched >= snapshots.fetched').bind(storageKey(market),date,fetched,JSON.stringify(games)).run();
  return {market,day:date,count:games.length};
}

async function load(db,market) {
  const {results} = await db.prepare('SELECT day,fetched,payload FROM snapshots WHERE market=? ORDER BY day DESC LIMIT 30').bind(storageKey(market)).all();
  if (!results.length) return {market,day:null,games:[]};
  const [latest,previous] = results;
  const oldRanks = new Map((previous ? JSON.parse(previous.payload) : []).map(row=>[row.id,row.rank]));
  const trend = results.slice(0,8).reverse().map(row=>({day:row.day,ranks:new Map(JSON.parse(row.payload).map(game=>[game.id,game.rank]))}));
  return {market,day:latest.day,previous:previous?.day,fetched:latest.fetched,games:JSON.parse(latest.payload).map(game=>({...game,change:oldRanks.has(game.id)?oldRanks.get(game.id)-game.rank:null,history:trend.map(row=>({day:row.day,rank:row.ranks.get(game.id)??null}))}))};
}

async function refresh(db,selected) {
  return Promise.all(selected.map(async market=>{
    try {return await collect(db,market);}
    catch(error) {return {market,error:error.message};}
  }));
}

const tool = {name:'refresh_game_charts',description:'Fetch Apple free game charts for US, Japan, South Korea and UK, then store and verify daily snapshots.',inputSchema:{type:'object',properties:{}}};
async function mcp(request,db) {
  const {id,method,params} = await request.json();
  let result;
  if (method==='server/discover') result={supportedVersions:['2026-07-28'],capabilities:{tools:{}}};
  else if(method==='tools/list') result={tools:[tool]};
  else if(method==='tools/call' && params?.name===tool.name) {
    const updates = await refresh(db,markets);
    const check = await Promise.all(markets.map(async market=>{
      const data = await load(db,market);
      return {market,day:data.day,count:data.games.length};
    }));
    result={content:[{type:'text',text:JSON.stringify({updates,check})}],isError:updates.some(item=>item.error)};
  }
  return json(result ? {jsonrpc:'2.0',id,result} : {jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}});
}

export default {async fetch(request,env) {
  const url = new URL(request.url);
  if (url.pathname==='/') return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8'}});
  try {
    if (url.pathname==='/mcp' && request.method==='POST') return await mcp(request,env.DB);
    const market = url.searchParams.get('market') || 'us';
    if (!markets.includes(market)) return json({error:'δ֪�г�'},400);
    if (url.pathname==='/api/chart' && request.method==='GET') return json(await load(env.DB,market));
    if (url.pathname==='/api/refresh' && request.method==='POST') {
      if(request.headers.get('origin')!==url.origin) return json({error:'������Դ��Ч'},403);
      const [update] = await refresh(env.DB,[market]);
      return update.error ? json(update,502) : json(await load(env.DB,market));
    }
    return json({error:'ҳ�治����'},404);
  } catch(error) {
    console.error(error.message);
    return json({error:'�����ݲ����ã����Ժ����ԡ�'},503);
  }
}};
