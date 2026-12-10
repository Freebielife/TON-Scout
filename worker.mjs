import {selectorWidget,parseSelection} from './selector.mjs';
import {language,tr,button,languageMenu,promptMenu,selectionView,validateWallet,progress,reportView,groupView,esc,walletHTML,walletPresentation} from './ui.mjs';
import {SERVICE_IDS,serviceId,serviceById} from './services.mjs';
// Cloudflare Free MVP. Independent from the Node long-polling entry point.
import { resolve, nftPositions, defiPositions } from './scout.mjs';
import { newJob, advanceBatch, readJVault, finishEarly, MAX_SCAN_MS, CACHE_TTL_MS } from './scan-stages.mjs';
import { readDeposit } from './dex-extra.mjs';
import { readLegacy, readRafflesLock } from './vesting-extra.mjs';
import { inspectFragment } from './fragment.mjs';
import { inspectPayout } from './liquid-staking.mjs';
import { inspectCoffin } from './lending.mjs';

const TON = 'https://tonapi.io/v2';
const jsonResponse = (body,status=200) => Response.json(body,{status});
const pending = ['JVault v2/legacy','STON.fi LP/farms','DeDust LP/deposits','Ton Raffles','Fragment auctions','WebDOM direct'];

export async function freeScan(input,get,onProgress=async()=>{}) {
  const wallet=await resolve(input,get),positions=[],coverage=[];
  async function step(name,fn) {
    try { const r=await fn();positions.push(...r.positions);coverage.push({name,status:'partial',note:r.note}); }
    catch { coverage.push({name,status:'error',note:'Источник недоступен или ответ не распознан.'}); }
    await onProgress(coverage);
  }
  await step('NFT',async()=>{
    const result=[],seen=new Set();let complete=false;
    // Small pages avoid downloading entire collections on Workers Free.
    for(let offset=0;offset<100;offset+=20){
      const p=await get(`${TON}/accounts/${wallet}/nfts?indirect_ownership=true&limit=20&offset=${offset}`);
      if(!Array.isArray(p.nft_items))throw Error('Invalid NFT response');
      for(const n of p.nft_items)if(!seen.has(n.address)){result.push(n);seen.add(n.address);}
      if(p.nft_items.length<20){complete=true;break;}
    }
    return {positions:nftPositions(result,wallet),note:`${complete?'Все полученные страницы прочитаны.':'Проверены первые 100 NFT; возможны дополнительные.'} Косвенное владение TonAPI, не независимая проверка аренды.`};
  });
  await step('DeFi',async()=>({positions:defiPositions(await get(`${TON}/accounts/${wallet}/defi/assets`)),note:'Только распознанные TonAPI позиции. Долги отдельно.'}));
  for(const name of pending)coverage.push({name,status:'pending',note:'Не включён в облегчённый Workers Free режим.'});
  return {wallet,positions,coverage,checkedAt:new Date().toISOString()};
}

