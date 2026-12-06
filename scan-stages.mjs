import { raw, resolve, nftPositions, defiPositions, units } from './scout.mjs';
import { JVault, ToncenterProvider } from '@jvault/sdk';
const TON='https://tonapi.io/v2';
const pos=v=>BigInt(v??0)>0n;
const pending=['JVault legacy','STON.fi LP/farms','DeDust LP/deposits','Ton Raffles','MarketApp rent','WebDOM direct'];
export function newJob(input){return {input,wallet:null,phase:'resolve',offset:0,positions:[],coverage:[],held:[],pools:[],poolIndex:0,failures:0,seq:0};}
const append=(s,items)=>{const seen=new Set(s.positions.map(p=>p.id));for(const p of items)if(!seen.has(p.id)){s.positions.push(p);seen.add(p.id);}};
const cover=(s,name,status,note)=>s.coverage.push({name,status,note});
const reason=e=>/^Source HTTP \d{3}$/.test(e?.message)?e.message:'Ошибка сети или формата ответа';
const array=(x,k)=>{if(!Array.isArray(x?.[k]))throw Error('schema');return x[k];};
export async function readJVault(pool,wallet,env){
  const provider=new ToncenterProvider({apiKey:env.TONCENTER_API_KEY,maxConcurrent:1,rps:1});
  const client=new JVault({provider});const chain=await client.getPool(pool.address);const jetton=chain.lockJetton;
  return (await client.getPositions(pool.address,wallet)).filter(p=>pos(p.total)||p.pendingRewards.some(r=>pos(r.amount))).map(p=>({id:p.stakeWalletAddress,platform:'JVault',kind:'staking',label:jetton.symbol||pool.name,amount:units(p.total,jetton.decimals),status:pos(p.matured)?'matured':'position',contract:p.stakeWalletAddress,source:'JVault staking-v2 SDK',note:`Созрело: ${units(p.matured,jetton.decimals)}; награды: ${p.pendingRewards.filter(r=>pos(r.amount)).map(r=>`${units(r.amount,r.jetton?.decimals)} ${r.jetton?.symbol||'?'}`).join(', ')||'—'}`}));
}
// Exactly one page or one pool per queue delivery. No unbounded loops.
export async function advance(s,{get,jvaultPool}){
  if(s.phase==='resolve'){s.wallet=await resolve(s.input,get);s.phase='nft';}
  else if(s.phase==='nft'){
    try{const a=array(await get(`${TON}/accounts/${s.wallet}/nfts?indirect_ownership=true&limit=20&offset=${s.offset}`),'nft_items');append(s,nftPositions(a,s.wallet));s.offset+=a.length;
      if(a.length<20||s.offset>=2000){cover(s,'NFT','partial',`Прочитано ${s.offset} NFT. ${a.length<20?'Все страницы TonAPI.':'Достигнут предел 2000.'} Только распознанное косвенное владение.`);s.phase='defi';}}
    catch(e){cover(s,'NFT','error',`${reason(e)}; сохранены результаты первых ${s.offset} NFT.`);s.phase='defi';}
  }else if(s.phase==='defi'){
    try{append(s,defiPositions(await get(`${TON}/accounts/${s.wallet}/defi/assets`)));cover(s,'DeFi','partial','Позиции, распознанные TonAPI; долги отдельно.');}catch(e){cover(s,'DeFi','error',reason(e));}s.phase='jettons';
  }else if(s.phase==='jettons'){
    try{const a=array(await get(`${TON}/accounts/${s.wallet}/jettons`),'balances');s.held=a.filter(b=>pos(b.balance)).map(b=>raw(b.jetton.address));s.offset=0;s.phase='jvault-directory';}
    catch(e){cover(s,'JVault v2','error',`Не удалось получить receipt-токены: ${reason(e)}`);s.phase='finish';}
  }else if(s.phase==='jvault-directory'){
    try{const a=array(await get(`https://jvault.xyz/api/v1/staking/pools?limit=10&offset=${s.offset}&include_unlisted=true`),'pools');const held=new Set(s.held);for(const p of a)if(p.lock_periods?.some(l=>l.st_jetton_minter&&held.has(raw(l.st_jetton_minter)))&&!s.pools.some(x=>x.address===p.address))s.pools.push({address:p.address,name:p.name});s.offset+=a.length;
      if(a.length<10||s.offset>=2000){s.directoryComplete=a.length<10;s.phase='jvault-pool';}}
    catch(e){s.directoryError=reason(e);s.phase='jvault-pool';}
  }else if(s.phase==='jvault-pool'){
    if(s.poolIndex<Math.min(s.pools.length,24)){const p=s.pools[s.poolIndex++];try{append(s,await jvaultPool(p,s.wallet));}catch(e){s.failures++;s.jvaultError=reason(e);}}
    else{cover(s,'JVault v2',s.failures||s.directoryError?'error':'partial',`Проверено ${s.poolIndex} из ${s.pools.length} найденных пулов по receipt; ошибок ${s.failures}. ${s.directoryError||s.jvaultError||''} ${s.directoryComplete?'':'Каталог прочитан не полностью.'} Без receipt и legacy не покрыты.`);s.phase='finish';}
  }
  if(s.phase==='finish'){for(const name of pending)cover(s,name,'pending','Будет подключено отдельным адаптером.');s.phase='done';s.checkedAt=new Date().toISOString();}
  s.seq++;return s;
}
