import { scan } from './scout.mjs';
const input=process.argv[2];if(!input)throw Error('Usage: node cli.mjs 1613.ton');
console.log(JSON.stringify(await scan(input,{onProgress:c=>console.error(c.at(-1))}),null,2));
