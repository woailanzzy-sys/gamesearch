import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';

const platform=process.argv[2]??'douyin';
if(!['douyin','tiktok'].includes(platform))throw Error('Unknown platform');
const isTikTok=platform==='tiktok';
const source='https://rank.gravity-engine.com/'+platform+'/day/';
const boards=isTikTok?{tiktok_minigame:'TikTok 小游戏榜'}:{popularity:'热门榜',bestseller:'畅销榜',fresh_game:'新游榜',publisher_heat:'发行人热度榜'};
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date());
const historyPath=platform+'-history.json';
let history={};
try{history=JSON.parse(await readFile(historyPath,'utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const output={};
const light=/益智|解谜|解密|休闲|解压|消除|消消|三消|找茬|找物|收纳|排序|拼图|方块|螺丝|挪车|倒水|跑酷|烧脑|脑洞|羊了个羊|抓大鹅|贪吃蛇|火锅|捞火锅/;
const heavy=/塔防|搜撤|射击|狙击|三国|仙府|修仙|策略品类|策略赛道|\b(?:SLG|MMORPG|RPG)\b|棋牌|麻将|象棋|斗地主|掼蛋|卡牌养成|卡牌对战|抽卡|攻沙|传奇|放置挂机|真人赌博|红包提现|浪漫餐厅|梦幻消除战|疯狂水世界|躺平发育|肥鹅美食街|向往的生活|甄嬛传|四季合合|多人竞技/i;
function decode(value=''){
 return value.replace(/&(amp|lt|gt|quot|apos|#39);/g,(_,key)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"})[key]).trim();
}
function titleOf(row,className){
 const tag=[...row.matchAll(/<(?:div|span)\b[^>]*>/gi)].find(([tag])=>tag.match(/\bclass="([^"]*)"/)?.[1].split(/\s+/).includes(className))?.[0];
 return decode(tag?.match(/\btitle="([^"]*)"/)?.[1]);
}
function parse(html){
 const sections=html.split(/<div\b[^>]*\baria-labelledby="rank-heading-([a-z_]+)"[^>]*>/);
 const results={};
 for(let index=1;index<sections.length;index+=2){
  const key=sections[index];
  if(!Object.hasOwn(boards,key))continue;
  const rows=sections[index+1].split(/<div\b[^>]*\bclass="rank-child-item(?:\s[^"]*)?"[^>]*>/).slice(1,21);
  if(rows.length!==20)continue;
  const games=rows.map((row,index)=>{
   const name=titleOf(row,'rank-app-name'), studio=titleOf(row,'app-publisher');
   const description=titleOf(row,'rank-app-description');
   const rank=index+1, printed=Number(row.match(/>\s*NO\.\s*(\d+)\s*</i)?.[1]);
   if(!name||(rank>3&&printed!==rank))return null;
   const combined=name+' '+description;
   const tags=[...row.matchAll(/<span\b[^>]*\bclass="categorize(?:\s[^"]*)?"[^>]*>([^<]*)<\/span>/gi)].map(([,tag])=>decode(tag));
   const genre=(tags[0]??'').replace(/\s*·\s*\d+\s*名.*$/,'');
   const subgenre=tags[1]??'';
   const candidate=isTikTok
    ? /^(Puzzle|Match|Casual|Arcade|Board|Card)$/i.test(genre)
      || /^(Runner|Arcade Racing|Dress Up & Lifestyle|Other Sim)$/i.test(subgenre)
    : light.test(combined)&&!heavy.test(combined);
   return {id:name.normalize('NFKC').trim()+'|'+studio.normalize('NFKC').trim(),name,studio,rank,candidate,...(isTikTok?{genre,subgenre}:{})};
  });
  if(games.every(Boolean)&&new Set(games.map(g=>g.id)).size===20)results[key]=games;
 }
 return results;
}
let fetched={};
try{
 const response=await fetch(source,{signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 fetched=parse(await response.text());
}catch(error){console.warn(platform,'public charts',error.message);}
for(const [key,name] of Object.entries(boards)){
 const rows=fetched[key];
 let snapshots=history[key]??[];
 if(rows){
  snapshots=[{day:date,games:rows},...snapshots.filter(snapshot=>snapshot.day!==date)].slice(0,30);
  console.log(platform,key,rows.length,'casual',rows.filter(game=>game.candidate).length);
 }else console.warn(platform,key,'missing or invalid public chart');
 history[key]=snapshots;
 const [current,prior]=snapshots;
 const previous=new Map((prior?.games??[]).map(game=>[game.id,game.rank]));
 output[key]={name,updated:!!rows,day:current?.day??null,previous:prior?.day??null,
  games:(current?.games??[]).map(game=>({...game,change:previous.has(game.id)?previous.get(game.id)-game.rank:null}))};
}
await mkdir('public',{recursive:true});
await writeFile(historyPath,JSON.stringify(history)+'\n');
await writeFile('public/'+platform+'.json',JSON.stringify(output));
await copyFile(platform+'.html','public/'+platform+'.html');
