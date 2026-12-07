import {Address,Cell,Dictionary,beginCell,contractAddress} from '@ton/core';
import {createHash} from 'node:crypto';
import {raw,units} from './scout.mjs';

export const lendingProtocols=['Coffin.Meme','GiftCredit','Affluent'];
// Production GTC LP masters (same admin and protocol-hosted metadata), excluding alfa stands.
// Affluent official /v2/api/strategyvaults and /v2/api/sharevaults catalogue.
const receipts=new Map([
 ['0:0dcff7725db8ea697ee4871cf9a2cd07160f7e356a30ee9dc93280af0be95c17','GiftCredit','GRAM pool · TON-GLP',9],
 ['0:32f486c02c3018ebf2f4c30d1d8cd6e919269d01ee8c79cc23bd26ea75fa433d','GiftCredit','USDT pool · USD₮-GLP',6],
 ['EQDtxQqkgIRQQR5hWlrQxiJMtLwjR3rEYNUBbEcvPDwCs1Ng','Affluent','affTONm',8],
 ['EQBzSItiC1vpDUEftDeWDyjgMutf6CIzme16gzn9iNlolpcY','Affluent','affUSDTm',8],
 ['EQDXmtbt1-WSP00tSh6N6FH-4lX7LbnrjORClmtmuZqg4Ymm','Affluent','affETHENAm',8],
 ['EQBowXTtxDTSMEJbrIIcYzIvSXZ9V5HW2Oo2iSW0chUzod3d','Affluent','affGOLDm',8],
 ['EQD3F7Ex_uxBjxEub8FgeDoYYUSIbAUVyehCb_JSiCVL369T','Affluent','affUSDe',8],
 ['EQBjpfG5fzFESWJb6K5EdjvY_yhFa6fxhcwkVff0jlK1za82','Affluent','affSENTORA',8],
 ['EQD5O4qzJmVwuKDIfDcuM6HI7fUf1AOolgF2oiPGyqr_WZsp','Affluent','affSENTORAent',8],
 ['EQAGtgnr1G0XDilGURcOB3pUhl-Lo__J-TaJP0K4ey8cuSaW','Affluent','USDT Lending Vault · VAULT7',6],
 ['EQADQ6JcK0NMuNM5uwCcS9bjcn2RTvcxYIZjNlhIhywUrfBN','Affluent','TON Lending Vault · VAULT6',9],
 ['EQAc65JgiTwcoC3M1VYnQcM2Ivq4DTWOtyY2k2EaBuXsKRAZ','Affluent','affUSDTlv',6]
].map(([a,...v])=>[raw(a),v]));
export function lendingReceipts(balances){return balances.flatMap(b=>{const address=raw(b.jetton?.address||b.address),r=receipts.get(address);if(!r||BigInt(b.balance)<=0n)return [];return [{id:`vault:${address}`,platform:r[0],kind:'vault_share',label:r[1],amount:units(b.balance,r[2]),status:'position',contract:address,source:'TonAPI balance + pinned production receipt master',note:'Количество долей пула/хранилища, не сумма базового актива к выводу.'}];});}

