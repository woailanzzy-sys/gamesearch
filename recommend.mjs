import {readFile,writeFile} from 'node:fs/promises';
import {isFocusedGame} from './focus.mjs';
import {googleDetails} from './stores.mjs';

const markets={us:'美国',jp:'日本',kr:'韩国',gb:'英国'};
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date());
const historyPath='recommendation-history.json';
let history=[];
try{history=JSON.parse(await readFile(historyPath,'utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const boards=await Promise.all(Object.keys(markets).map(async market=>JSON.parse(await readFile('public/charts/play-'+market+'.json','utf8'))));
const current=boards.filter(board=>board.day===date);
const candidates=new Map();
for(const board of current){
  for(const game of board.games){
    if(!game.ads||!isFocusedGame(game))continue;
    const entry=candidates.get(game.id)??{...game,markets:[]};
    entry.markets.push({code:board.market,label:markets[board.market],rank:game.rank,change:game.change,previous:board.previous??null});
    candidates.set(game.id,entry);
  }
}
const seen=new Set(history.filter(item=>item.day!==date).slice(0,6).map(item=>item.game.id));
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const scored=[...candidates.values()].map(game=>{
  game.markets.sort((a,b)=>a.rank-b.rank);
  const best=game.markets[0].rank;
  const coverage=game.markets.length;
  const changes=game.markets.map(row=>row.change).filter(Number.isFinite);
  const average=changes.length?changes.reduce((sum,value)=>sum+value,0)/changes.length:null;
  const age=(Date.parse(date)-Date.parse(game.released))/86400000;
  const scale=(101-best)/100*22+coverage/4*13;
  const momentum=average===null?8:clamp(10+average/2,0,20);
  const discovery=Number.isFinite(age)&&age>=0?clamp(15-age/8,0,15):3;
  const adFit=game.iap?5:10;
  return {game,best,coverage,average,age,base:scale+momentum+discovery+adFit-(seen.has(game.id)?22:0)};
}).sort((a,b)=>b.base-a.base||a.game.id.localeCompare(b.game.id));

function direction(game){
  const title=game.name.toLowerCase();
  if(/sort|tidy|clean|organ|room/.test(title)&&!/find|hidden|spot|search/.test(title))return {
    title:'把分类整理做成「迷你修复工坊」',
    test:'每关只修好一件小物件。先按形状归位，再用两步清洁或拼装，把完成前后的变化做成即时反馈。用相同关卡测「纯整理」和「整理后修复」两版。',
    metric:'对比首关完成率、前 5 关完成数、次日留存，以及可选激励广告的选择率。'
  };
  if(/mahjong|solitaire|sudoku|word|crossword|doku/.test(title))return {
    title:'做一款 90 秒内能完成一局的每日轻解谜',
    test:'围绕一种棋盘规则设计每日 3 道题，首题只引入一个操作。用同一题库测「自由选题」和「三题连挑战」两版；提示作为可选激励点。',
    metric:'对比首题完成率、继续答题率、次日回访和提示使用率。'
  };
  if(/block|blast|cube|tile|pixel/.test(title))return {
    title:'测试「拼块修复」短关卡',
    test:'每关给一块破损图案和有限的积木，让玩家用旋转和摆放补齐缺口。对比固定题解与容许多解的版本，回合结束再测试可选复活广告。',
    metric:'对比首局完成率、连续开局数、次日留存和复活广告接受率。'
  };
  if(/bus|traffic|parking|jam/.test(title))return {
    title:'测试「单屏货车调度」解谜',
    test:'每关用有限停车位把不同体积的货车依次送到正确仓门。用相同布局测试「按颜色放行」和「按货物顺序调度」，关卡内保留一次可选提示。',
    metric:'对比首关耗时、失败重试率、前 5 关流失和提示广告使用率。'
  };
  if(/find|hidden|spot|search/.test(title))return {
    title:'测试「动态场景找物」',
    test:'用同一组室内场景制作静态和轻动画两版，每关找 5 个物件，逐步加入遮挡规则。激励提示只在用户主动卡关时出现。',
    metric:'对比首关完成率、提示前等待时长、下一关点击率和次日留存。'
  };
  return {
    title:'把单一核心操作做成 60 秒目标挑战',
    test:'抽出对标产品最容易讲清的一步操作，做 10 个单屏关卡。两版只改变目标表达，一版显示分数，另一版显示可视化完成目标；广告先放在结算后的主动提示或复活。',
    metric:'对比首局完成率、前 5 关流失、次日留存与激励广告接受率。'
  };
}

let pick=history.find(item=>item.day===date);
if(!pick&&scored.length){
  const finalists=await Promise.all(scored.slice(0,10).map(async entry=>{
    const game=entry.game;
    let detail={};
    // Prefer the U.S. listing for a comparable rating when the title charts there.
    const ratingMarket=game.markets.find(row=>row.code==='us')??game.markets[0];
    const url=new URL(game.url);
    url.searchParams.set('gl',ratingMarket.code);
    try{detail=await googleDetails({...game,url:url.href});}
    catch(error){console.warn('Recommendation rating',game.id,error.message);}
    const rating=detail.rating>=1&&detail.rating<=5?detail.rating:null;
    const count=Number.isInteger(detail.ratingCount)&&detail.ratingCount>0?detail.ratingCount:null;
    const weighted=rating!==null&&count!==null?(rating*count+4.1*500)/(count+500):4.1;
    const reviewScore=clamp((weighted-3.4)*11,0,17)+(count?Math.min(8,Math.log10(count)*1.3):0);
    return {...entry,detail,rating,count,ratingMarket:ratingMarket.label,score:entry.base+reviewScore};
  }));
  const winner=finalists.sort((a,b)=>b.score-a.score||a.game.id.localeCompare(b.game.id))[0];
  const {game,coverage,average,age,rating,count,ratingMarket,detail}=winner;
  pick={
    day:date,
    game:{id:game.id,name:game.name,studio:game.studio,url:game.url,icon:game.icon,categories:game.categories,iap:game.iap},
    markets:game.markets,coverage,availableMarkets:current.length,
    averageChange:average===null?null:Math.round(average*10)/10,
    releaseAge:Number.isFinite(age)&&age>=0?Math.floor(age):null,
    rating,count,ratingMarket,
    installs:detail.installs??null,
    direction:direction(game)
  };
  history=[pick,...history].slice(0,14);
}
await writeFile(historyPath,JSON.stringify(history)+'\n');
await writeFile('public/recommendation.json',JSON.stringify(pick??history[0]??null));
console.log('Daily project watch:',pick?.game.name??'No new pick',pick?.day??'');
