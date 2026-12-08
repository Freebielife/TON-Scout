// Project identifiers are stable API/state values, independent of translated labels.
export const SERVICES = [
  ['getgems','Getgems',7,'https://getgems.io/'],
  ['marketapp','MarketApp',6,'https://marketapp.org/'],
  ['fragment','Fragment',5,'https://fragment.com/'],
  ['webdom','webdom.ton',168,'https://webdom.market/'],
  ['jvault','JVault',167,'https://jvault.xyz/staking/v2/stake'],
  ['stonfi','STON.fi',19,'https://app.ston.fi/'],
  ['dedust','DeDust',20,'https://dedust.io/'],
  ['raffles','Ton Raffles',null,'https://tonraffles.app/'],
  ['evaa','EVAA',30,'https://app.evaa.finance/'],
  ['tonstakers','Tonstakers',25,'https://app.tonstakers.com/'],
  ['bemo','Bemo',26,'https://app.bemo.fi/'],
  ['hipo','Hipo',196,'https://app.hipo.finance/'],
  ['kton','KTON',28,'https://app.kton.io/'],
  ['whales','Whales Liquid',null,'https://tonwhales.com/staking/liquid'],
  ['mytonwallet','MyTonWallet Staked',12,'https://mytonwallet.io/'],
  ['coffin','Coffin.Meme',null,'https://coffin.meme/'],
  ['giftcredit','GiftCredit',null,'https://t.me/GiftToCreditBot'],
  ['affluent','Affluent',null,'https://app.affluent.org/']
].map(([id,name,flagNumber,url])=>({id,name,flagNumber,url,...(id==='raffles'?{flagAsset:'assets/raff-flag.webp'}:{})}));
export const SERVICE_IDS=SERVICES.map(s=>s.id);
export const serviceById=id=>SERVICES.find(s=>s.id===id);
export function serviceId(name='') {
  const n=String(name).toLowerCase();
  if(/get\s*gems/.test(n))return 'getgems';
  if(n.includes('marketapp'))return 'marketapp';
  if(n.includes('fragment'))return 'fragment';
  if(n.includes('webdom'))return 'webdom';
  if(n.includes('jvault'))return 'jvault';
  if(n.includes('ston.fi')||n.includes('stonfi'))return 'stonfi';
  if(n.includes('dedust'))return 'dedust';
  if(n.includes('raffles'))return 'raffles';
  if(n.includes('evaa'))return 'evaa';
  if(n.includes('tonstakers'))return 'tonstakers';
  if(n.includes('bemo'))return 'bemo';
  if(n.includes('hipo'))return 'hipo';
  if(n.includes('kton'))return 'kton';
  if(n.includes('whales'))return 'whales';
  if(n.includes('mytonwallet'))return 'mytonwallet';
  if(n.includes('coffin'))return 'coffin';
  if(n.includes('giftcredit'))return 'giftcredit';
  if(n.includes('affluent'))return 'affluent';
  return null;
}
export const selected=(s,id)=>!Array.isArray(s.services)||s.services.includes(id);
export const wants=(s,...ids)=>ids.some(id=>selected(s,id));
export const NFT_SERVICES=['getgems','marketapp','fragment','webdom','jvault','stonfi','tonstakers','hipo'];
export const BALANCE_SERVICES=['jvault','stonfi','dedust','tonstakers','bemo','hipo','kton','whales','mytonwallet','giftcredit','affluent'];
export const needsStage=(s,phase)=>{
  if(!Array.isArray(s.services))return true;
  if(phase==='nft')return wants(s,...NFT_SERVICES);
  if(phase==='defi')return wants(s,'evaa','stonfi','dedust');
  if(phase==='jettons')return wants(s,...BALANCE_SERVICES);
  if(phase==='jvault-directory'||phase==='jvault-pool'||phase==='legacy')return selected(s,'jvault');
  if(phase==='dex')return wants(s,'stonfi','dedust');
  if(phase==='farm')return selected(s,'stonfi');
  if(phase==='deposits')return selected(s,'dedust');
  if(phase.startsWith('raffles-'))return selected(s,'raffles');
  if(phase==='market-index'||phase==='market-check'||phase==='fragment-check')return selected(s,'fragment');
  if(phase==='payout-check')return wants(s,'tonstakers','hipo');
  if(phase==='coffin')return selected(s,'coffin');
  return true;
};
export function relevantCoverage(s,name) {
  if(!Array.isArray(s.services))return true;
  if(name==='NFT')return wants(s,...NFT_SERVICES);
  if(name==='DeFi')return wants(s,'evaa','stonfi','dedust');
  const id=serviceId(name);return id?selected(s,id):true;
}