// Coffin public web client: coffin-v1-mainnet uses EVAA platform state-init and v6 user storage.
const COFFIN=raw('EQBozwKVDya9IL3Kw4mR5AQph4yo15EuMdyX8nLljeaUxrpM');
const MASTER_HASH='439f3d421356a1fcbdce2e3ff3d6eb9dd23e7fda7930b7daa72515dc05638881';
const BLANK_BOC=('te6cckEBDgEA/QABFP8A9KQT9LzyyAsBAgLIAgsCAUgDCgIBxwQJAgEgBQgCASAGBwC50Q6GmB/SAYQLB/gTjYCXl5dqJofSApEWOC+XD9kXgImRA3Ta+Bthn9IBgseIO4cBmBaEEAYnkQ66VgAXl6amumEP2CAOh2j3ap9qoAzCoyqCkoeICb7y8YifiDu8AAv3wUfSIYQAMbjhACGRlgqgC54soAf0BCeW0iXoAZID9gEAE6D9AHoCaQCqkEAAB6DdsMYCA590DA0AUdOGQsZ4tk5EAHgOWPwQgC+vB/gOWfqAHniwlmZMAgeAZ8B8EAYnp5eEAB/y+CdqJofSAY/SAYAPiDuE6pbTiA==');
let blankCode,assets;
const assetLabels=()=>assets??=new Map(['USDT','RAFF','ANON','HYDRA','GRAM','DUREV','PEPE','TCAT','TON','BOLGUR','KINGY','FWT','TONNEL','MEM'].map(s=>[BigInt('0x'+createHash('sha256').update(s).digest('hex')),s]));
const SCALE=1000000000000n;
export function coffinUserAddress(wallet){return contractAddress(0,{code:(blankCode??=Cell.fromBase64(BLANK_BOC)),data:beginCell().storeAddress(Address.parse(COFFIN)).storeAddress(Address.parse(wallet)).storeUint(0,8).storeBit(0).endCell()}).toRawString();}
const cell=(hex)=>Cell.fromBoc(Buffer.from(hex,'hex'))[0];
const codeHash=a=>cell(a.code).hash().toString('hex');
const parseOnly=parse=>({parse,serialize(){throw Error('read only');}});
// Interest accrual follows the public client: linear projection since last stored update.
export function coffinAmounts(p,c,d,now){
 const supply=d.sr*d.sup/SCALE,borrow=d.br*d.bor/SCALE;
 const utilization=supply===0n?0n:borrow*SCALE/supply;
 const interest=utilization<=c.target?c.base+c.low*utilization/SCALE:c.base+c.low*c.target/SCALE+c.high*(utilization-c.target)/SCALE;
 const supplyInterest=(interest*utilization/SCALE)*(10000n-c.reserve)/10000n;
 const elapsed=BigInt(Math.max(0,now-d.last)),rate=p>0n?d.sr:d.br,rateInterest=p>0n?supplyInterest:interest;
 return (p>0n?p:-p)*(rate+rate*rateInterest*elapsed/SCALE)/SCALE;
}
export function decodeCoffin(master,user,wallet,now=Math.floor(Date.now()/1000)){
 if(raw(master.address)!==COFFIN||master.status!=='active'||codeHash(master)!==MASTER_HASH)throw Error('Unknown Coffin master');
 if(raw(user.address)!==coffinUserAddress(wallet)||user.status!=='active')throw Error('Unknown Coffin user');
 const root=cell(master.data).beginParse();if(root.loadRef().beginParse().loadStringTail()!=='coffin-v1-mainnet')throw Error('Unknown Coffin storage');
 const upgrade=root.loadRef().beginParse();upgrade.loadCoins();const version=upgrade.loadCoins();upgrade.loadUint(32);upgrade.loadUintBig(64);upgrade.loadUintBig(64);const userHash=upgrade.loadRef().hash().toString('hex');if(codeHash(user)!==userHash)throw Error('Unknown Coffin user code');
 const cfg=root.loadRef().beginParse();const configs=cfg.loadDict(Dictionary.Keys.BigUint(256),parseOnly(s=>{s.loadUintBig(256);const decimals=s.loadUint(8),x=s.loadRef().beginParse();x.skip(48);const base=x.loadUintBig(64),low=x.loadUintBig(64),high=x.loadUintBig(64);x.skip(128);const target=x.loadUintBig(64);x.skip(192);const reserve=x.loadUintBig(16);return {decimals,base,low,high,target,reserve};}));
 const rates=root.loadDict(Dictionary.Keys.BigUint(256),parseOnly(s=>({sr:s.loadUintBig(64),br:s.loadUintBig(64),sup:s.loadIntBig(64),bor:s.loadIntBig(64),last:s.loadUint(32)})));
 const u=cell(user.data).beginParse();if(u.loadCoins()!==version||u.loadAddress().toRawString()!==COFFIN||u.loadAddress().toRawString()!==wallet)throw Error('Coffin owner or version mismatch');
 const principals=u.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.BigInt(64));const state=u.loadIntBig(64);if(state!==0n)throw Error('Coffin transaction pending');
 const found=[];for(const [id,p] of principals){if(p===0n)continue;const c=configs.get(id),d=rates.get(id);if(!c||!d)throw Error('Coffin missing asset data');const amount=coffinAmounts(p,c,d,now);if(!amount)continue;found.push({id:`coffin:${id.toString(16)}`,platform:'Coffin.Meme',kind:p>0n?'lending_supply':'lending_borrow',label:assetLabels().get(id)||`Asset ${id.toString(16).slice(0,12)}`,amount:units(amount,c.decimals),status:p>0n?'position':'debt',contract:user.address,source:'Coffin on-chain user principals and master rates',note:'Оценка по текущему расчёту процентов; доступность вывода не проверена.'});}return found;
}
export async function inspectCoffin(wallet,get){const a=coffinUserAddress(wallet),info=await get(`https://tonapi.io/v2/accounts/${a}`);if(raw(info.address)!==a)throw Error('Coffin user mismatch');if(['nonexist','uninit'].includes(info.status))return [];if(info.status!=='active')throw Error('Coffin user unavailable');const user=await get(`https://tonapi.io/v2/blockchain/accounts/${a}`),master=await get(`https://tonapi.io/v2/blockchain/accounts/${COFFIN}`);return decodeCoffin(master,user,wallet);}
