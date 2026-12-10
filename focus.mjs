const lightGenres=new Set(['休闲','益智','街机','桌游','卡牌','文字','问答','骰子','家庭']);
const heavyGenres=new Set(['角色扮演','策略','动作','冒险','博彩','体育']);
const lightMechanic=/\b(puzzle|mahjong|solitaire|sudoku|nonogram|match[ -]?3|word search|hidden object|color sort|water sort|block blast|screw puzzle|hyper[ -]?casual|casual games?)\b|益智|消除|三消|麻将|数独|找物|找茬|收纳|整理游戏|方块拼图|纸牌接龙|休闲游戏|休闲手游|超休闲/i;
const heavySignal=/\b(mmorp?g|arpg|jrpg|gacha|battle royale|shooter|4x|moba|soulslike|real.time strategy|strategy games?|grand theft auto|gta [0-9]+|open.world|sports betting|social casino|real.money|real.cash|cash prizes?|social slots|fortnite|roblox|genshin|royal match|gossip harbor|monopoly go|clash of clans|candy crush saga|royal kingdom|township|gardenscapes|homescapes|travel town|coin master|petit planet|whiteout survival|last war|pokemon go)\b|抽卡|二次元|开放世界|大逃杀|射击|博彩|真钱|卡牌对战|卡牌构筑|戰略|策略手游/i;
const adSignal=/\b(iaa|in.app ads?|ad.monetization|ad.funded|ad.supported|rewarded (?:ads?|videos?)|interstitial (?:ads?|advertising))\b|广告变现|广告收入|广告驱动|激励广告|激励视频|插屏广告/i;
export function isFocusedGame(game){
  const genres=game.categories??[];
  if(heavySignal.test(game.name)||genres.some(genre=>heavyGenres.has(genre)))return false;
  if(game.ads===false)return false;
  return genres.some(genre=>lightGenres.has(genre))||lightMechanic.test(game.name);
}
export function focusStory(title,body){
  if(heavySignal.test(title))return null;
  const text=title+' '+body;
  if(!lightMechanic.test(title)&&!adSignal.test(title)&&!(lightMechanic.test(text)&&adSignal.test(text)))return null;
  return adSignal.test(text)?'广告变现线索':'休闲玩法候选';
}
export function monetizationLabel(game){
  if(game.ads===true)return game.iap?'含广告和内购':'含广告';
  return '变现待核实';
}
