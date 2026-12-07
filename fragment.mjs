import {Cell} from '@ton/core';
import {raw,units} from './scout.mjs';

// ton-blockchain/abis: Telegram TeleMint username and number item contracts.
const known=new Map([
  ['a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca',raw('EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi')],
  ['5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4',raw('EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N')]
]);
export const fragmentCandidate=n=>n.collection?.address&&[...known.values()].includes(raw(n.collection.address));
export function decodeFragment(account){
  if(account.status!=='active'||!account.code||!account.data)return null;
  const collection=known.get(Cell.fromBoc(Buffer.from(account.code,'hex'))[0].hash().toString('hex'));
  if(!collection)return null;
  const root=Cell.fromBoc(Buffer.from(account.data,'hex'))[0].beginParse();
  const cfg=root.loadRef().beginParse();cfg.loadUintBig(256);if(cfg.loadAddress().toRawString()!==collection)return null;
  const state=root.loadMaybeRef()?.beginParse();if(!state)return null;
  const owner=state.loadMaybeAddress()?.toRawString();state.loadRef();const auction=state.loadMaybeRef()?.beginParse();if(!auction)return null;
  const bid=auction.loadRef().beginParse();bid.loadMaybeRef();const minBid=bid.loadCoins(),end=bid.loadUint(32);
  return {owner,minBid,end};
}
export function fragmentPosition(data,nft,wallet,now=Date.now()/1000){
  if(!data||data.owner!==wallet)return null;
  return {id:raw(nft.address),platform:'Fragment',kind:'listing',label:nft.label||'Telegram NFT',contract:raw(nft.address),status:'listed',source:'Telegram TeleMint code and auction storage',note:`${data.end>now?'Аукцион активен':'Срок аукциона истёк; проверить завершение'}; минимальная ставка ${units(data.minBid,9)} GRAM.`};
}
export async function inspectFragment(nft,wallet,get){
  const a=await get(`https://tonapi.io/v2/blockchain/accounts/${nft.address}`);if(raw(a.address)!==raw(nft.address))return null;
  return fragmentPosition(decodeFragment(a),nft,wallet);
}
