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
const kept = sql.prepare('SELECT market,day,fetched,payload FROM snapshots WHERE day >= date(\'now\',\'-30 days\') ORDER BY market,day').all();
await writeFile(history,JSON.stringify(kept)+'\n');
await mkdir('public/charts',{recursive:true});
for(const market of markets){
  const response = await worker.fetch(new Request(origin+'/api/chart?market='+market),{DB});
  if(!response.ok)throw Error('Unable to build '+market);
  await writeFile('public/charts/'+market+'.json',await response.text());
}
await writeFile('public/index.html',await readFile('index.html','utf8'));
