import {writeFile} from 'node:fs/promises';
import {SERVICES} from './services.mjs';

// Numbers are the user's one-based TONecoFlags selections. Unknown flags stay unset.
// This script runs at deployment, never once per user or per search.
export function flagsFromSet(set) {
  if(set?.name?.toLowerCase()!=='tonecoflags'||set.sticker_type!=='custom_emoji'||!Array.isArray(set.stickers))throw Error('Unexpected flag set');
  const flags={};
  for(const service of SERVICES.filter(s=>s.flagNumber)) {
    const sticker=set.stickers[service.flagNumber-1];
    if(!/^\d+$/.test(sticker?.custom_emoji_id||''))throw Error(`Missing flag #${service.flagNumber}`);
    flags[service.id]=sticker.custom_emoji_id;
  }
  return flags;
}
if(process.argv[1]?.endsWith('/sync-flags.mjs')||process.argv[1]==='sync-flags.mjs') {
  try {
    const token=process.env.BOT_TOKEN;if(!token)throw Error('Missing deployment token');
    const response=await fetch(`https://api.telegram.org/bot${token}/getStickerSet`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'TONecoFlags'}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();if(!response.ok||!data.ok)throw Error('Flag set unavailable');
    const flags=flagsFromSet(data.result);
    await writeFile(new URL('./flags.generated.json',import.meta.url),JSON.stringify(flags,null,2)+'\n');
    console.log(`Prepared ${Object.keys(flags).length} user-selected project flags.`);
  } catch {
    // No credentials or raw Telegram responses in logs. Flags must not block a deployment.
    console.warn('Project flags unavailable; text-only navigation remains enabled.');
  }
}
