// Cloudflare Free MVP. Independent from the Node long-polling entry point.
import { resolve, nftPositions, defiPositions } from './scout.mjs';
import { newJob, advanceBatch, readJVault, finishEarly, progressText, MAX_SCAN_MS, CACHE_TTL_MS, ACTIVE_SCAN_MODE } from './scan-stages.mjs';
import { readDeposit } from './dex-extra.mjs';
import { readLegacy, readRafflesLock } from './vesting-extra.mjs';
import { inspectFragment } from './fragment.mjs';
import { inspectPayout } from './liquid-staking.mjs';
import { inspectCoffin } from './lending.mjs';

const TON = 'https://tonapi.io/v2';
const esc = x => String(x ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const btn = (text, callback_data, style) => ({text,callback_data,...(style?{style}:{})});
const menu = [[btn('🔎 Найти активы','scan','primary')],[btn('👛 Кошельки','wallets'),btn('📜 Отчёт','report')],[btn('ℹ️ Покрытие','coverage')]];
const resultMenu = [[btn('Подробнее','p:0','primary')],[btn('Сохранить адрес','save','success'),btn('Повторить','again')],[btn('Покрытие','coverage'),btn('Меню','home')]];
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

function api(env) {
  return async(method,body)=>{
    const r=await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error(`Telegram ${method}: HTTP ${r.status}`);
    const d=await r.json();if(!d.ok)throw Error(`Telegram ${method}: API error`);return d.result;
  };
}
function source(env){let next=0;return async(url,body)=>{const delay=next-Date.now();if(delay>0)await new Promise(r=>setTimeout(r,delay));next=Date.now()+1100;const headers={Accept:'application/json'};if(env.TONAPI_KEY&&new URL(url).origin==='https://tonapi.io')headers.Authorization=`Bearer ${env.TONAPI_KEY}`;if(body)headers['Content-Type']='application/json';const r=await fetch(url,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error(`Source HTTP ${r.status}`);return r.json();};}
function summary(r){const count=new Map();let debt=0,rented=0;for(const p of r.positions){if(p.status==='debt'){debt++;continue;}if(p.status==='rental_access'){rented++;continue;}count.set(p.platform,(count.get(p.platform)||0)+1);}const errors=r.coverage.filter(c=>c.status==='error').map(c=>esc(c.name));const lpChecks=['STON.fi','DeDust'].map(name=>{const c=r.coverage.find(x=>x.name===name+' LP');return c?.status==='partial'&&c.note?.startsWith('Проверено')&&!count.has(name)?`• ${name} LP — не обнаружены в проверенных балансах`:null;}).filter(Boolean);return `<b>🔎 TON Scout · Beta 0.11</b>\n${r.mode==='lending-1'?'🧪 Только Coffin.Meme, GiftCredit и Affluent; остальные сервисы не проверялись.\n':r.mode==='liquid-staking-2'?'🧪 Только KTON, Whales Liquid и MyTonWallet Staked; остальные сервисы не проверялись.\n':r.mode==='liquid-staking'?'🧪 Только Tonstakers, Bemo и Hipo; остальные сервисы не проверялись.\n':r.mode==='marketplaces'?'🧪 Только MarketApp и Fragment; остальные сервисы не проверялись.\n':''}<code>${esc(r.wallet)}</code>\n${r.stopReason?'⚠️ Частичный отчёт: '+esc(r.stopReason)+'\n':''}\nПозиций: <b>${r.positions.length-debt-rented}</b>${(r.mode==='marketplaces'||r.mode==='liquid-staking'||r.mode==='liquid-staking-2')?'':'\nДолговых позиций: '+debt}${rented?'\nАрендовано (не собственные активы): '+rented:''}\n\n${[...count].map(([k,v])=>`• ${esc(k)} — ${v}`).concat(lpChecks).join('\n')}${errors.length?'\n⚠️ Ошибки источников: '+errors.join(', '):''}\n\n<i>Не полный аудит. Отсутствие результатов не означает отсутствие активов.</i>`;}
function detail(r,page){const pages=Math.max(1,Math.ceil(r.positions.length/5));page=Math.max(0,Math.min(page,pages-1));const rows=r.positions.slice(page*5,page*5+5);return {text:`<b>Позиции ${page+1}/${pages}</b>\n\n${rows.map(p=>`<b>${esc(String(p.platform).slice(0,80))} · ${esc(String(p.label).slice(0,80))}</b>\n${p.status==='debt'?'⚠️ Долг ':''}${esc(p.amount||'')}${p.note?'\n'+esc(p.note.slice(0,180)):''}\n<a href="https://tonviewer.com/${encodeURIComponent(p.contract)}">Контракт</a>`).join('\n\n')||'Нет результатов в проверенных источниках.'}`,buttons:[[btn('◀',`p:${Math.max(0,page-1)}`),btn('▶',`p:${Math.min(pages-1,page+1)}`)],[btn('Назад','report')]]};}
async function handle(update,env){
  const q=update.callback_query,m=q?.message||update.message;if(!m||m.chat?.type!=='private')return;
  const chat=m.chat.id,tg=api(env),db=env.DB;
  const send=(text,rows=menu)=>tg('sendMessage',{chat_id:chat,text,parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:rows}});
  const edit=(text,rows)=>tg('editMessageText',{chat_id:chat,message_id:m.message_id,text,parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:rows}});
  const home=()=>send('<b>💎 TON Scout · Beta</b>\nFind what you forgot.\n\n'+(ACTIVE_SCAN_MODE==='lending-1'?'🧪 Режим тестирования: Coffin.Meme, GiftCredit и Affluent.\n\n':ACTIVE_SCAN_MODE==='liquid-staking-2'?'🧪 Режим тестирования: KTON, Whales Liquid и MyTonWallet Staked.\n\n':ACTIVE_SCAN_MODE==='liquid-staking'?'🧪 Режим тестирования: Tonstakers, Bemo и Hipo.\n\n':ACTIVE_SCAN_MODE==='marketplaces'?'🧪 Режим тестирования: MarketApp и Fragment.\n\n':'')+'Отправьте .ton домен или адрес TON. Не нужны seed-фразы и подписи.');
  const report=async()=>{const row=await db.prepare('SELECT report FROM reports WHERE chat_id=?').bind(chat).first();return row?JSON.parse(row.report):null;};
  const wallets=async()=>{const {results}=await db.prepare('SELECT wallet FROM wallets WHERE chat_id=? ORDER BY wallet LIMIT 10').bind(chat).all();return send('Сохранённые адреса:',[...results.map((r,i)=>[btn(`${i+1}. ${r.wallet.slice(0,13)}…`,`w:${i}`)]),[btn('Очистить список','clear','danger'),btn('Меню','home')]]);};
  let input;
  if(q){await tg('answerCallbackQuery',{callback_query_id:q.id});const d=q.data||'';if(d.startsWith('cancel:')){const row=await db.prepare('SELECT job_id,state FROM scan_jobs WHERE chat_id=?').bind(chat).first();if(!row||row.job_id!==d.slice(7))return send('Этот поиск уже не активен.');const s=JSON.parse(row.state);if(s.phase==='done')return send('Поиск уже завершён.');finishEarly(s,'отменено пользователем');await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,row.job_id).run();return processStage({chat,jobId:row.job_id,seq:s.seq},env);}if(d==='home')return home();if(d==='scan')return send('Введите адрес или .ton домен.');if(d==='wallets')return wallets();if(d==='clear'){await db.prepare('DELETE FROM wallets WHERE chat_id=?').bind(chat).run();return send('Список очищен.');}
    if(/^w:\d$/.test(d)){const {results}=await db.prepare('SELECT wallet FROM wallets WHERE chat_id=? ORDER BY wallet LIMIT 10').bind(chat).all();input=results[Number(d.slice(2))]?.wallet;if(!input)return send('Адрес не найден.');}
    else {const r=await report();if(d==='coverage')return send(r?r.coverage.map(c=>`<b>${esc(c.name)}</b> · ${esc(c.status)}\n${esc(c.note)}`).join('\n\n'):'Beta: NFT через TonAPI, DeFi. Остальные адаптеры готовятся.');if(!r)return send('Нет отчёта.');if(d==='report')return send(summary(r),resultMenu);if(/^p:\d+$/.test(d)){const p=detail(r,Number(d.slice(2)));try{return await edit(p.text,p.buttons);}catch{return;}}if(d==='save'){await db.prepare('INSERT OR IGNORE INTO wallets(chat_id,wallet) SELECT ?,? WHERE (SELECT COUNT(*) FROM wallets WHERE chat_id=?) < 10').bind(chat,r.wallet,chat).run();return send('Адрес сохранён или достигнут лимит 10.');}if(d==='again')input=r.wallet;else return;}
  }else{const t=m.text?.trim();if(!t)return;if(t==='/start'||t==='/help')return home();if(t==='/scan')return send('Введите адрес или .ton домен.');if(t==='/wallets')return wallets();if(t==='/history'){const r=await report();return r?send(summary(r),resultMenu):send('Нет отчёта.');}if(t.startsWith('/'))return home();input=t;}
  if(!input||input.length>253)return send('Некорректный адрес.');
  const jobId=String(update.update_id);
  // Queue delivery is at-least-once. Resume the same persisted job before applying cooldown.
  const old=await db.prepare('SELECT job_id,state FROM scan_jobs WHERE chat_id=?').bind(chat).first();
  if(old){const s=JSON.parse(old.state);if(old.job_id===jobId){if(!s.delivered)await env.UPDATES.send({type:'scan-stage',chat,jobId,seq:s.seq});return;}if(s.phase!=='done'){if(Date.now()-s.startedAt>=MAX_SCAN_MS)return processStage({chat,jobId:old.job_id,seq:s.seq},env);return send(progressText(s),[[btn('Остановить','cancel:'+old.job_id,'danger')]]);}if(!s.delivered)return processStage({chat,jobId:old.job_id,seq:s.seq},env);}
  const now=Date.now();const gate=await db.prepare('INSERT INTO scan_gate(chat_id,ts) VALUES (?,?) ON CONFLICT(chat_id) DO UPDATE SET ts=excluded.ts WHERE scan_gate.ts < ?').bind(chat,now,now-60000).run();
  if(!gate.meta.changes)return send('Повторите поиск через минуту.');
  const state={...newJob(input,ACTIVE_SCAN_MODE),startedAt:now,updatedAt:now};
  // Persist and enqueue first. A progress message must never advertise a nonexistent job.
  try{await db.prepare('INSERT INTO scan_jobs(chat_id,job_id,state) VALUES (?,?,?) ON CONFLICT(chat_id) DO UPDATE SET job_id=excluded.job_id,state=excluded.state').bind(chat,jobId,JSON.stringify(state)).run();}
  catch(e){try{await db.prepare('DELETE FROM scan_gate WHERE chat_id=? AND ts=?').bind(chat,now).run();}catch{}throw e;}
  await env.UPDATES.send({type:'scan-stage',chat,jobId,seq:0});
  try{const progress=await send(progressText(state),[[btn('Остановить','cancel:'+jobId,'danger')]]);if(progress?.message_id){state.progressId=progress.message_id;state.progressAt=Date.now();await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(state),chat,jobId).run();}}catch{console.warn('TON Scout: progress delivery failed; persisted job remains queued');}
}

