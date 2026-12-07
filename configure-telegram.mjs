import {pathToFileURL} from 'node:url';
export async function ensureCallbacks(call,secret){
 const info=await call('getWebhookInfo',{});
 if(!info.url||new URL(info.url).origin!=='https://ton-scout.vadikvladun.workers.dev'||new URL(info.url).pathname!=='/telegram')throw Error('Unexpected webhook endpoint');
 const allowed=info.allowed_updates;
 const fix=Array.isArray(allowed)&&allowed.length>0&&(!allowed.includes('message')||!allowed.includes('callback_query'));
 if(fix)await call('setWebhook',{url:info.url,secret_token:secret,allowed_updates:[...new Set([...allowed,'message','callback_query'])],drop_pending_updates:false});
 return {callbackDelivery:fix?'repaired':'enabled',pendingUpdates:Number(info.pending_update_count)||0,hasWebhookError:Boolean(info.last_error_date)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const token=process.env.BOT_TOKEN,secret=process.env.WEBHOOK_SECRET;
 if(!token||!secret)throw Error('Missing webhook deployment configuration');
 try{
  const call=async(method,body)=>{const r=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});const data=await r.json();if(!r.ok||!data.ok)throw Error('Telegram webhook API rejected configuration');return data.result;};
  console.log('Telegram webhook check',JSON.stringify(await ensureCallbacks(call,secret)));
 }catch{console.error('Telegram webhook configuration check failed; no credentials logged.');process.exitCode=1;}
}
