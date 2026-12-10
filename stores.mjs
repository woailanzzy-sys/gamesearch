const appleGenres = {
  7001:'动作',7002:'冒险',7003:'休闲',7004:'桌游',7005:'卡牌',7006:'博彩',7007:'骰子',7008:'教育',
  7009:'家庭',7011:'音乐',7012:'益智',7013:'竞速',7014:'角色扮演',7015:'模拟',7016:'体育',7017:'策略',7018:'问答',7019:'文字'
};
const playGenres = {
  GAME_ACTION:'动作',GAME_ADVENTURE:'冒险',GAME_ARCADE:'街机',GAME_BOARD:'桌游',GAME_CARD:'卡牌',GAME_CASINO:'博彩',
  GAME_CASUAL:'休闲',GAME_EDUCATIONAL:'教育',GAME_MUSIC:'音乐',GAME_PUZZLE:'益智',GAME_RACING:'竞速',
  GAME_ROLE_PLAYING:'角色扮演',GAME_SIMULATION:'模拟',GAME_SPORTS:'体育',GAME_STRATEGY:'策略',GAME_TRIVIA:'问答',GAME_WORD:'文字'
};
async function fetchStore(url,options) {
  const response = await fetch(url,{...options,signal:AbortSignal.timeout(18000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response;
}
export async function classifyApple(games,market,known) {
  const categories = new Map();
  const batches = [games.slice(0,50),games.slice(50)];
  await Promise.all(batches.filter(batch=>batch.length).map(async batch=>{
    const url = new URL('https://itunes.apple.com/lookup');
    url.search = new URLSearchParams({id:batch.map(game=>game.id).join(','),country:market,entity:'software'});
    try {
      const data = await (await fetchStore(url)).json();
      for(const app of data.results ?? []) {
        categories.set(String(app.trackId),(app.genreIds ?? []).map(id=>appleGenres[id]).filter(Boolean));
      }
    } catch(error) { console.warn('Apple classifications',market,error.message); }
  }));
  return games.map(game=>({...game,categories:categories.get(game.id) ?? known.get(game.id) ?? []}));
}
export async function googleChart(market) {
  const rpc = 'vyAe2';
  const fields = [64,1,195,71,8,72,9,10,11,139,12,16,145,148,150,151,152,27,30,31,96,32,34,163,100,165,104,169,108,110,113,55,56,57,122];
  const filters = [[null,[[8,[20,100]],true,null,fields],[2,'topselling_free','GAME']]];
  const request = [[[rpc,JSON.stringify(filters),null,'generic']]];
  const url = new URL('https://play.google.com/_/PlayStoreUi/data/batchexecute');
  url.search = new URLSearchParams({rpcids:rpc,hl:'en',gl:market});
  const body = new URLSearchParams({'f.req':JSON.stringify(request)});
  const raw = await (await fetchStore(url,{method:'POST',body})).text();
  const batch = JSON.parse(raw.split('\n').find(line=>line.startsWith('[[')) ?? '[]');
  const payload = batch.find(frame=>frame[0]==='wrb.fr'&&frame[1]===rpc)?.[2];
  const rows = JSON.parse(payload ?? 'null')?.[0]?.[1]?.[0]?.[28]?.[0];
  if(!Array.isArray(rows)||!rows.length)throw Error('Google Play returned an empty chart');
  const games = rows.flatMap(([app],index)=>{
    const id = app?.[0]?.[0];
    const name = app?.[3];
    if(typeof id!=='string'||!id.match(/^[\w.]+$/)||!name)return [];
    return [{id,name,studio:app[14],icon:app[1]?.[3]?.[2],url:'https://play.google.com/store/apps/details?'+new URLSearchParams({id,gl:market}),rank:index+1}];
  });
  if(!games.length)throw Error('Google Play chart format changed');
  return games;
}
export async function googleDetails(game) {
  const url = new URL(game.url);
  url.searchParams.set('hl','en');
  const html = await (await fetchStore(url)).text();
  const script = html.match(/AF_initDataCallback\(\{key: 'ds:5', hash: '[^']+', data:([\s\S]*?), sideChannel: \{\}\}\);/);
  let fields;
  if(script){
    try {fields = JSON.parse(script[1])?.[1]?.[2];} catch {}
  }
  const genre = fields?.[79]?.[0]?.[0]?.[2] ?? html.match(/"applicationCategory":"(GAME_[A-Z_]+)"/)?.[1];
  const date = Date.parse(fields?.[10]?.[0]);
  const ads = />Contains ads<|\["Contains ads"\]/.test(html);
  const iap = />In-app purchases<|\["In-app purchases"\]/.test(html);
  const rating=fields?.[51]?.[0]?.[1];
  const ratingCount=fields?.[51]?.[2]?.[1];
  const installs=fields?.[13]?.[0];
  return {ads,iap,rating,ratingCount,installs,categories:playGenres[genre]?[playGenres[genre]]:[],released:Number.isFinite(date)?new Date(date).toISOString().slice(0,10):null};
}