async function processStage(msg,env){
  const {chat,jobId,seq}=msg,db=env.DB,tg=api(env);const row=await db.prepare('SELECT job_id,state FROM scan_jobs WHERE chat_id=?').bind(chat).first();if(!row||row.job_id!==jobId)return;const s=JSON.parse(row.state);
  if(s.seq!==seq)return;
  if(s.phase==='done'){if(s.delivered)return;}
  else {if(Date.now()-s.startedAt>=MAX_SCAN_MS)finishEarly(s,'достигнут лимит 5 минут');else try{const get=source(env);await advanceBatch(s,{get,jvaultPool:(p,w)=>readJVault(p,w,env),depositPool:(p,w)=>readDeposit(p,w,env),legacyReader:(p,w)=>readLegacy(p,w,env),rafflesReader:(p,w)=>readRafflesLock(p,w,env),fragmentReader:(p,w)=>inspectFragment(p,w,get),payoutReader:(p,w)=>inspectPayout(p,w,get),coffinReader:w=>inspectCoffin(w,get),rafflesTokens:async owner=>{const m=await db.prepare('SELECT generation, (SELECT updated_at FROM source_cache WHERE name=\'raffles-index-freshness\') AS refreshed_at FROM raffles_index_meta WHERE id=1').first();if(!m)throw Error('Missing index');const {results}=await db.prepare('SELECT token FROM raffles_index WHERE owner=? AND generation=? ORDER BY token').bind(owner,m.generation).all();return {tokens:results.map(r=>r.token),age:Date.now()-(m.refreshed_at??m.generation)};},getAccounts:async account_ids=>{const r=await get(`${TON}/accounts/_bulk`,{account_ids});if(!Array.isArray(r.accounts))throw Error('Invalid account response');return r.accounts;},getDirectory:async()=>{const c=await db.prepare('SELECT data FROM source_cache WHERE name=? AND updated_at>?').bind('jvault-v2',Date.now()-CACHE_TTL_MS).first();return c?JSON.parse(c.data):null;},saveDirectory:async data=>db.prepare('INSERT INTO source_cache(name,data,updated_at) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').bind('jvault-v2',JSON.stringify(data),Date.now()).run()});}catch(e){s.phase='done';s.coverage.push({name:'Адрес',status:'error',note:/^Source HTTP \d{3}$/.test(e.message)?e.message:'Не удалось определить адрес.'});s.checkedAt=new Date().toISOString();s.seq++;}s.updatedAt=Date.now();if(s.progressId&&s.phase!=='done'&&Date.now()-(s.progressAt||0)>=15000){try{await tg('editMessageText',{chat_id:chat,message_id:s.progressId,text:progressText(s),reply_markup:{inline_keyboard:[[btn('Остановить','cancel:'+jobId,'danger')]]}});s.progressAt=Date.now();}catch{}}await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,jobId).run();}
  if(s.phase!=='done'){await env.UPDATES.send({type:'scan-stage',chat,jobId,seq:s.seq},{delaySeconds:2});return;}
  const r={mode:s.mode||'full',wallet:s.wallet,positions:s.positions,coverage:s.coverage,checkedAt:s.checkedAt,stopReason:s.stopReason};if(s.wallet)await db.prepare('INSERT INTO reports(chat_id,report) VALUES (?,?) ON CONFLICT(chat_id) DO UPDATE SET report=excluded.report').bind(chat,JSON.stringify(r)).run();
  const payload={chat_id:chat,text:s.wallet?summary(r):'Не удалось определить адрес. Проверьте ввод и попробуйте снова.',parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:s.wallet?resultMenu:menu}};if(s.progressId){try{await tg('editMessageText',{...payload,message_id:s.progressId});}catch{await tg('sendMessage',payload);}}else await tg('sendMessage',payload);s.delivered=true;await db.prepare('UPDATE scan_jobs SET state=? WHERE chat_id=? AND job_id=?').bind(JSON.stringify(s),chat,jobId).run();
}