export function api(env) {
  return async(method,body)=>{
    const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    let d;try{d=await r.json();}catch{throw Error(`Telegram ${method}: HTTP ${r.status}`);}
    if(!r.ok||!d.ok)throw Object.assign(Error(`Telegram ${method}: HTTP ${r.status}`),{status:r.status,telegramCode:d.error_code,notModified:/message is not modified/i.test(d.description||'')});
    return d.result;
  };
}
const unsupported=e=>e.status===400||e.status===404;
const withoutIcons=rows=>rows.map(row=>row.map(({icon_custom_emoji_id,...b})=>b.disabled?{text:b.text,callback_data:'noop'}:b));
async function sendText(tg,chat,text,rows=[],messageId){
 const body={chat_id:chat,text,parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:rows},...(messageId?{message_id:messageId}:{})};
 const method=messageId?'editMessageText':'sendMessage';
 try{return await tg(method,body);}catch(e){if(e.notModified)return;if(!unsupported(e))throw e;if(rows.some(r=>r.some(b=>b.icon_custom_emoji_id||b.disabled)))return tg(method,{...body,reply_markup:{inline_keyboard:withoutIcons(rows)}});throw e;}
}
export async function sendReport(tg,chat,r,lang=r.language||'ru'){
 const v=reportView(r,lang);
 const payload={chat_id:chat,rich_message:{html:v.html,skip_entity_detection:true},reply_markup:{inline_keyboard:v.rows}};
 try{return await tg('sendRichMessage',payload);}catch(e){
  if(!unsupported(e))throw e;
  // Retry only a rejected request, never a timeout or server error that may have sent it.
  if(v.html.includes('<tg-emoji'))try{return await tg('sendRichMessage',{...payload,rich_message:{...payload.rich_message,html:v.html.replace(/<tg-emoji[^>]*>.*?<\/tg-emoji> /g,'')}});}catch(second){if(!unsupported(second))throw second;}
  return sendText(tg,chat,v.text,v.fallbackRows);
 }
}
function source(env){let next=0;return async(url,body)=>{const delay=next-Date.now();if(delay>0)await new Promise(r=>setTimeout(r,delay));next=Date.now()+1100;const headers={Accept:'application/json'};if(env.TONAPI_KEY&&new URL(url).origin==='https://tonapi.io')headers.Authorization=`Bearer ${env.TONAPI_KEY}`;if(body)headers['Content-Type']='application/json';const r=await fetch(url,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error(`Source HTTP ${r.status}`);return r.json();};}
async function handle(update,env){
 const q=update.callback_query,m=q?.message||update.message;if(!m||m.chat?.type!=='private')return;
 const chat=m.chat.id,tg=api(env),db=env.DB;
 if(q&&!q.fromWidget)try{await tg('answerCallbackQuery',{callback_query_id:q.id});}catch{};
 const pref=await db.prepare('SELECT language,session FROM chat_preferences WHERE chat_id=?').bind(chat).first();
 let lang=language(pref?.language),session=pref?.session?JSON.parse(pref.session):null;
 // One persistent navigation screen per chat; completed reports remain independent.
 let nav=await db.prepare('SELECT message_id,kind FROM navigation WHERE chat_id=?').bind(chat).first();
 const remember=async(sent,kind)=>{if(!sent?.message_id)return sent;nav={message_id:sent.message_id,kind};await db.prepare('INSERT INTO navigation(chat_id,message_id,kind) VALUES (?,?,?) ON CONFLICT(chat_id) DO UPDATE SET message_id=excluded.message_id,kind=excluded.kind').bind(chat,nav.message_id,kind).run();return sent;};
 const replace=async(create,kind)=>{const old=nav,sent=await create();await remember(sent,kind);if(old&&old.message_id!==sent?.message_id)try{await tg('deleteMessage',{chat_id:chat,message_id:old.message_id});}catch{}return sent;};
 const send=async(text,rows=[])=>{
  if(nav?.kind==='text')try{return await sendText(tg,chat,text,rows,nav.message_id);}catch(e){if(!unsupported(e))throw e;}
  return replace(()=>sendText(tg,chat,text,rows),'text');
 };
 const savePrefs=()=>db.prepare('INSERT INTO chat_preferences(chat_id,language,session) VALUES (?,?,?) ON CONFLICT(chat_id) DO UPDATE SET language=excluded.language,session=excluded.session').bind(chat,lang,session?JSON.stringify(session):null).run();
 const prompt=()=>send(tr(lang,'address'),promptMenu(lang));
 const chooseLanguage=()=>send('Выберите язык / Choose language',languageMenu);
 const readReport=async()=>{const row=await db.prepare('SELECT report FROM reports WHERE chat_id=?').bind(chat).first();if(!row)return null;const r=JSON.parse(row.report);r.id||='latest';return r;};
 const showSelection=async(edit=false,plain=false)=>{
  if(!edit&&!plain)try{return await replace(()=>tg('sendWidget',{chat_id:chat,...selectorWidget(session,lang),reply_markup:{inline_keyboard:[[button(tr(lang,'plain'),`plain:${session.id}`),button(tr(lang,'other'),'scan')]]}}),'widget');}catch(e){if(!unsupported(e)&&e.status!==403)throw e;}
  const v=selectionView(session,lang);return send(v.text,v.rows);
 };
 const readJob=()=>db.prepare('SELECT job_id,state FROM scan_jobs WHERE chat_id=?').bind(chat).first();
 const resume=async row=>{if(!row)return false;const s=JSON.parse(row.state);if(s.phase==='done'&&s.delivered)return false;if(s.phase==='done'||Date.now()-s.startedAt>=MAX_SCAN_MS)await processStage({chat,jobId:row.job_id,seq:s.seq},env);else await send(progress(s));return true;};
 const data=q?.data||'',text=m.text?.trim()||'';
 if(data==='language'||text==='/language')return chooseLanguage();
 if(/^lang:(ru|en)$/.test(data)){lang=data.slice(5);session=null;await savePrefs();return prompt();}
 if(!pref)return chooseLanguage();
 if(data==='noop')return;
 if(data.startsWith('plain:')){if(!session||session.id!==data.slice(6)||session.startedJob)return send(tr(lang,'stale'));return showSelection(false,true);}
 if(data.startsWith('cancel:'))return send(tr(lang,'wait'));
 if(data==='scan'||data==='home'||/^\/(start|help|scan)(?:@\w+)?(?: |$)/.test(text)){if(await resume(await readJob()))return;session=null;await savePrefs();return prompt();}
 if(data==='wallets'||text==='/wallets'){
  const {results}=await db.prepare('SELECT wallet FROM wallets WHERE chat_id=? ORDER BY wallet LIMIT 10').bind(chat).all();
  return send(tr(lang,results.length?'wallets':'emptyWallets'),[...results.map((r,i)=>[button(`${i+1}. ${walletPresentation(r.wallet,r.wallet).displayWallet.slice(0,12)}…`,`w:${i}`)]),[button(tr(lang,'new'),'scan')]]);
 }
 if(data.startsWith('report')||data.startsWith('coverage')||data.startsWith('group:')||data.startsWith('change:')||data==='again'||data==='save'||text==='/history'){
  const r=await readReport();if(!r)return send(tr(lang,'noReport'));
  const parts=data.split(':');if(parts[1]&&parts[1]!==r.id&&parts[1]!=='latest')return send(tr(lang,'stale'));
  if(data.startsWith('coverage')){
   const ids=r.services||[...new Set((r.positions||[]).map(p=>serviceId(p.platform)).filter(Boolean))];
   return send(ids.map(id=>{const checks=(r.coverage||[]).filter(c=>serviceId(c.name)===id),error=checks.some(c=>c.status==='error');return `<b>${esc(serviceById(id)?.name||'')}</b> · ${tr(lang,error?'source_error':'source_partial')}`;}).join('\n')||tr(lang,'noReport'),[[button(tr(lang,'prev'),`report:${r.id}`)]]);
  }
  if(data.startsWith('group:')){const v=groupView(r,parts[2],Number(parts[3])||0,lang);return v?send(v.text,v.rows):send(tr(lang,'stale'));}
  if(data.startsWith('change:')||data==='again'){
   if(await resume(await readJob()))return;
   try{await validateWallet(r.wallet,source(env));}catch(e){return send(tr(lang,e.code||'network'));}
   session={id:String(update.update_id),wallet:r.wallet,input:r.input||r.domain||r.wallet,...walletPresentation(r.displayWallet||r.input||r.wallet,r.wallet),domain:r.domain||null,services:[],page:0,validatedAt:Date.now(),lastUpdate:update.update_id};await savePrefs();return showSelection();
  }
  if(data==='save'){await db.prepare('INSERT OR IGNORE INTO wallets(chat_id,wallet) SELECT ?,? WHERE (SELECT COUNT(*) FROM wallets WHERE chat_id=?) < 10').bind(chat,r.wallet,chat).run();return send(tr(lang,'saved'));}
  const v=reportView(r,lang);return send(v.text,v.fallbackRows);
 }
 if(/^(pick|all|none|page|go):/.test(data)){
  const [action,token,value]=data.split(':'),old=await readJob();
  // Redelivering a start callback resumes the same job, without charging cooldown twice.
  if(action==='go'&&old?.job_id===String(update.update_id)){const s=JSON.parse(old.state);if(!s.delivered)await env.UPDATES.send({type:'scan-stage',chat,jobId:old.job_id,seq:s.seq});return {started:true};}
  if(!session||token!==session.id)return send(tr(lang,'stale'));
  if(session.startedJob)return send(tr(lang,'stale'));
  if(action!=='go'){
   if((session.lastUpdate||0)<update.update_id){
    if(action==='pick'&&SERVICE_IDS.includes(value))session.services=session.services.includes(value)?session.services.filter(id=>id!==value):[...session.services,value];
    if(action==='all')session.services=[...SERVICE_IDS];if(action==='none')session.services=[];if(action==='page')session.page=Math.max(0,Math.min(Math.ceil(SERVICE_IDS.length/6)-1,Number(value)||0));
    session.lastUpdate=update.update_id;await savePrefs();
   }
   return showSelection(true);
  }
  if(q.fromWidget)session.services=q.selectedServices;
  if(!session.services.length){const v=selectionView(session,lang);return send(`${tr(lang,'empty')}\n\n${v.text}`,v.rows);}
  if(await resume(old))return;
  if(Date.now()-session.validatedAt>900000){try{await validateWallet(session.wallet,source(env));session.validatedAt=Date.now();}catch(e){return send(tr(lang,e.code||'network'));}}
  const now=Date.now(),gate=await db.prepare('INSERT INTO scan_gate(chat_id,ts) VALUES (?,?) ON CONFLICT(chat_id) DO UPDATE SET ts=excluded.ts WHERE scan_gate.ts < ?').bind(chat,now,now-60000).run();
  if(!gate.meta.changes)return send(tr(lang,'cooldown'));
  const jobId=String(update.update_id),state={...newJob(session.wallet,'custom',session.services),wallet:session.wallet,displayWallet:session.displayWallet,domain:session.domain,input:session.input,phase:'nft',language:lang,startedAt:now,updatedAt:now};
  try{await db.prepare('INSERT INTO scan_jobs(chat_id,job_id,state) VALUES (?,?,?) ON CONFLICT(chat_id) DO UPDATE SET job_id=excluded.job_id,state=excluded.state').bind(chat,jobId,JSON.stringify(state)).run();}
  catch(e){try{await db.prepare('DELETE FROM scan_gate WHERE chat_id=? AND ts=?').bind(chat,now).run();}catch{}throw e;}
  // Persist/enqueue before progress; starting a scan never depends on a Telegram edit.
  await env.UPDATES.send({type:'scan-stage',chat,jobId,seq:0});
  session.startedJob=jobId;try{await savePrefs();}catch{console.warn('TON Scout: selector state unavailable; persisted job remains queued');}
  if(q.fromWidget){await tg('answerWidgetQuery',{widget_query_id:q.id,data:JSON.stringify({ok:true})});q.widgetAnswered=true;}
  try{const sent=await send(progress(state));if(sent?.message_id){state.progressId=sent.message_id;state.progressAt=Date.now();await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(state),chat,jobId).run();}}catch{console.warn('TON Scout: progress unavailable; job remains queued');}
  try{await tg('editMessageReplyMarkup',{chat_id:chat,message_id:m.message_id,reply_markup:{inline_keyboard:[]}});}catch{}
  return {started:true};
 }
 if(q&&!/^w:\d$/.test(data))return;
 if(!q&&text.startsWith('/'))return prompt();
 if(await resume(await readJob()))return;
 let input=text;
 if(q){const {results}=await db.prepare('SELECT wallet FROM wallets WHERE chat_id=? ORDER BY wallet LIMIT 10').bind(chat).all();input=results[Number(data.slice(2))]?.wallet;}
 if(!input)return prompt();
 if((session?.lastUpdate||0)>=update.update_id)return;
 let checked;
 try{checked=session?.input===input&&Date.now()-session.validatedAt<300000?{wallet:session.wallet}:await validateWallet(input,source(env));}catch(e){return send(tr(lang,e.code||'network'),promptMenu(lang));}
 session={id:String(update.update_id),wallet:checked.wallet,...walletPresentation(input,checked.wallet),input,services:[],page:0,validatedAt:Date.now(),lastUpdate:update.update_id};
 await savePrefs();return showSelection();
}

