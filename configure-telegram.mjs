import {pathToFileURL} from 'node:url';
export async function ensureCallbacks(call,secret){
 const info=await call('getWebhookInfo',{});
 const expected='https://ton-scout.vadikvladun.workers.dev/telegram';
 const endpointMatches=info.url===expected;
 const allowed=info.allowed_updates;
 const fix=!endpointMatches||(Array.isArray(allowed)&&allowed.length>0&&(!allowed.includes('message')||!allowed.includes('callback_query')||!allowed.includes('widget_query')));
 if(fix)await call('setWebhook',{url:expected,secret_token:secret,allowed_updates:[...new Set([...(allowed||[]),'message','callback_query','widget_query'])],drop_pending_updates:false});
 return {endpointMatched:endpointMatches,callbackDelivery:fix?'repaired':'enabled',pendingUpdates:Number(info.pending_update_count)||0,hasWebhookError:Boolean(info.last_error_date)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const token=process.env.BOT_TOKEN,secret=process.env.WEBHOOK_SECRET;
 if(!token||!secret)throw Error('Missing webhook deployment configuration');
 try{
  const call=async(method,body)=>{const r=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});const data=await r.json();if(!r.ok||!data.ok)throw Object.assign(Error('Telegram webhook API rejected configuration'),{safeCode:method+':'+r.status+':'+data.error_code});return data.result;};
  console.log('Telegram webhook check',JSON.stringify(await ensureCallbacks(call,secret)));
 }catch(e){console.error('Telegram webhook configuration check failed:',e.safeCode||e.name||'Error');process.exitCode=1;}
}
