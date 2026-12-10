import {focusStory,isFocusedGame} from './focus.mjs';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';

const sources = [
  {name:'GameLook 游戏大观',url:'http://www.gamelook.com.cn/feed',type:'rss'},
  {name:'触乐',url:'https://www.chuapp.com/feed',type:'rss'},
  {name:'Pocket Gamer',url:'https://www.pocketgamer.com/index.rss',type:'rss'},
  {name:'GamingonPhone',url:'https://gamingonphone.com/feed/',type:'rss'},
  {name:'GameRefinery',url:'https://www.gamerefinery.com/feed/',type:'rss'},
  {name:'PocketGamer.biz',url:'https://www.pocketgamer.biz/index.rss',type:'rss'},
  {name:'Mobilegamer.biz',url:'https://mobilegamer.biz/feed/',type:'rss'},
  {name:'Deconstructor of Fun',url:'https://www.deconstructoroffun.com/blog?format=json',type:'json'}
];
const dataFile = 'intel-history.json';
const labels = [
  ['新品与软启动', /soft.launch|launches|launching|release[sd]?|pre.registr|early access|新品|上线|软启动/i],
  ['玩法与产品拆解', /puzzle|casual|merge|hybrid|match.3|deconstruct|gameplay|mechanic|玩法|益智|休闲|合成/i],
  ['投放与变现', /moneti[sz]|ad revenue|user acquisition|paid acquisition|in.app purchase|iap|advertising|变现|买量|投放/i],
  ['榜单与市场', /top charts|top grossing|download|revenue|market share|ranking|榜单|下载|收入|市场/i]
];
function decode(value) {
  const symbols={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(original,entity)=>{
    if(!entity.startsWith('#'))return symbols[entity.toLowerCase()]??original;
    const number=entity.slice(0,2).toLowerCase()==='#x'?parseInt(entity.slice(2),16):Number(entity.slice(1));
    return number>0&&number<=0x10ffff?String.fromCodePoint(number):original;
  });
}
function clean(value='') {
  return decode(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
}
function urlFor(value,base) {
  try {
    const url=new URL(decode(value),base);
    const legacyArticle = url.protocol==='http:' && ['www.gamelook.com.cn','www.chuapp.com'].includes(url.hostname);
    if((url.protocol!=='https:'&&!legacyArticle)||url.username||url.password)return null;
    for(const key of [...url.searchParams.keys()])if(/^utm_|^(fbclid|gclid|mc_cid|mc_eid)$/i.test(key))url.searchParams.delete(key);
    url.hash='';
    return url.href;
  } catch {return null;}
}
function rssItems(xml) {
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(([,item])=>{
    const field=tag=>item.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+tag+'>','i'))?.[1]??'';
    return {title:field('title'),url:clean(field('link')),date:clean(field('pubDate')),body:field('description')+field('content:encoded')};
  });
}
function gameLinks(value) {
  const links=new Map();
  for(const match of value.matchAll(/https:\/\/(?:apps\.apple\.com|play\.google\.com)\/[^\s"'<>]+/g)){
    const url=urlFor(match[0]);
    if(!url)continue;
    const parsed=new URL(url);
    const apple=parsed.hostname==='apps.apple.com';
    const id=apple?parsed.pathname.match(/\/id(\d+)/)?.[1]:parsed.searchParams.get('id');
    if(id)links.set((apple?'apple:':'play:')+id,{platform:apple?'apple':'play',id,url});
  }
  return [...links.values()].slice(0,5);
}
async function fetchSource(source) {
  const res=await fetch(source.url,{signal:AbortSignal.timeout(16000)});
  if(!res.ok)throw Error('HTTP '+res.status);
  const items=source.type==='rss'?rssItems(await res.text()):(await res.json()).items?.map(item=>({title:item.title,url:item.fullUrl,date:item.publishOn,body:item.excerpt??''}));
  if(!items?.length)throw Error('No feed entries');
  const output=items.flatMap(item=>{
    const title=clean(item.title);
    const url=urlFor(item.url,source.url);
    const ms=new Date(item.date).getTime();
    if(!title||!url||!Number.isFinite(ms))return [];
    const body=clean(item.body).slice(0,1500);
    const scope=focusStory(title,body);
    if(!scope)return [];
    const text=title+' '+body;
    const tags=labels.filter(([,match])=>match.test(text)).map(([label])=>label);
    return [{title,url,date:new Date(ms).toISOString(),source:source.name,scope,tags,gameLinks:gameLinks(decode(item.body))}];
  });
  
  return output;
}
async function readSource(source) {
  try { return await fetchSource(source); }
  catch(error) {
    console.warn('Retrying',source.name,error.message);
    return fetchSource(source);
  }
}
function titleKey(title) {
  return title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
}
let previous={items:[],sources:[]};
try {previous=JSON.parse(await readFile(dataFile,'utf8'));}
catch(error){if(error.code!=='ENOENT')throw error;}
const result=await Promise.all(sources.map(async source=>{
  try {return {source:source.name,items:await readSource(source)};}
  catch(error){console.warn('Intelligence',source.name,error.message);return {source:source.name,error:true,items:[]};}
}));
const now=new Date().toISOString();
const items=new Map(previous.items.filter(item=>item.scope).map(item=>[item.url,item]));
for(const {items:incoming} of result)for(const item of incoming)items.set(item.url,item);
const dedup=new Map();
for(const item of [...items.values()].sort((a,b)=>b.date.localeCompare(a.date))){
  const key=titleKey(item.title);
  const original=dedup.get(key);
  if(original){
    original.alsoFrom??=[];
    if(item.source!==original.source&&!original.alsoFrom.some(source=>source.name===item.source))original.alsoFrom.push({name:item.source,url:item.url});
    for(const source of item.alsoFrom??[])if(source.name!==original.source&&!original.alsoFrom.some(other=>other.name===source.name))original.alsoFrom.push(source);
  } else dedup.set(key,item);
}
// Find exact title mentions among games currently monitored by the radar.
const normalText=value=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const gamesByTitle=new Map();
for(const platform of ['apple','play']){
  for(const market of ['us','jp','kr','gb']){
    try{
      const path='public/charts/'+(platform==='play'?'play-':'')+market+'.json';
      for(const game of JSON.parse(await readFile(path,'utf8')).games.filter(game=>isFocusedGame(game) && (platform!=='play'||game.ads===true))){
        const name=normalText(game.name);
        if(name.length<7)continue;
        const key=platform+':'+game.id;
        if(!gamesByTitle.has(key))gamesByTitle.set(key,{name,id:game.id,platform,market});
      }
    }catch(error){if(error.code!=='ENOENT')throw error;}
  }
}
for(const item of dedup.values()){
  const title=' '+normalText(item.title)+' ';
  item.mentions=[...gamesByTitle.values()].filter(game=>title.includes(' '+game.name+' ')).slice(0,4);
}
const payload={items:[...dedup.values()].slice(0,160),sources:result.map(entry=>({name:entry.source,
  updated:entry.error?previous.sources.find(source=>source.name===entry.source)?.updated??null:now,
  current:!entry.error, matched:entry.error?null:entry.items.length
}))};
await mkdir('public',{recursive:true});
await writeFile(dataFile,JSON.stringify(payload)+'\n');
await writeFile('public/intel.json',JSON.stringify(payload));
await copyFile('intel.html','public/intel.html');
console.log('Intelligence entries:',payload.items.length,JSON.stringify(payload.sources));
