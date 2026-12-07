import { Address } from '@ton/core';
import { JVault, JVaultApi, ToncenterProvider } from '@jvault/sdk';

export const raw = x => Address.parse(x).toRawString();
export function units(value, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) return `${value} (raw)`;
  const n = BigInt(value), s = (n < 0n ? -n : n).toString().padStart(decimals + 1, '0');
  return (n < 0n ? '-' : '') + (decimals ? `${s.slice(0,-decimals)}.${s.slice(-decimals)}`.replace(/\.?0+$/, '') : s);
}
const positive = v => BigInt(v ?? 0) > 0n;
const list = (v,k) => { if (!Array.isArray(v?.[k])) throw Error(`Unexpected schema: ${k}`); return v[k]; };
const ton = 'https://tonapi.io/v2';
let nextTon = 0;
export async function json(url, options = {}) {
  const headers = { Accept:'application/json', ...options.headers };
  if (url.startsWith(ton)) {
    if (process.env.TONAPI_KEY) headers.Authorization = `Bearer ${process.env.TONAPI_KEY}`;
    const now = Date.now(), slot = Math.max(now,nextTon); nextTon = slot + 1100;
    if (slot > now) await new Promise(r=>setTimeout(r,slot-now));
  }
  const r = await fetch(url,{...options,headers,signal:AbortSignal.timeout(30000)});
  if (!r.ok) throw Error(`HTTP ${r.status}`);
  return r.json();
}
export async function resolve(input, get=json) {
  const s=input.trim();
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ton$/i.test(s)) {
    const v=await get(`${ton}/dns/${encodeURIComponent(s.toLowerCase())}/resolve`);
    if (!v.wallet?.address) throw Error('DNS has no wallet record');
    return raw(v.wallet.address);
  }
  const a=Address.parse(s); if (s.length===48 && Address.isFriendly(s) && Address.parseFriendly(s).isTestOnly) throw Error('Mainnet only');
  return a.toRawString();
}
export async function nfts(wallet,get=json) {
  const all=[], seen=new Set(); let complete=false;
  for(let offset=0;offset<2000;offset+=100){
    const page=list(await get(`${ton}/accounts/${wallet}/nfts?indirect_ownership=true&limit=100&offset=${offset}`),'nft_items');
    for(const n of page){if(!seen.has(n.address)){seen.add(n.address);all.push(n);}}
    if(page.length<100){complete=true;break;}
  }
  return {all,complete};
}
const marketApp=raw('EQCanLgK370WYvUQh2bXM1WsLAMwT9odJaR5Zw40781ysx2O');
export function nftPositions(all,wallet){
  return all.flatMap(n=>{
    if(!n.owner?.address||raw(n.owner.address)===wallet)return [];
    const sale=n.sale, market=sale?.market;
    if(sale&&(!sale.owner?.address||raw(sale.owner.address)!==wallet||!sale.address||raw(sale.address)!==raw(n.owner.address)))return [];
    const name=market?.name||'NFT / indirect';
    if(/rent|rental|аренд/i.test(name))return [];
    const platform=market?.address&&raw(market.address)===marketApp?'MarketApp':/fragment/i.test(name)?'Fragment':name;
    return [{id:n.address,platform,kind:sale?'listing':'indirect',label:n.metadata?.name||n.collection?.name||'NFT',contract:n.address,status:sale?'listed':'review',source:'TonAPI indirect ownership',note:sale?'Активная продажа по индексу TonAPI; указан владелец.':'Косвенное владение; продажа не подтверждена.'}];
  });
}
export function defiPositions(data){
  return list(data,'assets').filter(x=>positive(x.amount)).map((x,i)=>({
    id:`${x.pool_address}:${x.type}:${x.locked_asset?.jetton?.address || x.locked_asset?.type}:${i}`,
    platform:x.defi_provider?.name || 'DeFi',kind:x.type,label:x.locked_asset?.jetton?.symbol || (x.locked_asset?.type==='native'?'GRAM':'Asset'),
    amount:units(x.amount,x.locked_asset?.type==='native'?9:x.locked_asset?.jetton?.decimals),
    status:x.type==='lending_borrow'?'debt':'position',contract:x.pool_address,source:'TonAPI DeFi assets'
  }));
}
export function lpPositions(pools,balances,platform){
  const byMaster=new Map(balances.filter(x=>positive(x.balance)).map(x=>[raw(x.jetton.address),x]));
  return pools.flatMap(p=>{const b=byMaster.get(raw(p.address));return b?[{id:raw(p.address),platform,kind:'lp',label:b.jetton.symbol || 'LP',amount:units(b.balance,b.jetton.decimals),status:'position',contract:p.address,source:`${platform} pool directory + TonAPI jetton balance`}]:[];});
}
async function jvaultPositions(wallet, balances){
  const api=new JVaultApi(), client=new JVault({provider:new ToncenterProvider({apiKey:process.env.TONCENTER_API_KEY})});
  const pools=[], selected=new Set((process.env.JVAULT_POOLS||'').split(',').filter(Boolean).map(raw));
  for(let offset=0;offset<2000;offset+=100){const p=await api.getPools({limit:100,offset,includeUnlisted:true});pools.push(...p.pools);if(p.pools.length<100)break;}
  const held=new Set(balances.filter(b=>positive(b.balance)).map(b=>raw(b.jetton.address)));
  // Receipt token hints are not exhaustive: queued withdrawals can exist without a receipt.
  const chosen=pools.filter(p=>selected.has(raw(p.address)) || p.lockPeriods.some(l=>l.stJettonMinter && held.has(raw(l.stJettonMinter))));
  const results=[];let failures=0;
  for(const pool of chosen.slice(0,12)){
    try{for(const p of await client.getPositions(pool.address,wallet)){
      if(!positive(p.total)&&!p.pendingRewards.some(r=>positive(r.amount)))continue;
      const j=pool.stakedJetton;
      results.push({id:p.stakeWalletAddress,platform:'JVault',kind:'staking',label:j.symbol||pool.name,amount:units(p.total,j.decimals),status:positive(p.matured)?'matured':'position',contract:p.stakeWalletAddress,source:'JVault staking-v2 SDK',note:`Созрело к выводу: ${units(p.matured,j.decimals)}; награды: ${p.pendingRewards.filter(r=>positive(r.amount)).map(r=>`${units(r.amount,r.jetton?.decimals)} ${r.jetton?.symbol||'?'}`).join(', ')||'—'}`});
    }}catch{failures++;}
  }
  return {positions:results,note:`Выборочный v2: ${Math.min(chosen.length,12)} из ${pools.length} пулов; ошибок ${failures}. Старые версии и позиции без receipt не покрыты.`,partial:true};
}
export async function scan(input,{get=json,onProgress=()=>{},signal,includeJvault=true}={}){
  const wallet=await resolve(input,get), positions=[],coverage=[];let balances=[], nftData;
  async function step(name,fn){if(signal?.aborted)throw Error('Cancelled');try{const r=await fn();positions.push(...(r.positions||[]));coverage.push({name,status:r.partial?'partial':'ok',note:r.note||''});}catch(e){coverage.push({name,status:'error',note:e.message});}await onProgress([...coverage]);}
  await step('NFT',async()=>{nftData=await nfts(wallet,get);return {positions:nftPositions(nftData.all,wallet),partial:true,note:`${nftData.complete?'Все страницы TonAPI прочитаны.':'Лимит страниц исчерпан.'} Только распознанное косвенное владение; не все контракты аренды/продажи.`};});
  await step('DeFi',async()=>({positions:defiPositions(await get(`${ton}/accounts/${wallet}/defi/assets`)),partial:true,note:'Только позиции, распознанные TonAPI; долг не считается активом.'}));
  await step('Jettons',async()=>{balances=list(await get(`${ton}/accounts/${wallet}/jettons`),'balances');return {note:'Используются для обнаружения LP и receipt токенов.'};});
  for(const [name,url,key] of [['STON.fi','https://api.ston.fi/v1/wallets/'+wallet+'/pools','pool_list'],['DeDust','https://api.dedust.io/v2/pools',null]]){
    await step(name,async()=>{if(coverage.find(x=>x.name==='Jettons')?.status!=='ok')throw Error('Jettons unavailable');const d=await get(url);const p=key?list(d,key):d;if(!Array.isArray(p))throw Error('Unexpected pool schema');return {positions:lpPositions(p,balances,name),partial:true,note:'Только LP-токены на кошельке; фарминг и незавершённые депозиты отдельно.'};});
  }
  if(includeJvault)await step('JVault',async()=>{if(coverage.find(x=>x.name==='Jettons')?.status!=='ok')throw Error('Jettons unavailable');return jvaultPositions(wallet,balances);});
  coverage.push(...['Ton Raffles','WebDOM','MarketApp','STON.fi farms / fee vaults','DeDust pending deposits','JVault legacy'].map(name=>({name,status:'pending',note:'Отдельный адаптер ещё не реализован.'})));
  return {input,wallet,positions,coverage,checkedAt:new Date().toISOString()};
}