export default {
  async scheduled(_event,env){const now=Date.now();const {results}=await env.DB.prepare("SELECT chat_id,job_id,state FROM scan_jobs WHERE (json_extract(state,'$.phase') != 'done' AND (coalesce(json_extract(state,'$.updatedAt'),json_extract(state,'$.startedAt')) < ? OR json_extract(state,'$.startedAt') < ?)) OR (json_extract(state,'$.phase')='done' AND coalesce(json_extract(state,'$.delivered'),0)=0) LIMIT 20").bind(now-60000,now-MAX_SCAN_MS).all();for(const row of results){const s=JSON.parse(row.state);await env.UPDATES.send({type:'scan-stage',chat:row.chat_id,jobId:row.job_id,seq:s.seq});}},
  async fetch(request,env){const url=new URL(request.url);if(request.method==='GET'&&url.pathname==='/health')return jsonResponse({service:'ton-scout',mode:'free-beta'});if(request.method!=='POST'||url.pathname!=='/telegram')return jsonResponse({error:'not found'},404);
    if(!env.WEBHOOK_SECRET||request.headers.get('X-Telegram-Bot-Api-Secret-Token')!==env.WEBHOOK_SECRET)return jsonResponse({error:'unauthorized'},401);
    let u;try{u=await request.json();}catch{return jsonResponse({error:'invalid JSON'},400);}if(!Number.isSafeInteger(u.update_id))return jsonResponse({error:'invalid update'},400);await env.UPDATES.send(u);return jsonResponse({ok:true});},
  async queue(batch,env){for(const msg of batch.messages){try{if(msg.body.type==='scan-stage')await processStage(msg.body,env);else await handle(msg.body,env);msg.ack();}catch(e){console.error('TON Scout queue failure',msg.body?.type==='scan-stage'?'scan-stage':'telegram-update',e?.name||'Error',String(e?.message||'').replace(/bot[0-9]+:[\w-]+/g,'[redacted]').slice(0,200));msg.retry();}}}
};