export async function handleWidget(update,env){
 const w=update.widget_query,tg=api(env);
 if(!w?.id||w.chat?.type!=='private'||w.from?.id!==w.chat.id||w.type?.type!=='data'){if(w?.id)await tg('answerWidgetQuery',{widget_query_id:w.id,data:JSON.stringify({ok:false})});return;}
 let selection;try{selection=parseSelection(w.data);}catch{await tg('answerWidgetQuery',{widget_query_id:w.id,data:JSON.stringify({ok:false,text:tr(w.from.language_code,'empty')})});return;}
 try{
  const callback={id:w.id,from:w.from,fromWidget:true,selectedServices:selection.services,data:`go:${selection.token}`,message:{chat:w.chat,message_id:w.message_id}};
  const result=await handle({update_id:update.update_id,callback_query:callback},env);
  if(!callback.widgetAnswered)await tg('answerWidgetQuery',{widget_query_id:w.id,data:JSON.stringify({ok:result?.started===true,text:result?.started?undefined:tr(w.from.language_code,'technicalError')})});
 }catch(e){
  const quota=/D1_ERROR.*(?:row (?:read|write)|daily).*limit/i.test(String(e?.message||''));
  await tg('answerWidgetQuery',{widget_query_id:w.id,data:JSON.stringify({ok:false,text:tr(w.from.language_code,quota?'storageLimit':'technicalError')})});
  if(!quota)throw e;
 }
}

