import {Cell} from '@ton/core';
import {raw,units} from './scout.mjs';

// Official protocol docs and ton-blockchain/abis; match master addresses, not tickers.
const masters=new Map([
 ['EQC98_qAmNEptUtPc7W6xdHh_ZHrBUFpw5Ft_IzNU20QAJav',['Tonstakers','tsTON']],
 ['EQCSxGZPHqa3TtnODgMan8CEM0jf6HpY-uon_NMeFgjKqkEY',['Bemo','bmGRAM']],
 ['EQDNhy-nxYFgUqzfUzImBEP67JqsyMIcyk2S5_RwNNEYku0k',['Bemo','stGRAM (legacy)']],
 ['EQDPdq8xjAhytYqfGSX8KcFWIReCufsB9Wdg0pLlYSO_h76w',['Hipo','hGRAM']],
 // KTON official media kit; Whales official liquid staking page;
 // MyTonWallet's STAKED_TON_SLUG and verified on-chain metadata.
 ['EQBuIhXNNkWf9AW9miNGNTSO_uFZ23ejfIWrieXge5f733mw',['KTON','KTON']],
 ['EQB0SoxuGDx5qjVt0P_bPICFeWdFLBmVopHhjgfs0q-wsTON',['Whales Liquid','wsTON']],
 ['EQCqC6EhRJ_tpWngKxL6dV0k6DSnRUrs9GSVkLbfdCqsj6TE',['MyTonWallet Staked','STAKED']]
].map(([a,v])=>[raw(a),v]));
export const liquidGroup1=['Tonstakers','Bemo','Hipo'];
export const liquidGroup2=['KTON','Whales Liquid','MyTonWallet Staked'];
export const liquidProtocols=[...liquidGroup1,...liquidGroup2];
export const protocolsFor=mode=>mode==='liquid-staking'?liquidGroup1:mode==='liquid-staking-2'?liquidGroup2:liquidProtocols;
export function liquidPositions(balances,mode='full'){const selected=protocolsFor(mode);return balances.flatMap(b=>{
 const address=raw(b.jetton?.address||b.address), entry=masters.get(address);
 if(!entry||!selected.includes(entry[0])||BigInt(b.balance)<=0n)return [];
 return [{id:`lst:${address}`,platform:entry[0],kind:'liquid_staking',label:entry[1],amount:units(b.balance,9),status:'position',contract:address,source:'TonAPI balance + known jetton master',note:'Ликвидный токен стейкинга на кошельке; количество LST, не эквивалент GRAM.'}];
});}

const TS_ITEM='6acd958dceb085713fd3f2657993d446c238fa01dcd3c550b8f6216c79f67032';
const HIPO_ITEM='9e2923274fd83860d5b9ad4bb34f2a6da3c93f0b25f0ae973abf27c6df359f8f';
const TS_COLLECTION='06174e58f067ca46c87fa65efe574ea0becb217cda36e351f4a979370d720ee2';
const HIPO_COLLECTION='9f1b492a4f05be6526d01cc3498b94961e1415e4c8ca196273fe389001da4ed6';
const TS_POOL=raw('EQCkWxfyhAkim3g2DjKQQg8T5P4g-Q1-K_jErGcDJZ4i-vqR');
const HIPO_TREASURY=raw('EQCLyZHP4Xe8fpchQz76O-_RmUhaVc_9BAoGyJrwJrcbz2eZ');
const HIPO_PARENT=raw('EQDPdq8xjAhytYqfGSX8KcFWIReCufsB9Wdg0pLlYSO_h76w');
const hash=a=>a.status==='active'&&a.code?Cell.fromBoc(Buffer.from(a.code,'hex'))[0].hash().toString('hex'):null;
const data=a=>Cell.fromBoc(Buffer.from(a.data,'hex'))[0].beginParse();
export function payoutCandidate(n,wallet){const h=n.code_hash;const known=[TS_ITEM,HIPO_ITEM].some(x=>h===x||h===Buffer.from(x,'hex').toString('base64'));return known&&n.owner?.address&&raw(n.owner.address)===wallet?{address:raw(n.address),collection:n.collection?.address,platform:h===TS_ITEM||h===Buffer.from(TS_ITEM,'hex').toString('base64')?'Tonstakers':'Hipo'}:null;}
export function decodePayout(a){const h=hash(a);if(h!==TS_ITEM&&h!==HIPO_ITEM)return null;const s=data(a);
 if(h===TS_ITEM){if(!s.loadBit())return null;const owner=s.loadAddress().toRawString(),collection=s.loadAddress().toRawString();s.loadUintBig(64);const amount=s.loadCoins();return {platform:'Tonstakers',owner,collection,amount};}
 s.loadUintBig(64);const collection=s.loadAddress().toRawString(),revoked=s.loadUint(32),parent=s.loadMaybeAddress()?.toRawString(),owner=s.loadMaybeAddress()?.toRawString(),unstake=s.loadBit(),amount=s.loadCoins();
 if(revoked||parent!==HIPO_PARENT||!owner)return null;return {platform:'Hipo',owner,collection,amount,unstake};
}
export async function inspectPayout(n,wallet,get){const a=await get(`https://tonapi.io/v2/blockchain/accounts/${n.address}`);if(raw(a.address)!==n.address)return null;const p=decodePayout(a);if(!p||p.owner!==wallet||p.amount<=0n||!n.collection||raw(n.collection)!==p.collection)return null;
 const c=await get(`https://tonapi.io/v2/blockchain/accounts/${p.collection}`);if(raw(c.address)!==p.collection)return null;const h=hash(c);if(p.platform==='Tonstakers'){if(h!==TS_COLLECTION)return null;const s=data(c);s.loadCoins();if(s.loadAddress().toRawString()!==TS_POOL)return null;}else{if(h!==HIPO_COLLECTION||data(c).loadAddress().toRawString()!==HIPO_TREASURY)return null;}
 return {id:n.address,platform:p.platform,kind:'staking_payout',label:p.platform==='Hipo'?(p.unstake?'Ожидает вывода':'Ожидает выпуска hGRAM'):'Квитанция выплаты',amount:units(p.amount,9),status:'position',contract:n.address,source:'Known payout NFT + collection contract',note:'Номинал квитанции; не гарантированная сумма GRAM к немедленному выводу.'};
}
