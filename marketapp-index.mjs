import {writeFile} from 'node:fs/promises';
import {raw} from './scout.mjs';
const BASE='https://api.marketapp.org/v1/rent/';
const categories=['gifts','usernames','numbers'];
export function marketIndex(entries,generation,complete){if(!Number.isSafeInteger(generation)||generation<0)throw Error('Invalid generation');const rows=new Set();for(const e of entries)rows.add(`${raw(e.owner)}|${raw(e.nft)}`);const sql=[];const items=[...rows];for(let i=0;i<items.length;i+=100){const values=items.slice(i,i+100).map(x=>{const [a,b]=x.split('|');return `('${a}','${b}',${generation})`;});sql.push(`INSERT OR IGNORE INTO market_index(owner,nft,generation) VALUES ${values.join(',')};`);}sql.push(`INSERT INTO market_index_meta(id,generation,complete) VALUES (1,${generation},${complete?1:0}) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation,complete=excluded.complete;`,`DELETE FROM market_index WHERE generation<>${generation};`);return {sql:sql.join('\n'),count:items.length};}
export async function collectMarket(get){const entries=[];let complete=true;for(const category of categories){for(const history of [false,true]){let cursor=null,seen=new Set();const cap=history?10:30;for(let i=0;i<cap;i++){const url=new URL(BASE+category+(history?'/history/':'/'));url.searchParams.set('limit','100');if(!history&&category!=='numbers')url.searchParams.set('include_sellable','true');if(cursor)url.searchParams.set('cursor',cursor);const p=await get(url.href);if(!Array.isArray(p?.items))throw Error('Unexpected MarketApp page');for(const x of p.items){if(history){for(const owner of [x.src,x.dst])if(owner&&x.address)entries.push({owner,nft:x.address});}else if(x.owner&&x.nft_address)entries.push({owner:x.owner,nft:x.nft_address});}if(!p.cursor||!p.items.length)break;if(seen.has(p.cursor)){complete=false;break;}seen.add(p.cursor);cursor=p.cursor;if(i===cap-1)complete=false;}}}return {entries,complete};}
// One sequential request at a time; respect provider throttling and preserve the
// last published index if this refresh cannot finish within its time budget.
export function marketFetcher(key,{request=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,log=console.log,budgetMs=420000}={}){
  const deadline=now()+budgetMs;
  let nextRequest=0;
  async function wait(ms){if(now()+ms>=deadline)throw Error('MarketApp refresh time budget exhausted');if(ms>0)await sleep(ms);}
  return async url=>{
    for(let attempt=0;attempt<=4;attempt++){
      await wait(Math.max(0,nextRequest-now()));
      const r=await request(url,{headers:{Authorization:key,Accept:'application/json'},signal:AbortSignal.timeout(Math.min(15000,Math.max(1,deadline-now()))),redirect:'error'});
      nextRequest=now()+3000;
      if(r.ok)return r.json();
      if(r.status!==429||attempt===4)throw Error(`MarketApp HTTP ${r.status}`);
      const header=r.headers.get('Retry-After');
      const seconds=header!==null&&/^\d+$/.test(header.trim())?Number(header)*1000:NaN;
      const dateDelay=header===null?NaN:Date.parse(header)-now();
      const advertised=Number.isFinite(seconds)?seconds:Number.isFinite(dateDelay)?Math.max(0,dateDelay):0;
      const delay=Math.max(10000*2**attempt,advertised);
      log(`MarketApp HTTP 429: waiting ${Math.ceil(delay/1000)}s (retry ${attempt+1}/4)`);
      await wait(delay);
    }
  };
}
if(process.argv[1]?.endsWith('marketapp-index.mjs')){const key=process.env.MARKETAPP_API_KEY;if(!key)throw Error('MARKETAPP_API_KEY not configured');const result=await collectMarket(marketFetcher(key));const x=marketIndex(result.entries,Date.now(),result.complete);await writeFile('market-index.generated.sql',x.sql);console.log(`MarketApp public candidate pairs: ${x.count}. Bounded snapshot: ${!result.complete}`);}
