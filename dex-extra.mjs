import {Address,beginCell,TupleReader} from '@ton/core';
import {ToncenterProvider} from '@jvault/sdk';
import {raw,units} from './scout.mjs';
const positive=v=>BigInt(v??0)>0n;
const FACTORY='EQBfBWT7X2BHg9tXAxzhz2aKiNTU1tpt5NsiK0uSDW_YAJ67';
export function farmPositions(data,owned){if(!Array.isArray(data?.farm_list))throw Error('Invalid farm list');const own=new Set(owned);let unmatched=0;const positions=[];for(const f of data.farm_list){for(const n of f.nft_infos||[]){const id=raw(n.address);const rewards=(n.rewards||[]).filter(r=>positive(r.amount));const principal=n.status==='active'&&positive(n.staked_tokens);if(!principal&&!rewards.length&&!positive(n.nonclaimed_rewards))continue;if(!own.has(id)){unmatched++;continue;}positions.push({id,platform:'STON.fi Farming',kind:'farm',label:String(f.meta?.name||'Farm NFT').slice(0,100),amount:principal?`${n.staked_tokens} (raw LP)`:'',status:'position',contract:id,source:'STON.fi wallet farms + TonAPI NFT ownership',note:`Статус: ${n.status}; награды (raw): ${rewards.length?rewards.map(r=>`${r.amount} ${raw(r.address).slice(0,12)}…`).join(', '):`${n.nonclaimed_rewards||'0'}`}. Суммы в минимальных единицах.`});}}return {positions,unmatched};}
const slice=cell=>({type:'slice',cell});
const integer=value=>({type:'int',value:BigInt(value)});
export async function readDeposit(pool,wallet,env){const signal=AbortSignal.timeout(30000);const provider=new ToncenterProvider({apiKey:env.TONCENTER_API_KEY,maxConcurrent:1,rps:1,retry:{maxAttempts:2,respectRetryAfter:false}});return inspectDeposit(pool,wallet,provider,signal);}
export async function inspectDeposit(pool,wallet,provider,signal){
  const call=async(address,method,stack=[])=>new TupleReader((await provider.runGetMethod({address,method,stack},{signal})).stack);
  const cells=await call(pool,'get_assets');const assets=[cells.readCell(),cells.readCell()];const stable=(await call(pool,'is_stable')).readBigNumber()!==0n;const pair=[integer(stable?1:0),...assets.map(slice)];
  const expected=(await call(FACTORY,'get_pool_address',pair)).readAddress().toRawString();if(expected!==raw(pool))throw Error('Pool not verified by DeDust factory');
  const address=(await call(FACTORY,'get_liquidity_deposit_address',[slice(beginCell().storeAddress(Address.parse(wallet)).endCell()),...pair])).readAddress().toRawString();
  const state=await provider.getAccountState(address,{signal});if(state.status==='frozen')throw Error('Deposit frozen');if(state.status!=='active')return [];
  const owner=(await call(address,'get_owner_addr')).readAddress().toRawString();const factory=(await call(address,'get_factory_addr')).readAddress().toRawString();const actualPool=(await call(address,'get_pool_addr')).readAddress().toRawString();if(owner!==raw(wallet)||factory!==raw(FACTORY)||actualPool!==expected)throw Error('Deposit identity mismatch');
  const b=await call(address,'get_balances');const amounts=[b.readBigNumber(),b.readBigNumber()];if(!amounts.some(positive))return [];
  const labels=assets.map(c=>{const s=c.beginParse();const t=s.loadUint(4);if(t===0)return 'GRAM';if(t===1)return new Address(s.loadInt(8),s.loadBuffer(32)).toRawString();throw Error('Unsupported DeDust asset');});
  return [{id:`deposit:${address}`,platform:'DeDust Deposit',kind:'pending_deposit',label:'Незавершённый депозит',amount:'',status:'position',contract:address,source:'DeDust factory + on-chain owner/balances',note:amounts.map((v,i)=>labels[i]==='GRAM'?`${units(v,9)} GRAM`:`${v} raw (${labels[i].slice(0,16)}…)`).join('; ')}];
}