async function processStage(msg,env){
  const {chat,jobId,seq}=msg,db=env.DB,tg=api(env);const row=await db.prepare('SELECT job_id,state FROM scan_jobs WHERE chat_id=?').bind(chat).first();if(!row||row.job_id!==jobId)return;const s=JSON.parse(row.state);
  if(s.seq!==seq)return;
  if(s.phase==='done'){if(s.delivered)return;}
  else {if(Date.now()-s.startedAt>=MAX_SCAN_MS)finishEarly(s,tr(s.language,'timeout'));else try{const get=source(env);await advanceBatch(s,{get,jvaultPool:(p,w)=>readJVault(p,w,env),depositPool:(p,w)=>readDeposit(p,w,env),legacyReader:(p,w)=>readLegacy(p,w,env),rafflesReader:(p,w)=>readRafflesLock(p,w,env),fragmentReader:(p,w)=>inspectFragment(p,w,get),payoutReader:(p,w)=>inspectPayout(p,w,get),coffinReader:w=>inspectCoffin(w,get),rafflesTokens:async owner=>{const m=await db.prepare('SELECT generation, (SELECT updated_at FROM source_cache WHERE name=\'raffles-index-freshness\') AS refreshed_at FROM raffles_index_meta WHERE id=1').first();if(!m)throw Error('Missing index');const {results}=await db.prepare('SELECT token FROM raffles_index WHERE owner=? AND generation=? ORDER BY token').bind(owner,m.generation).all();return {tokens:results.map(r=>r.token),age:Date.now()-(m.refreshed_at??m.generation)};},getAccounts:async account_ids=>{const r=await get(`${TON}/accounts/_bulk`,{account_ids});if(!Array.isArray(r.accounts))throw Error('Invalid account response');return r.accounts;},getDirectory:async()=>{const c=await db.prepare('SELECT data FROM source_cache WHERE name=? AND updated_at>?').bind('jvault-v2',Date.now()-CACHE_TTL_MS).first();return c?JSON.parse(c.data):null;},saveDirectory:async data=>db.prepare('INSERT INTO source_cache(name,data,updated_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').bind('jvault-v2',JSON.stringify(data),Date.now()).run()});}catch(e){s.phase='done';s.coverage.push({name:'Адрес',status:'error',note:/^Source HTTP \d{3}$/.test(e.message)?e.message:'Не удалось определить адрес.'});s.checkedAt=new Date().toISOString();s.seq++;}s.updatedAt=Date.now();if(s.progressId&&s.phase!=='done'&&Date.now()-(s.progressAt||0)>=15000){try{await tg('editMessageText',{chat_id:chat,message_id:s.progressId,text:progress(s),reply_markup:{inline_keyboard:[]}});s.progressAt=Date.now();}catch{}}await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,jobId).run();}
  if(s.phase!=='done'){await env.UPDATES.send({type:'scan-stage',chat,jobId,seq:s.seq},{delaySeconds:2});return;}
  const r={id:jobId,mode:s.mode||'full',services:s.services,language:s.language||'ru',wallet:s.wallet,input:s.input,displayWallet:s.displayWallet,domain:s.domain,positions:s.positions,coverage:s.coverage,checkedAt:s.checkedAt,stopReason:s.stopReason};
  if(s.wallet&&!s.reportSaved){await db.prepare('INSERT INTO reports(chat_id,report) VALUES (?,?) ON CONFLICT(chat_id) DO UPDATE SET report=excluded.report').bind(chat,JSON.stringify(r)).run();s.reportSaved=true;}
  if(!s.finalMessageId){
    const sent=s.wallet?await sendReport(tg,chat,r):await sendText(tg,chat,tr(s.language,'failed'),promptMenu(s.language));
    s.finalMessageId=sent?.message_id||true;
    await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,jobId).run();
  }
  // A result is always a NEW message; the old progress is merely marked finished.
  if(s.progressId)try{await sendText(tg,chat,tr(s.language,s.stopReason||s.coverage.some(c=>c.status==='error')?'partial':'complete'),[],s.progressId);}catch{}
  s.delivered=true;await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,jobId).run();
}

