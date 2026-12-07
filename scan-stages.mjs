import {SERVICE_IDS,serviceById,serviceId,selected,wants,needsStage,relevantCoverage} from './services.mjs';
import { raw, resolve, nftPositions, defiPositions, units } from './scout.mjs';
import { JVault, ToncenterProvider } from '@jvault/sdk';
import {farmPositions} from './dex-extra.mjs';
import {legacyHashes,selectLocks} from './vesting-extra.mjs';
import {Address} from '@ton/core';
import {fragmentCandidate} from './fragment.mjs';
import {lendingReceipts,lendingProtocols} from './lending.mjs';
import {liquidPositions,liquidProtocols,protocolsFor,liquidGroup2,payoutCandidate} from './liquid-staking.mjs';
const TON='https://tonapi.io/v2';
const pos=v=>BigInt(v??0)>0n;
const pending=['WebDOM direct'];
export const MAX_SCAN_MS=600000;
export const MAX_BATCH_STAGES=3;
export const MAX_BATCH_WALL_MS=8000;
// Only bounded, inexpensive stages may share one queue delivery. Contract
// readers and SDK operations remain isolated to preserve the free CPU budget.
const lightStages=new Set(['resolve','nft','defi','jettons','jvault-directory','dex','farm','raffles-index','market-index','market-check','lst-balances','lst-nfts','lending-balances']);
export async function advanceBatch(s,deps,clock=Date.now){
  const started=clock();let count=0;
  while(s.phase!=='done'&&count<MAX_BATCH_STAGES){
    if(clock()-s.startedAt>=MAX_SCAN_MS){finishEarly(s,'достигнут предел 10 минут');break;}
    if(count>0&&(!lightStages.has(s.phase)||clock()-started>=MAX_BATCH_WALL_MS))break;
    const wasLight=lightStages.has(s.phase),seq=s.seq;
    await advance(s,deps);count++;
    if(s.seq===seq)throw Error('Stage did not advance');
    if(!wasLight)break;
  }
  return s;
}
export const CACHE_TTL_MS=3600000;
export const ACTIVE_SCAN_MODE='lending-1'; // Switch to 'full' for the final integrated audit.
export function newJob(input,mode='full',services){if(mode==='custom'&&!Array.isArray(services))throw Error('Select valid services');if(services&&(!services.length||services.some(id=>!SERVICE_IDS.includes(id))))throw Error('Select valid services');return {input,mode,...(services?{services:[...new Set(services)]}:{}),wallet:null,phase:'resolve',offset:0,positions:[],coverage:[],held:[],pools:[],directory:[],poolIndex:0,failures:0,seq:0};}
const append=(s,items)=>{const seen=new Set(s.positions.map(p=>p.id));for(const p of items)if((!s.services||selected(s,serviceId(p.platform)))&&!seen.has(p.id)){s.positions.push(p);seen.add(p.id);}};
const cover=(s,name,status,note)=>{if(relevantCoverage(s,name))s.coverage.push({name,status,note});};
const liquidTest=s=>s.mode==='liquid-staking'||s.mode==='liquid-staking-2';
const testOnly=s=>s.mode==='marketplaces'||liquidTest(s)||s.mode==='lending-1';
function lendingCoverage(s){for(const name of lendingProtocols){if(s.coverage.some(c=>c.name===name))continue;const err=name==='Coffin.Meme'?s.coffinError:s.lendingBalanceError;cover(s,name,err?'error':'partial',name==='Coffin.Meme'?`${s.coffinChecked?'Проверен персональный контракт основного пула.':'Персональный контракт не проверен.'} ${err||''} Другие позиции не покрыты.`:`Доли известных ${name==='GiftCredit'?'GRAM/USDT пулов':'хранилищ'} по master-адресам; ${s.lendingBalanceComplete?'все страницы балансов':'неполный список балансов'}. ${name==='Affluent'?'Прямые lending markets и заявки вывода не покрыты.':'Внутренний баланс и незавершённые заявки не покрыты.'} ${err||''}`);}}
function addPayout(s,n){const p=payoutCandidate(n,s.wallet);if(p&&selected(s,serviceId(p.platform))){s.payoutNfts??=[];if(!s.payoutNfts.some(x=>x.address===p.address))s.payoutNfts.push(p);}}
function liquidCoverage(s){for(const name of protocolsFor(s.mode)){if(s.coverage.some(c=>c.name===name))continue;const candidates=(s.payoutNfts||[]).filter(n=>n.platform===name).length;cover(s,name,s.lstBalanceError||s.payoutErrors?.[name]||(!liquidGroup2.includes(name)&&name!=='Bemo'&&s.lstNftError)?'error':'partial',`Баланс официальных LST; ${s.lstBalanceComplete?'все страницы балансов':'неполный список балансов'}. ${(name==='Bemo'||liquidGroup2.includes(name))?'Заявки и квитанции вывода пока не покрыты.':`Квитанции: ${s.payoutChecked?.[name]||0}/${candidates}; только известные версии.`}`);}}
const reason=e=>/^Source HTTP \d{3}$/.test(e?.message)?e.message:'Ошибка сети или формата ответа';
const array=(x,k)=>{if(!Array.isArray(x?.[k]))throw Error('schema');return x[k];};
export async function readJVault(pool,wallet,env){
  const signal=AbortSignal.timeout(45000);
  const provider=new ToncenterProvider({apiKey:env.TONCENTER_API_KEY,maxConcurrent:1,rps:1,retry:{maxAttempts:2,respectRetryAfter:false}});
  const client=new JVault({provider});const chain=await client.getPool(pool.address,{signal});const jetton=chain.lockJetton;
  return (await client.getPositions(pool.address,wallet,{signal})).filter(p=>pos(p.total)||p.pendingRewards.some(r=>pos(r.amount))).map(p=>({id:p.stakeWalletAddress,platform:'JVault',pool:pool.address,poolName:pool.name,kind:'staking',label:jetton.symbol||pool.name,amount:units(p.total,jetton.decimals),status:pos(p.matured)?'matured':'position',contract:p.stakeWalletAddress,source:'JVault staking-v2 SDK',note:`Созрело: ${units(p.matured,jetton.decimals)}; награды: ${p.pendingRewards.filter(r=>pos(r.amount)).map(r=>`${units(r.amount,r.jetton?.decimals)} ${r.jetton?.symbol||'?'}`).join(', ')||'—'}`}));
}
export function matchPools(directory,held){const addresses=new Set(held);return directory.filter(p=>p.receipts.some(a=>addresses.has(a))).map(({address,name})=>({address,name}));}
export function finishEarly(s,why){if(s.services){for(const id of s.services){const name=serviceById(id).name;if(!s.coverage.some(c=>serviceId(c.name)===id))cover(s,name,'partial',`Не завершено: ${why}.`);}s.phase='done';s.stopReason=why;s.checkedAt=new Date().toISOString();s.seq++;return s;}for(const name of (s.mode==='lending-1'?lendingProtocols:liquidTest(s)?protocolsFor(s.mode):s.mode==='marketplaces'?['NFT','MarketApp sales','Fragment auctions']:['NFT','DeFi','JVault v2','STON.fi LP','DeDust LP','STON.fi farms','DeDust deposits','JVault legacy','Ton Raffles','MarketApp sales','Fragment auctions',...liquidProtocols,...lendingProtocols]))if(!s.coverage.some(c=>c.name===name))cover(s,name,'partial',`Не завершено: ${why}.`);for(const name of (testOnly(s)?[]:pending))if(!s.coverage.some(c=>c.name===name))cover(s,name,'pending','Будет подключено отдельным адаптером.');s.phase='done';s.stopReason=why;s.checkedAt=new Date().toISOString();s.seq++;return s;}
export function progressText(s,now=Date.now()){const labels={'lending-balances':'GiftCredit / Affluent — доли','coffin':'Coffin.Meme — персональный контракт','lst-balances':'Ликвидный стейкинг — балансы','lst-nfts':'Квитанции стейкинга — NFT','payout-check':`Квитанции ${s.payoutIndex||0}/${Math.min(s.payoutNfts?.length||0,24)}`,resolve:'Определение адреса',nft:`NFT — просмотрено ${s.offset}`,defi:'EVAA / DeFi',jettons:'Токены кошелька',dex:`STON.fi / DeDust — ${s.dexOffset||0}/${s.balances?.length||0}`,farm:'STON.fi — фарминг',deposits:`DeDust — депозиты ${s.depositIndex||0}/${Math.min(s.depositPools?.length||0,8)}`,legacy:'JVault — старые NFT', 'raffles-index':'Ton Raffles — индекс владельцев','raffles-token':`Ton Raffles — токены ${s.rafflesOffset||0}/${s.rafflesTokens?.length||0}`,'raffles-lock':`Ton Raffles — контракты ${s.rafflesLockIndex||0}/${s.rafflesCandidates?.length||0}`,'market-index':'Fragment — подготовка','market-check':'Fragment — подготовка','fragment-check':`Fragment — NFT ${s.fragmentIndex||0}/${Math.min(s.fragmentNfts?.length||0,24)}`, 'jvault-directory':`Каталог JVault — ${s.offset}`, 'jvault-pool':`JVault — ${s.poolIndex}/${Math.min(s.pools.length,24)} пулов`,done:'Завершено'};return `🔎 TON Scout${s.mode==='lending-1'?' · Тест Coffin.Meme / GiftCredit / Affluent':s.mode==='liquid-staking-2'?' · Тест KTON / Whales Liquid / MyTonWallet Staked':s.mode==='liquid-staking'?' · Тест Tonstakers / Bemo / Hipo':s.mode==='marketplaces'?' · Тест MarketApp / Fragment':''}\n${labels[s.phase]||'Подготовка отчёта'}\nНайдено позиций: ${s.positions.filter(p=>p.status!=='debt'&&p.status!=='rental_access').length}\nПрошло: ${Math.max(0,Math.floor((now-s.startedAt)/1000))} сек.`;}
// Token names are never proof of a DEX LP. Match a recognized contract interface
// returned by TonAPI to the actual nonzero jetton master balance.
export function dexPositions(balances,accounts){const byAddress=new Map(accounts.map(a=>[raw(a.address),a]));return balances.flatMap(b=>{if(!pos(b.balance))return [];const a=byAddress.get(raw(b.address));if(!a||a.status!=='active'||!a.interfaces?.includes('jetton_master'))return [];const isDeDust=a.interfaces.includes('dedust_pool'),isSton=a.interfaces.some(i=>/^stonfi_pool(?:_v[12](?:_[a-z0-9_]+)?)?$/.test(i));if(isDeDust===isSton)return [];const platform=isDeDust?'DeDust':'STON.fi';return [{id:`lp:${raw(b.address)}`,platform,kind:'lp',label:b.symbol||'LP',amount:units(b.balance,b.decimals),status:'position',contract:raw(b.address),source:'TonAPI jetton balance + pool interface',note:'LP-токены в кошельке; не стоимость активов пула. Фарминг и незавершённые депозиты отдельно.'}];});}
// One page or pool per stage; advanceBatch groups at most three light stages.
export async function advance(s,{get,jvaultPool,getDirectory,saveDirectory,getAccounts,depositPool,legacyReader,rafflesTokens,rafflesReader,fragmentReader,payoutReader,coffinReader}){
  // Skip whole adapters before making requests. Shared NFT/jetton prerequisites run once.
  const next={nft:'defi',defi:'jettons',jettons:'jvault-directory','jvault-directory':'jvault-pool','jvault-pool':'dex',dex:'farm',farm:'deposits',deposits:'legacy',legacy:'raffles-index','raffles-index':'market-index','raffles-token':'market-index','raffles-lock':'market-index','market-index':'fragment-check','market-check':'fragment-check','fragment-check':'payout-check','payout-check':'coffin',coffin:'finish'};
  while(s.services&&!needsStage(s,s.phase)){s.phase=next[s.phase]||'finish';s.offset=0;s.dexOffset??=0;s.depositIndex??=0;s.legacyIndex??=0;s.fragmentIndex??=0;s.payoutIndex??=0;}
  if(s.phase==='resolve'){s.wallet=await resolve(s.input,get);s.phase=s.mode==='lending-1'?'lending-balances':liquidTest(s)?'lst-balances':'nft';}
  else if(s.phase==='lending-balances'){
    try{const page=array(await get(`${TON}/accounts/${s.wallet}/jettons?limit=100&offset=${s.offset}`),'balances');append(s,lendingReceipts(page));s.offset+=page.length;if(page.length<100||s.offset>=2000){s.lendingBalanceComplete=page.length<100;s.phase='coffin';}}
    catch(e){s.lendingBalanceError=reason(e);s.phase='coffin';}
  }else if(s.phase==='coffin'){
    try{if(coffinReader){const found=await coffinReader(s.wallet);s.positions=s.positions.filter(p=>!(/coffin/i.test(p.platform)&&p.source==='TonAPI DeFi assets'));append(s,found);s.coffinChecked=true;}}catch(e){s.coffinError=reason(e);}s.phase='finish';
  }else if(s.phase==='lst-balances'){
    try{const page=array(await get(`${TON}/accounts/${s.wallet}/jettons?limit=100&offset=${s.offset}`),'balances');append(s,liquidPositions(page,s.mode));s.offset+=page.length;if(page.length<100||s.offset>=2000){s.lstBalanceComplete=page.length<100;s.offset=0;s.phase=s.mode==='liquid-staking-2'?'finish':'lst-nfts';}}
    catch(e){s.lstBalanceError=reason(e);s.offset=0;s.phase=s.mode==='liquid-staking-2'?'finish':'lst-nfts';}
  }else if(s.phase==='lst-nfts'){
    try{const page=array(await get(`${TON}/accounts/${s.wallet}/nfts?limit=100&offset=${s.offset}`),'nft_items');for(const n of page)addPayout(s,n);s.offset+=page.length;if(page.length<100||s.offset>=2000){if(page.length===100)s.lstNftError='Лимит NFT';s.phase='payout-check';s.payoutIndex=0;}}
    catch(e){s.lstNftError=reason(e);s.phase='payout-check';s.payoutIndex=0;}
  }else if(s.phase==='payout-check'){
    const candidates=s.payoutNfts||[];if(s.payoutIndex<Math.min(candidates.length,24)&&payoutReader){const n=candidates[s.payoutIndex++];s.payoutChecked??={};s.payoutChecked[n.platform]=(s.payoutChecked[n.platform]||0)+1;try{const p=await payoutReader(n,s.wallet);if(p)append(s,[p]);}catch{s.payoutErrors??={};s.payoutErrors[n.platform]=true;}}
    else{s.phase=!testOnly(s)&&coffinReader?'coffin':'finish';}
  }else if(s.phase==='nft'){
    try{const size=s.mode==='marketplaces'||s.services?100:20;const a=array(await get(`${TON}/accounts/${s.wallet}/nfts?indirect_ownership=true&limit=${size}&offset=${s.offset}`),'nft_items');const found=nftPositions(a,s.wallet);append(s,s.mode==='marketplaces'?found.filter(p=>p.kind==='listing'&&/^(marketapp|fragment)\b/i.test(p.platform)):found);s.ownedNfts??=[];s.legacyCandidates??=[];for(const n of a)if(n.owner?.address&&raw(n.owner.address)===s.wallet){s.ownedNfts.push(n.address);if(!testOnly(s))addPayout(s,n);if(selected(s,'fragment')&&fragmentCandidate(n)){s.fragmentNfts??=[];if(!s.fragmentNfts.some(x=>x.address===n.address))s.fragmentNfts.push({address:n.address,label:n.metadata?.name});}const version=legacyHashes[n.code_hash];if(selected(s,'jvault')&&version&&n.collection?.address&&!s.legacyCandidates.some(c=>c.address===n.address))s.legacyCandidates.push({address:n.address,collection:n.collection.address,version});}s.offset+=a.length;
      if(a.length<size||s.offset>=2000){if(!testOnly(s)&&a.length===size)s.lstNftError='Лимит NFT';cover(s,'NFT','partial',`Прочитано ${s.offset} NFT. ${a.length<size?'Все страницы TonAPI.':'Достигнут предел 2000.'} Только распознанное косвенное владение; MarketApp и Fragment продажи по данным TonAPI.`);cover(s,'MarketApp sales','partial','Продажи, распознанные TonAPI; платный каталог MarketApp не используется.');s.phase=s.mode==='marketplaces'?'market-index':'defi';}}
    catch(e){if(!testOnly(s))s.lstNftError=reason(e);cover(s,'NFT','error',`${reason(e)}; сохранены результаты первых ${s.offset} NFT.`);cover(s,'MarketApp sales','error',reason(e));s.phase=s.mode==='marketplaces'?'market-index':'defi';}
  }else if(s.phase==='defi'){
    try{append(s,defiPositions(await get(`${TON}/accounts/${s.wallet}/defi/assets`)));cover(s,'DeFi','partial','Позиции, распознанные TonAPI; долги отдельно.');}catch(e){cover(s,'DeFi','error',reason(e));}s.offset=0;s.phase='jettons';
  }else if(s.phase==='jettons'){
    try{if(!s.balances){s.offset=0;s.balances=[];}const a=array(await get(`${TON}/accounts/${s.wallet}/jettons?limit=50&offset=${s.offset}`),'balances');const prev=new Set(s.balances.map(b=>b.address));for(const b of a.filter(b=>pos(b.balance)||/\bLP\b|dedust/i.test(`${b.jetton.name||''} ${b.jetton.symbol||''}`))){const address=raw(b.jetton.address);if(!prev.has(address)){s.balances.push({address,balance:String(b.balance),symbol:String(b.jetton.symbol||'LP').slice(0,80),decimals:b.jetton.decimals});prev.add(address);}}s.offset+=a.length;if(a.length<50||s.offset>=2000){s.jettonsComplete=a.length<50;s.lstBalanceComplete=s.jettonsComplete;append(s,liquidPositions(s.balances));s.lendingBalanceComplete=s.jettonsComplete;append(s,lendingReceipts(s.balances));s.held=s.balances.filter(b=>pos(b.balance)).map(b=>b.address);s.offset=0;s.phase='jvault-directory';const cached=selected(s,'jvault')?await getDirectory?.().catch(()=>null):null;if(cached){s.pools=matchPools(cached,s.held);s.directoryComplete=true;s.phase='jvault-pool';}}}
    catch(e){s.lstBalanceError=reason(e);s.lendingBalanceError=reason(e);cover(s,'JVault v2','error',`Не удалось получить receipt-токены: ${reason(e)}`);for(const name of ['STON.fi LP','DeDust LP'])cover(s,name,'error',`Ошибка чтения балансов: ${reason(e)}`);s.phase=s.services?'farm':'finish';}
  }else if(s.phase==='jvault-directory'){
    try{if(!s.directory&&s.offset>0){s.offset=0;s.pools=[];}const a=array(await get(`https://jvault.xyz/api/v1/staking/pools?limit=10&offset=${s.offset}&include_unlisted=true`),'pools');s.directory??=[];for(const p of a){const entry={address:p.address,name:p.name,receipts:(p.lock_periods||[]).filter(l=>l.st_jetton_minter).map(l=>raw(l.st_jetton_minter))};if(!s.directory.some(x=>x.address===entry.address))s.directory.push(entry);}s.pools=matchPools(s.directory,s.held);s.offset+=a.length;
      if(a.length<10||s.offset>=2000){s.directoryComplete=a.length<10;s.phase='jvault-pool';if(s.directoryComplete&&saveDirectory)await saveDirectory(s.directory).catch(()=>{});delete s.directory;}}
    catch(e){s.directoryError=reason(e);s.phase='jvault-pool';}
  }else if(s.phase==='jvault-pool'){
    if(s.poolIndex<Math.min(s.pools.length,24)){const p=s.pools[s.poolIndex++];try{append(s,await jvaultPool(p,s.wallet));}catch(e){s.failures++;s.jvaultError=reason(e);}}
    else{cover(s,'JVault v2',s.failures||s.directoryError?'error':'partial',`Проверено ${s.poolIndex} из ${s.pools.length} найденных пулов по receipt; ошибок ${s.failures}. ${s.directoryError||s.jvaultError||''} ${s.directoryComplete?'':'Каталог прочитан не полностью.'} Без receipt и legacy не покрыты.`);s.phase='dex';s.dexOffset=0;}
  }else if(s.phase==='dex'){
    const balances=s.balances||[];const part=balances.slice(s.dexOffset||0,(s.dexOffset||0)+20);
    if(part.length&&getAccounts){try{const accounts=await getAccounts(part.map(b=>b.address));append(s,dexPositions(part,accounts));s.depositPools??=[];for(const a of accounts)if(a.status==='active'&&a.interfaces?.includes('dedust_pool')&&a.interfaces?.includes('jetton_master')&&!s.depositPools.includes(raw(a.address)))s.depositPools.push(raw(a.address));const returned=new Set(accounts.map(a=>raw(a.address)));if(part.some(b=>!returned.has(b.address)))s.dexIncomplete=true;}catch(e){s.dexError=reason(e);}s.dexOffset=(s.dexOffset||0)+part.length;}
    else{for(const name of ['STON.fi LP','DeDust LP'])cover(s,name,s.dexError?'error':'partial',`Проверено ${s.dexOffset||0} мастер-контрактов (включая исторические LP-кандидаты). ${s.dexError||''} ${s.dexIncomplete||!s.jettonsComplete?'Охват неполный.':''} Только положительные LP в кошельке.`);s.phase='farm';}
  }else if(s.phase==='farm'){
    try{const r=farmPositions(await get(`https://api.ston.fi/v1/wallets/${s.wallet}/farms`),s.ownedNfts||[]);append(s,r.positions);cover(s,'STON.fi farms','partial',`Подтверждено NFT: ${r.positions.length}. Не подтверждено по текущему NFT-списку: ${r.unmatched}.`);}catch(e){cover(s,'STON.fi farms','error',reason(e));}s.phase='deposits';s.depositIndex=0;
  }else if(s.phase==='deposits'){
    const pools=s.depositPools||[];if(s.depositIndex<Math.min(pools.length,8)&&depositPool){const p=pools[s.depositIndex++];try{append(s,await depositPool(p,s.wallet));}catch(e){s.depositErrors=(s.depositErrors||0)+1;}}
    else{cover(s,'DeDust deposits',s.depositErrors?'error':'partial',`Проверено ${s.depositIndex||0}/${pools.length} пулов, ошибки: ${s.depositErrors||0}. Только пулы из балансов/исторических LP-кандидатов; депозиты до первого выпуска LP могут отсутствовать.`);s.phase='legacy';s.legacyIndex=0;}
  }else if(s.phase==='legacy'){
    const candidates=s.legacyCandidates||[];if(s.legacyIndex<Math.min(candidates.length,12)&&legacyReader){const p=candidates[s.legacyIndex++];try{append(s,await legacyReader(p,s.wallet));}catch(e){s.legacyErrors=(s.legacyErrors||0)+1;}}
    else{cover(s,'JVault legacy',s.legacyErrors?'error':'partial',`Проверено ${s.legacyIndex||0}/${candidates.length} NFT по двум исходным code hash; другие версии не распознаны. Ошибки: ${s.legacyErrors||0}.`);s.phase='raffles-index';}
  }else if(s.phase==='raffles-index'){
    try{const r=await rafflesTokens(s.wallet);s.rafflesTokens=r.tokens;s.rafflesAge=r.age;s.rafflesOffset=0;s.rafflesCandidates=[];s.phase='raffles-token';}catch(e){cover(s,'Ton Raffles','error','Индекс владельцев недоступен; требуется обновление каталога.');s.phase='market-index';}
  }else if(s.phase==='raffles-token'){
    if(s.rafflesOffset<Math.min(s.rafflesTokens.length,24)){const token=s.rafflesTokens[s.rafflesOffset++];try{const data=await get(`https://api.tonraffles.app/api/v2/lock/${Address.parse(token).toString()}`);for(const c of selectLocks(data,s.wallet,token))if(!s.rafflesCandidates.some(x=>x.address===c.address))s.rafflesCandidates.push(c);}catch(e){s.rafflesErrors=(s.rafflesErrors||0)+1;}}
    else{s.rafflesLockIndex=0;s.phase='raffles-lock';}
  }else if(s.phase==='raffles-lock'){
    if(s.rafflesLockIndex<Math.min(s.rafflesCandidates.length,16)){const c=s.rafflesCandidates[s.rafflesLockIndex++];try{append(s,await rafflesReader(c,s.wallet));}catch(e){s.rafflesErrors=(s.rafflesErrors||0)+1;}}
    else{cover(s,'Ton Raffles',s.rafflesErrors?'error':'partial',`Проверено ${s.rafflesLockIndex}/${s.rafflesCandidates.length} lock v2 по ${s.rafflesOffset}/${s.rafflesTokens.length} токенам; ошибки ${s.rafflesErrors||0}. Каталог: ${Math.round(s.rafflesAge/3600000)} ч. назад. Иные версии не покрыты.`);s.phase='market-index';}
  }else if(s.phase==='market-index'||s.phase==='market-check'){
    s.fragmentNfts??=[];s.fragmentIndex=0;s.phase='fragment-check';
  }else if(s.phase==='fragment-check'){
    const candidates=s.fragmentNfts||[];
    if(s.fragmentIndex<Math.min(candidates.length,24)&&fragmentReader){const n=candidates[s.fragmentIndex++];try{const p=await fragmentReader(n,s.wallet);if(p)append(s,[p]);}catch{s.fragmentErrors=(s.fragmentErrors||0)+1;}}
    else{cover(s,'Fragment auctions',s.fragmentErrors?'error':'partial',`Проверено ${s.fragmentIndex||0}/${candidates.length} NFT; ошибок ${s.fragmentErrors||0}. Только известные TeleMint username/number контракты.`);s.phase=!testOnly(s)&&(s.payoutNfts||[]).length?'payout-check':!testOnly(s)&&coffinReader?'coffin':'finish';s.payoutIndex=0;}
  }
  if(s.phase==='finish'){if(s.mode==='lending-1'||!testOnly(s))lendingCoverage(s);if(liquidTest(s)||!testOnly(s))liquidCoverage(s);for(const name of (testOnly(s)?[]:pending))cover(s,name,'pending','Будет подключено отдельным адаптером.');s.phase='done';s.checkedAt=new Date().toISOString();}
  s.seq++;return s;
}

