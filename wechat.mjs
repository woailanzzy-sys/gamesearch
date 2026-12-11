import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
const origin='https://quickminigame.com';
const sources={
  popularity:{name:'人气榜',url:origin+'/rank/popularity'},
  bestSelling:{name:'畅销榜',url:origin+'/rank/bestSelling'}
};
function plain(html=''){
  return html.replace(/<!--[^]*?-->/g,'').replace(/<[^>]*>/g,' ')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g,(_,key)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'"})[key])
    .replace(/\s+/g,' ').trim();
}
function parseChart(html,label){
  const rows=new Map();
  for(const [,card] of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)){
    const game=card.match(/<a\b[^>]*\bhref="(\/game\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const category=card.match(/<a\b[^>]*\bhref="\/category\/[^"]+"[^>]*>([\s\S]*?)<\/a>/i);
    const content=plain(card);
    const rank=Number(content.match(new RegExp(label+'\\s*第\\s*(\\d+)\\s*名'))?.[1]);
    if(!game||!category||!Number.isInteger(rank)||rank<1)continue;
    const rating=Number(content.match(/评分\s*(\d+(?:\.\d+)?)/)?.[1]);
    const votes=content.match(/推荐\s*([\d,]+)/)?.[1];
    const name=plain(game[2]), genre=plain(category[1]);
    const description=plain(card.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]??'');
    if(!name)continue;
    const excluded=/塔防|猛鬼宿舍|躺平发育|三国|仙侠|传奇|放置挂机|挂机挖矿|抽卡|卡牌对战|射击|狙击|真钱|红包提现|浪漫餐厅|巨兽破城|万妖图录|向往的生活|我的花园世界|经营茶楼/i;
    const light=/消除|三消|消消|配对|排序|整理|收纳|益智|方块|螺丝|找物|找茬|挪车|上车|倒水|拼图|解环|跑酷|接龙|贪吃蛇|羊了个羊|砖了个砖/;
    const popularCasual = label==='人气榜'&&rank<=10;
    const candidate=!excluded.test(name+' '+description)&&/休闲|益智/.test(genre)&&(light.test(name+' '+description)||popularCasual);
    rows.set(game[1],{id:game[1],url:origin+game[1],name,genre,rank,rating:rating>0&&rating<=5?rating:null,recommendations:votes?Number(votes.replaceAll(',','')):null,candidate});
  }
  const games=[...rows.values()].sort((a,b)=>a.rank-b.rank);
  if(games.length<15||new Set(games.map(game=>game.rank)).size!==games.length)throw Error('Chart changed or returned too few ranking rows');
  return games;
}
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date());
let history={};
try{history=JSON.parse(await readFile('wechat-history.json','utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const output={};
await Promise.all(Object.entries(sources).map(async ([key,source])=>{
  let snapshots=history[key]??[];
  let updated=false;
  try{
    const response=await fetch(source.url,{signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('HTTP '+response.status);
    const games=parseChart(await response.text(),source.name);
    snapshots=[{day:date,games},...snapshots.filter(s=>s.day!==date)].slice(0,30);
    updated=true;
    console.log('WeChat',key,games.length,'casual',games.filter(g=>g.candidate).length);
  }catch(error){console.warn('WeChat',key,error.message);}
  history[key]=snapshots;
  const [current,prior]=snapshots;
  const previousRanks=new Map((prior?.games??[]).map(game=>[game.id,game.rank]));
  output[key]={name:source.name,source:source.url,updated,day:current?.day??null,previous:prior?.day??null,
    games:(current?.games??[]).map(game=>({...game,change:previousRanks.has(game.id)?previousRanks.get(game.id)-game.rank:null}))};
}));
await mkdir('public',{recursive:true});
await writeFile('wechat-history.json',JSON.stringify(history)+'\n');
await writeFile('public/wechat.json',JSON.stringify(output));
await copyFile('wechat.html','public/wechat.html');
