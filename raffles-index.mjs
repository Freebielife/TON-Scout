import {writeFile} from 'node:fs/promises';
import {raw} from './scout.mjs';
export function buildIndex(data,generation=Date.now()){
  if(!Array.isArray(data)||!data.length||!Number.isSafeInteger(generation)||generation<0)throw Error('Invalid directory');
  const entries=new Set();for(const row of data){const token=raw(row.token.address);if(!Array.isArray(row.owners))throw Error('Missing owner directory');for(const owner of row.owners)entries.add(`${raw(owner)}|${token}`);}
  if(!entries.size)throw Error('Empty directory');const rows=[...entries];const statements=[];for(let i=0;i<rows.length;i+=100){const values=rows.slice(i,i+100).map(v=>{const [owner,token]=v.split('|');return `('${owner}','${token}',${generation})`;});statements.push(`INSERT OR IGNORE INTO raffles_index(owner,token,generation) VALUES ${values.join(',')};`);}
  statements.push(`INSERT INTO raffles_index_meta(id,generation) VALUES (1,${generation}) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation;`,`DELETE FROM raffles_index WHERE generation<>${generation};`);return {sql:statements.join('\n'),count:rows.length};
}
if(process.argv[1]&&process.argv[1].endsWith('raffles-index.mjs')){const r=await fetch('https://api.tonraffles.app/api/v2/lock',{signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(`Raffles HTTP ${r.status}`);const index=buildIndex(await r.json());await writeFile('raffles-index.generated.sql',index.sql);console.log(`Indexed ${index.count} public owner/token pairs`);}