export default {
  async scheduled(_event,env){const now=Date.now();const {results}=await env.DB.prepare("SELECT chat_id,job_id,state FROM scan_jobs WHERE (json_extract(state,'$.phase') != 'done' AND (coalesce(json_extract(state,'$.updatedAt'),json_extract(state,'$.startedAt')) < ? OR json_extract(state,'$.startedAt') < ?)) OR (json_extract(state,'$.phase')='done' AND coalesce(json_extract(state,'$.delivered'),0)=0) LIMIT 20").bind(now-60000,now-MAX_SCAN_MS).all();for(const row of results){const s=JSON.parse(row.state);await env.UPDATES.send({type:'scan-stage',chat:row.chat_id,jobId:row.job_id,seq:s.seq});}},
  async fetch(request,env){const url=new URL(request.url);if(request.method==='GET'&&url.pathname==='/health')return jsonResponse({service:'ton-scout',mode:'free-beta'});if(request.method!=='POST'||url.pathname!=='/telegram')return jsonResponse({error:'not found'},404);
    if(!env.WEBHOOK_SECRET||request.headers.get('X-Telegram-Bot-Api-Secret-Token')!==env.WEBHOOK_SECRET)return jsonResponse({error:'unauthorized'},401);
    let u;try{u=await request.json();}catch{return jsonResponse({error:'invalid JSON'},400);}if(!Number.isSafeInteger(u.update_id))return jsonResponse({error:'invalid update'},400);if(u.widget_query){await handleWidget(u,env);return jsonResponse({ok:true});}await env.UPDATES.send(u);return jsonResponse({ok:true});},
  async queue(batch,env){
    for(const msg of batch.messages){
      try{if(msg.body.type==='scan-stage')await processStage(msg.body,env);else await handle(msg.body,env);msg.ack();}
      catch(e){
        const isStage=msg.body?.type==='scan-stage',quota=/D1_ERROR.*(?:row (?:read|write)|daily).*limit/i.test(String(e?.message||''));
        console.error('TON Scout queue failure',isStage?'scan-stage':'telegram-update',e?.name||'Error',String(e?.message||'').replace(/bot[0-9]+:[\w-]+/g,'[redacted]').slice(0,200));
        // A permanent daily quota error cannot be healed by immediate queue retries.
        // Keep persisted scan state for the watchdog; tell interactive users why we paused.
        if(quota){
          if(!isStage){const q=msg.body.callback_query,m=q?.message||msg.body.message,chosen=/^lang:(ru|en)$/.exec(q?.data||''),lang=chosen?.[1]||((q?.from||m?.from)?.language_code?.startsWith('en')?'en':'ru');
            if(m?.chat?.type==='private')try{await sendText(api(env),m.chat.id,tr(lang,'storageLimit'),languageMenu);}catch{msg.retry();continue;}
          }
          msg.ack();continue;
        }
        // Failed interactive actions must not look like inert buttons. Keep retries for
        // transient faults and notify only on the final configured attempt.
        if(!isStage&&(msg.attempts||1)>=3){const q=msg.body.callback_query,m=q?.message||msg.body.message;if(m?.chat?.type==='private')try{await sendText(api(env),m.chat.id,tr(/^lang:en$/.test(q?.data||'')?'en':'ru','technicalError'));}catch{}}
        msg.retry();
      }
    }
  }
};
