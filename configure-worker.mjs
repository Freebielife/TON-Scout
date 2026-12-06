import {readFile,writeFile} from 'node:fs/promises';
const id=process.env.CF_D1_DATABASE_ID;
if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id||''))throw Error('Set CF_D1_DATABASE_ID');
const cfg=JSON.parse(await readFile('wrangler.template.json','utf8'));cfg.d1_databases[0].database_id=id;
await writeFile('wrangler.json',JSON.stringify(cfg,null,2)+'\n');
