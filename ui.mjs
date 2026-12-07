import {resolve,raw} from './scout.mjs';
import {SERVICES,SERVICE_IDS,serviceById,serviceId} from './services.mjs';
import projectFlags from './flags.generated.json' with {type:'json'};

export const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const copy={
 ru:{address:'Отправьте адрес кошелька или .ton-домен.',choose:'Где искать?',selected:'Выбрано',all:'По всем',none:'Снять выбор',start:'Начать поиск',other:'Другой кошелёк',new:'Новый поиск',change:'Изменить площадки',language:'Язык',empty:'Выберите хотя бы одну площадку.',invalid:'Не удалось распознать адрес или .ton-домен.',absent:'Адрес ещё не активирован в сети TON. Отправьте другой адрес.',network:'Не удалось проверить адрес. Повторите позже.',stale:'Это меню устарело. Начните новый поиск.',wait:'Поиск уже выполняется.',cooldown:'Повторите поиск через минуту.',complete:'Поиск завершён',partial:'Поиск завершён частично',positions:'Позиций',debt:'Долговых позиций',noResults:'В проверенных источниках позиции не найдены.',limits:'Результат ограничен охватом источников.',issues:'Не удалось завершить проверку',details:'Статус источников',asset:'Актив / пул',position:'Позиция',open:'Открыть позицию',platform:'Открыть площадку',contract:'Контракт',next:'Далее',prev:'Назад',more:'Все позиции',progress:'Проверяю выбранные площадки…',found:'Найдено позиций',elapsed:'Прошло',sec:'сек.',timeout:'достигнут предел 10 минут',lt:'Доли / LST; не сумма базового актива.',notes:'Примечание',noReport:'Нет сохранённого отчёта.',saved:'Адрес сохранён.',saving:'Сохранить адрес',wallets:'Сохранённые адреса',emptyWallets:'Сохранённых адресов пока нет.',status:'Статус',checked:'Проверено',listed:'Продажа / аукцион',staking:'Стейкинг',matured:'Есть созревшая часть',farm:'Фарминг',lp:'Ликвидность',vesting:'Блокировка',pending_deposit:'Незавершённый депозит',staking_payout:'Квитанция выплаты',vault_share:'Доли хранилища',liquid_staking:'Ликвидный стейкинг',review:'Требует проверки',lending_supply:'Депозит',lending_borrow:'Займ',indirect:'Косвенное владение',source_partial:'Ограниченный охват',source_error:'Ошибка',source_pending:'Не проверено',source_ok:'Проверено',ready:'Адрес проверен',remaining:'Остальные площадки не проверялись.',storageLimit:'Исчерпан суточный лимит базы Cloudflare. Сейчас не удаётся сохранить выбор и продолжить. Повторите после сброса лимита.',technicalError:'Не удалось выполнить действие. Попробуйте позже.',failed:'Не удалось завершить поиск. Попробуйте позже.'},
 en:{address:'Send a wallet address or a .ton domain.',choose:'Where should I search?',selected:'Selected',all:'Select all',none:'Clear selection',start:'Start search',other:'Different wallet',new:'New search',change:'Change services',language:'Language',empty:'Select at least one service.',invalid:'The address or .ton domain could not be resolved.',absent:'This address is not activated on TON yet. Send another address.',network:'Could not verify the address. Please try again later.',stale:'This menu has expired. Start a new search.',wait:'A search is already running.',cooldown:'Please repeat the search in a minute.',complete:'Search completed',partial:'Search partially completed',positions:'Positions',debt:'Debt positions',noResults:'No positions found in the checked sources.',limits:'Results are limited by source coverage.',issues:'Checks could not be completed',details:'Source status',asset:'Asset / pool',position:'Position',open:'Open position',platform:'Open platform',contract:'Contract',next:'Next',prev:'Back',more:'All positions',progress:'Checking selected services…',found:'Positions found',elapsed:'Elapsed',sec:'sec.',timeout:'10-minute time limit reached',lt:'Shares / LST; not the underlying asset amount.',notes:'Note',noReport:'No saved report.',saved:'Address saved.',saving:'Save address',wallets:'Saved addresses',emptyWallets:'No saved addresses yet.',status:'Status',checked:'Checked',listed:'Sale / auction',staking:'Staking',matured:'Includes a matured amount',farm:'Farming',lp:'Liquidity',vesting:'Locked',pending_deposit:'Pending deposit',staking_payout:'Payout receipt',vault_share:'Vault shares',liquid_staking:'Liquid staking',review:'Needs review',lending_supply:'Supply',lending_borrow:'Borrow',indirect:'Indirect ownership',source_partial:'Limited coverage',source_error:'Error',source_pending:'Not checked',source_ok:'Checked',ready:'Address verified',remaining:'Other services were not checked.',storageLimit:'The daily Cloudflare database limit has been reached. Your selection cannot be saved right now. Please try again after the limit resets.',technicalError:'This action could not be completed. Please try again later.',failed:'The search could not be completed. Please try again later.'}
};
export const language=x=>Object.hasOwn(copy,x)?x:'ru';
export const tr=(lang,key)=>copy[language(lang)][key]||key;
export const button=(text,callback_data,style)=>({text,callback_data,...(style?{style}:{})});
export const languageMenu=[[button('🇷🇺 Русский','lang:ru'),button('🇬🇧 English','lang:en')]];
export const promptMenu=lang=>[[button(tr(lang,'language'),'language')]];
export function selectionView(session,lang,flags=projectFlags) {
 const page=Math.max(0,Math.min(session.page||0,Math.ceil(SERVICES.length/6)-1)),chosen=new Set(session.services),token=session.id;
 const rows=SERVICES.slice(page*6,page*6+6).map(s=>[{...button(`${chosen.has(s.id)?'☑':'☐'} ${s.name}`,`pick:${token}:${s.id}`),...(flags[s.id]?{icon_custom_emoji_id:flags[s.id]}:{})}]);
 rows.push([button(`${chosen.size===SERVICES.length?'☑':'☐'} ${tr(lang,'all')}`,`all:${token}`),button(tr(lang,'none'),`none:${token}`)]);
 if(SERVICES.length>6)rows.push([button('‹',`page:${token}:${Math.max(0,page-1)}`),{text:`${page+1}/${Math.ceil(SERVICES.length/6)}`,disabled:{}},button('›',`page:${token}:${Math.min(Math.ceil(SERVICES.length/6)-1,page+1)}`)]);
 rows.push([chosen.size?button(tr(lang,'start'),`go:${token}`,'primary'):{text:tr(lang,'start'),disabled:{}}]);
 rows.push([button(tr(lang,'other'),'scan')]);
 return {text:`<b>${tr(lang,'choose')}</b>\n<code>${esc(session.wallet)}</code>\n${tr(lang,'selected')}: ${chosen.size}/${SERVICES.length}`,rows};
}
export async function validateWallet(input,get) {
 if(typeof input!=='string'||input.length>253)throw Object.assign(Error('invalid'),{code:'invalid'});
 let wallet;
 try {wallet=await resolve(input,get);} catch(e) {throw Object.assign(Error('resolve'),{code:/HTTP|timeout|fetch|network/i.test(e.message)?'network':'invalid'});}
 let account;
 try {account=await get(`https://tonapi.io/v2/blockchain/accounts/${wallet}`);} catch(e) {throw Object.assign(Error('account'),{code:/HTTP 404/.test(e.message)?'absent':'network'});}
 if(!account||!['active','uninit','frozen','nonexist'].includes(account.status))throw Object.assign(Error('schema'),{code:'network'});
 try {if(raw(account.address)!==wallet)throw Error('mismatch');}catch {throw Object.assign(Error('schema'),{code:'network'});}
 // A funded uninitialised account may still have externally held positions.
 // Reject only a genuinely nonexistent account; never use TON balance as a gate.
 if(account.status==='nonexist')throw Object.assign(Error('absent'),{code:'absent'});
 return {wallet,status:account.status};
}
export function progress(s,now=Date.now()) {
 const lang=s.language;
 return `🔎 TON Scout\n${tr(lang,'progress')}\n${tr(lang,'found')}: ${s.positions.filter(p=>p.status!=='debt'&&p.status!=='rental_access').length}\n${tr(lang,'elapsed')}: ${Math.max(0,Math.floor((now-s.startedAt)/1000))} ${tr(lang,'sec')}`;
}
const flag=(id,flags)=>/^\d+$/.test(flags?.[id]||'')?`<tg-emoji emoji-id="${flags[id]}">▫️</tg-emoji> `:'';
export function grouped(r) {
 const groups=new Map();
 for(const p of r.positions||[]) {
  if(p.status==='rental_access')continue;
  const id=serviceId(p.platform)||'other';if(r.services&&id!=='other'&&!r.services.includes(id))continue;
  if(!groups.has(id))groups.set(id,{id,name:serviceById(id)?.name||String(p.platform).slice(0,80),positions:[]});groups.get(id).positions.push(p);
 }
 return [...groups.values()];
}
export const reportMenu=(r,lang)=>[[button(tr(lang,'new'),'scan','primary'),button(tr(lang,'change'),`change:${r.id||'latest'}`)],[button(tr(lang,'details'),`coverage:${r.id||'latest'}`),button(tr(lang,'language'),'language')]];
const cleanContract=p=>{try{return raw(p.contract);}catch{return null;}};
export function positionLink(p) {
 const id=serviceId(p.platform),contract=cleanContract(p);
 if(id==='getgems'&&contract)return {url:`https://getgems.io/nft/${encodeURIComponent(contract)}`,direct:true};
 if(id==='fragment') {
  const label=String(p.label||'');
  if(/^@[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(label))return {url:`https://fragment.com/username/${label.slice(1).toLowerCase()}`,direct:true};
 }

 const service=serviceById(id);
 return service?.url?{url:service.url,direct:false}:contract?{url:`https://tonviewer.com/${encodeURIComponent(contract)}`,explorer:true}:null;
}
function rowHTML(p,lang) {
 const link=positionLink(p),note=lang==='ru'?String(p.note||'').slice(0,200):['vault_share','liquid_staking'].includes(p.kind)?tr(lang,'lt'):'';
 const status=p.status==='debt'?`⚠️ ${tr(lang,'debt')}`:tr(lang,p.status==='listed'?'listed':p.status==='matured'?'matured':p.kind||'position');
 return `<tr><td><b>${esc(String(p.label||p.platform).slice(0,100))}</b>${p.poolName?'<br>'+esc(String(p.poolName).slice(0,100)):''}<br>${esc(status)}${note?'<br>'+esc(note):''}</td><td>${esc(String(p.amount||'—').slice(0,100))}${link?`<br><a href="${esc(link.url)}">${tr(lang,link.explorer?'contract':link.direct?'open':'platform')}</a>`:''}</td></tr>`;
}
export function reportView(r,lang='ru',flags=projectFlags) {
 const groups=grouped(r),errors=(r.coverage||[]).filter(c=>c.status==='error'||c.status==='pending'||/Не завершено|Охват неполный|Достигнут предел|неполный список|не полностью/.test(c.note||''));
 const debt=(r.positions||[]).filter(p=>p.status==='debt').length;
 const heading=`<b>✓ ${tr(lang,r.stopReason||errors.length?'partial':'complete')}</b>\n<code>${esc(r.wallet)}</code>\n${tr(lang,'positions')}: ${(r.positions||[]).filter(p=>!['debt','rental_access'].includes(p.status)).length}${debt?' · '+tr(lang,'debt')+': '+debt:''}`;
 const partial=errors.length?`\n⚠️ ${tr(lang,'issues')}: ${esc([...new Set(errors.map(c=>c.name))].join(', '))}`:'';
 const details=groups.map(g=>`<details><summary>${flag(g.id,flags)}${esc(g.name)} — ${g.positions.length}</summary><table compact><tr><th>${tr(lang,'asset')}</th><th>${tr(lang,'position')}</th></tr>${g.positions.slice(0,8).map(p=>rowHTML(p,lang)).join('')}</table>${g.positions.length>8?`<p><tg-button type="callback_data" data="group:${r.id}:${g.id}:0">${tr(lang,'more')} (${g.positions.length})</tg-button></p>`:''}</details>`).join('');
 const html=`<p>${heading.replaceAll('\n','<br>')}</p>${details||`<p>${tr(lang,'noResults')}</p>`}<footer>${esc(tr(lang,'limits'))}${partial.replaceAll('\n','<br>')}</footer>`;
 const text=heading+'\n\n'+groups.map(g=>`${esc(g.name)} — ${g.positions.length}`).join('\n')+(groups.length?'':'\n'+tr(lang,'noResults'))+partial+'\n\n'+tr(lang,'limits');
 const rows=reportMenu(r,lang);
 return {html,text,rows,fallbackRows:[...groups.map(g=>[button(`${g.name} · ${g.positions.length}`,`group:${r.id}:${g.id}:0`)]),...rows]};
}
export function groupView(r,id,page,lang='ru') {
 const g=grouped(r).find(x=>x.id===id);if(!g)return null;
 const pages=Math.ceil(g.positions.length/4);page=Math.max(0,Math.min(page,pages-1));
 const text=`<b>${esc(g.name)} · ${page+1}/${pages}</b>\n\n`+g.positions.slice(page*4,page*4+4).map(p=>{const link=positionLink(p);return `<b>${esc(String(p.label||p.platform).slice(0,100))}</b>\n${p.status==='debt'?'⚠️ '+tr(lang,'debt')+'\n':''}${esc(String(p.amount||'—').slice(0,100))}${p.note&&lang==='ru'?'\n'+esc(p.note.slice(0,180)):''}${link?`\n<a href="${esc(link.url)}">${tr(lang,link.explorer?'contract':link.direct?'open':'platform')}</a>`:''}`;}).join('\n\n');
 const rows=[];if(pages>1)rows.push([button('‹',`group:${r.id}:${id}:${Math.max(0,page-1)}`),button('›',`group:${r.id}:${id}:${Math.min(pages-1,page+1)}`)]);rows.push([button(tr(lang,'prev'),`report:${r.id}`)]);return {text,rows};
}
