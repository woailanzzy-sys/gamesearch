import { classifyApple, googleChart, googleDetails } from './stores.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
const origin = 'https://radar.invalid';
const markets = ['us','jp','kr','gb'];
const history = 'chart-history.json';
const sql = new DatabaseSync(':memory:');
sql.exec('CREATE TABLE snapshots (market TEXT, day TEXT, fetched TEXT, payload TEXT, PRIMARY KEY (market,day))');
let entries;
try { entries = JSON.parse(await readFile(history,'utf8')); }
catch (error) { if(error.code!=='ENOENT')throw error; entries=[]; }
const insert = sql.prepare('INSERT INTO snapshots VALUES (?, ?, ?, ?)');
for(const item of entries)insert.run(item.market,item.day,item.fetched,item.payload);
const DB = {prepare(query){
  const statement = sql.prepare(query);
  return {bind(...args){return {run:()=>statement.run(...args),all:()=>({results:statement.all(...args)})};}};
}};
const refresh = await worker.fetch(new Request(origin+'/mcp',{
  method:'POST',body:JSON.stringify({id:1,method:'tools/call',params:{name:'refresh_game_charts'}})
}),{DB});
const result = (await refresh.json()).result;
if(!result)throw Error('Unable to collect game charts');
const report = JSON.parse(result.content[0].text);
console.log(JSON.stringify(report));
if(report.updates.every(update=>update.error)&&!entries.length)throw Error('No chart snapshots available');
const googleKey = market => 'google-play-free:'+market;
const latest = sql.prepare('SELECT day,fetched,payload FROM snapshots WHERE market=? ORDER BY day DESC LIMIT 8');
const save = sql.prepare('INSERT OR REPLACE INTO snapshots VALUES (?,?,?,?)');
const day = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short'}).format(new Date());
const googleCache = new Map();
for(const market of markets) {
  for(const row of latest.all(googleKey(market)).reverse()) {
    for(const game of JSON.parse(row.payload)){
      if(typeof game.ads==="boolean"&&game.categories?.length)googleCache.set(game.id,{categories:game.categories,released:game.released,ads:game.ads,iap:game.iap});
    }
  }
}
const googleBoards = await Promise.all(markets.map(async market=>{
  try { return {market,games:await googleChart(market)}; }
  catch(error) { console.warn('Google Play',market,error.message); return {market,error:true}; }
}));
const missing = new Map();
for(const board of googleBoards) {
  for(const game of board.games ?? [])if(!googleCache.has(game.id))missing.set(game.id,game);
}
const tasks = [...missing.values()].entries();
await Promise.all(Array.from({length:8},async()=>{
  for(const [,game] of tasks) {
    try { googleCache.set(game.id,await googleDetails(game)); }
    catch { /* Keep the listed game and retry its metadata next run. */ }
  }
}));
for(const board of googleBoards) {
  if(board.error)continue;
  const games = board.games.map(game=>({...game,...googleCache.get(game.id)}));
  save.run(googleKey(board.market),day,new Date().toISOString(),JSON.stringify(games));
  console.log('Google Play',board.market,games.length,'categorized',games.filter(game=>game.categories?.length).length);
}
const appleBoards = await Promise.all(markets.map(async market=>{
  const response = await worker.fetch(new Request(origin+'/api/chart?market='+market),{DB});
  if(!response.ok)throw Error('Unable to build Apple chart for '+market);
  const data = await response.json();
  if(!data.day)return data;
  const known = new Map();
  for(const row of latest.all('games-free:'+market).reverse()){
    for(const game of JSON.parse(row.payload))if(game.categories?.length)known.set(game.id,game.categories);
  }
  data.games = await classifyApple(data.games,market,known);
  const snapshot = data.games.map(({change,history,...game})=>game);
  save.run('games-free:'+market,data.day,data.fetched,JSON.stringify(snapshot));
  console.log('App Store',market,data.games.length,'categorized',data.games.filter(game=>game.categories.length).length);
  return data;
}));
function googleBoard(market) {
  const [current,prior,...older] = latest.all(googleKey(market)).map(row=>({...row,games:JSON.parse(row.payload)}));
  if(!current)return {market,day:null,games:[]};
  const ranks = new Map((prior?.games ?? []).map(game=>[game.id,game.rank]));
  const trend = [current,...(prior?[prior,...older]:[])].reverse().map(row=>({day:row.day,ranks:new Map(row.games.map(game=>[game.id,game.rank]))}));
  return {market,day:current.day,previous:prior?.day,fetched:current.fetched,games:current.games.map(game=>({
    ...game,change:ranks.has(game.id)?ranks.get(game.id)-game.rank:null,history:trend.map(row=>({day:row.day,rank:row.ranks.get(game.id)??null}))
  }))};
}
const kept = sql.prepare("SELECT market,day,fetched,payload FROM snapshots WHERE day >= date('now','-30 days') ORDER BY market,day").all();
await writeFile(history,JSON.stringify(kept)+'\n');
await mkdir('public/charts',{recursive:true});
for(const data of appleBoards)await writeFile('public/charts/'+data.market+'.json',JSON.stringify(data));
for(const market of markets)await writeFile('public/charts/play-'+market+'.json',JSON.stringify(googleBoard(market)));
await writeFile('public/index.html',await readFile('index.html','utf8'));
await writeFile('public/focus.mjs',await readFile('focus.mjs','utf8'));
