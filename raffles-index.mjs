import {readFile,writeFile} from 'node:fs/promises';
import {raw} from './scout.mjs';
export function buildIndex(data,generation=Date.now()){
  if(!Array.isArray(data)||!data.length||!Number.isSafeInteger(generation)||generation<0)throw Error('Invalid directory');
  const entries=new Set();for(const row of data){const token=raw(row.token.address);if(!Array.isArray(row.owners))throw Error('Missing owner directory');for(const owner of row.owners)entries.add(`${raw(owner)}|${token}`);}
  if(!entries.size)throw Error('Empty directory');const rows=[...entries];const statements=[];for(let i=0;i<rows.length;i+=100){const values=rows.slice(i,i+100).map(v=>{const [owner,token]=v.split('|');return `('${owner}','${token}',${generation})`;});statements.push(`INSERT OR IGNORE INTO raffles_index(owner,token,generation) VALUES ${values.join(',')};`);}
  statements.push(`INSERT INTO raffles_index_meta(id,generation) VALUES (1,${generation}) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation;`,`DELETE FROM raffles_index WHERE generation<>${generation};`);return {sql:statements.join('\n'),count:rows.length};
}
// The old generation remains the active row namespace. Freshness is independent of it.
export function buildDelta(data,previous,now=Date.now()){
  if(!Number.isSafeInteger(now)||now<0||!Array.isArray(previous)||previous.length!==3||previous.some(p=>p.success!==true||!Array.isArray(p.results)))throw Error('Invalid D1 snapshot');
  const meta=previous[0].results,counts=previous[1].results,rows=previous[2].results;
  if(meta.length===0&&rows.length===0&&counts[0]?.count===0)return buildIndex(data,now);
  if(meta.length!==1||!Number.isSafeInteger(meta[0].generation)||meta[0].generation<0||counts.length!==1||counts[0].count!==rows.length)throw Error('Incomplete D1 snapshot');
  const generation=meta[0].generation;
  if(!Array.isArray(data)||!data.length)throw Error('Invalid directory');
  const incoming=new Set();for(const r of data){const token=raw(r.token.address);if(!Array.isArray(r.owners))throw Error('Missing owner directory');for(const owner of r.owners)incoming.add(`${raw(owner)}|${token}`);}
  const existing=new Set(rows.map(r=>`${raw(r.owner)}|${raw(r.token)}`));if(existing.size!==rows.length)throw Error('Duplicate D1 snapshot');
  if(!incoming.size||incoming.size<existing.size*0.8)throw Error('Unexpected directory shrink; retaining previous index');
  const added=[...incoming].filter(x=>!existing.has(x)),removed=[...existing].filter(x=>!incoming.has(x));
  if(added.length+removed.length>5000)throw Error('Delta exceeds safety limit; retaining previous index');
  const sql=[];for(let i=0;i<added.length;i+=100){const values=added.slice(i,i+100).map(v=>{const [owner,token]=v.split('|');return `('${owner}','${token}',${generation})`;});sql.push(`INSERT OR IGNORE INTO raffles_index(owner,token,generation) VALUES ${values.join(',')};`);}
  for(let i=0;i<removed.length;i+=100){const values=removed.slice(i,i+100).map(v=>{const [owner,token]=v.split('|');return `('${owner}','${token}')`;});sql.push(`DELETE FROM raffles_index WHERE generation=${generation} AND (owner,token) IN (VALUES ${values.join(',')});`);}
  sql.push(`INSERT INTO source_cache(name,data,updated_at) VALUES ('raffles-index-freshness','{}',${now}) ON CONFLICT(name) DO UPDATE SET updated_at=excluded.updated_at;`);
  return {sql:sql.join('\n'),count:incoming.size,added:added.length,removed:removed.length};
}
if(process.argv[1]&&process.argv[1].endsWith('raffles-index.mjs')){const r=await fetch('https://api.tonraffles.app/api/v2/lock',{signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(`Raffles HTTP ${r.status}`);const data=await r.json();const index=process.argv[2]==='--delta'?buildDelta(data,JSON.parse(await readFile(process.argv[3],'utf8'))):buildIndex(data);await writeFile('raffles-index.generated.sql',index.sql);console.log(`Indexed ${index.count} public owner/token pairs${index.added===undefined?'':`; added ${index.added}, removed ${index.removed}`}`);}
