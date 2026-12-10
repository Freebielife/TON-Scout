import {Address} from '@ton/core';
import {deflateSync} from 'node:zlib';
import {selectorWidget,parseSelection} from './selector.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{sendReport,handleWidget} from './worker.mjs';
import {newJob,advance,MAX_SCAN_MS,finishEarly} from './scan-stages.mjs';
import {SERVICES,SERVICE_IDS} from './services.mjs';
import {selectionView,validateWallet,reportView,groupView,positionLink,walletPresentation,walletHTML} from './ui.mjs';
import {flagsFromSet} from './sync-flags.mjs';

const a='0:'+'a'.repeat(64),b='0:'+'b'.repeat(64);
test('wallet validation distinguishes malformed, nonexistent and provider failure; zero balance accepted',async()=>{
 await assert.rejects(validateWallet('not a wallet',()=>assert.fail('invalid input must not query account')),e=>e.code==='invalid');
 await assert.rejects(validateWallet(a,async()=>({address:a,status:'nonexist'})),e=>e.code==='absent');
 await assert.rejects(validateWallet(a,async()=>{throw Error('Source HTTP 429');}),e=>e.code==='network');
 await assert.rejects(validateWallet(a,async()=>({address:b,status:'active'})),e=>e.code==='network');
 for(const status of ['active','uninit','frozen'])assert.equal((await validateWallet(a,async()=>({address:a,status,balance:'0'}))).wallet,a);
 assert.equal((await validateWallet('1613.ton',async u=>u.includes('/dns/')?{wallet:{address:a}}:{address:a,status:'active'})).wallet,a);
});
test('selection shows every service without pages, starts empty, and uses assigned flags',()=>{
 const s={id:'123',wallet:a,services:[]};let v=selectionView(s,'ru',{getgems:'12345'});
 assert.match(v.text,/0\/18/);assert.ok(v.rows.flat().find(b=>b.text==='Начать поиск').disabled);
 assert.equal(v.rows[0][0].icon_custom_emoji_id,'12345');assert.equal(v.rows[0][1].icon_custom_emoji_id,undefined);assert.equal(v.rows.flat().filter(b=>b.callback_data?.startsWith('pick:')).length,SERVICES.length);assert.ok(v.rows.every(row=>row.length<=2));assert.ok(v.rows.flat().every(b=>!b.callback_data?.startsWith('page:')));
 s.services=['marketapp','fragment'];s.page=1;v=selectionView(s,'en');assert.ok(v.rows.flat().some(b=>b.callback_data==='go:123'));assert.match(v.text,/2\/18/);
});
test('custom search rejects empty or invented selections',()=>{
 assert.throws(()=>newJob(a,'custom',[]));assert.throws(()=>newJob(a,'custom',['invented']));
});
test('market-only selection queries NFTs, filters unrelated findings, and never calls DeFi or staking',async()=>{
 const s={...newJob(a,'custom',['marketapp']),wallet:a,phase:'nft'};let calls=0;
 const get=async u=>{calls++;assert.match(u,/\/nfts\?/);return {nft_items:[{address:b,owner:{address:b},sale:{address:b,owner:{address:a},market:{name:'MarketApp'}}},{address:'0:'+'c'.repeat(64),owner:{address:b},sale:{address:b,owner:{address:a},market:{name:'Getgems'}}}]};};
 for(let i=0;i<8&&s.phase!=='done';i++)await advance(s,{get,coffinReader:()=>assert.fail('unselected Coffin queried')});
 assert.equal(s.phase,'done');assert.equal(calls,1);assert.deepEqual(s.positions.map(p=>p.platform),['MarketApp']);assert.ok(s.coverage.every(c=>['NFT','MarketApp sales'].includes(c.name)));
});
test('liquid staking selection skips pool catalogues and checks shared balances once',async()=>{
 const s={...newJob(a,'custom',['bemo','kton','mytonwallet']),wallet:a,phase:'nft'},seen=[];
 const get=async u=>{seen.push(u);assert.match(u,/\/jettons\?/);return {balances:[{balance:'1000000000',jetton:{address:'EQCSxGZPHqa3TtnODgMan8CEM0jf6HpY-uon_NMeFgjKqkEY'}}]};};
 for(let i=0;i<8&&s.phase!=='done';i++)await advance(s,{get,getDirectory:()=>assert.fail('unselected directory queried'),coffinReader:()=>assert.fail('unselected Coffin queried')});
 assert.equal(s.phase,'done');assert.equal(seen.length,1);assert.deepEqual(s.positions.map(p=>p.platform),['Bemo']);assert.deepEqual(s.coverage.map(c=>c.name),['Bemo','KTON','MyTonWallet Staked']);
});
test('Coffin-only selection performs no NFT or jetton queries',async()=>{
 const s={...newJob(a,'custom',['coffin']),wallet:a,phase:'nft'};let calls=0;
 await advance(s,{get:()=>assert.fail('unneeded shared data'),coffinReader:async()=>{calls++;return [{id:'x',platform:'Coffin.Meme',status:'debt'}];}});
 assert.equal(s.phase,'done');assert.equal(calls,1);assert.deepEqual(s.coverage.map(c=>c.name),['Coffin.Meme']);
});
test('selected job deadline keeps confirmed positions and only selected coverage',()=>{
 const s=newJob(a,'custom',['marketapp','jvault']);s.positions=[{id:'ok',platform:'MarketApp'}];finishEarly(s,'deadline');
 assert.equal(MAX_SCAN_MS,600000);assert.equal(s.positions.length,1);assert.deepEqual(s.coverage.map(c=>c.name),['MarketApp','JVault']);
});
test('report uses closed project blocks, bounded tables, safe data and visible source failures',()=>{
 const r={id:'123',wallet:a,services:['getgems','jvault'],positions:Array.from({length:50},(_,i)=>({id:String(i),platform:'Getgems',label:'<script>&"',contract:b,status:'listed'})),coverage:[{name:'JVault v2',status:'error'}]};
 const v=reportView(r,'ru',{getgems:'12345'});assert.match(v.html,/<details><summary>/);assert.doesNotMatch(v.html,/<details open/);assert.match(v.html,/<table compact>/);assert.match(v.html,/Показ|Все позиции/);assert.match(v.html,/JVault/);assert.doesNotMatch(v.html,/<script>/);assert.match(v.html,/emoji-id="12345"/);assert.equal((v.html.match(/<tr>/g)||[]).length,9);
 assert.ok(groupView(r,'getgems',12,'en').text.includes('7/7'));assert.equal(groupView(r,'missing',0),null);
 const no=reportView({...r,positions:[]});assert.doesNotMatch(no.html,/<details>/);assert.match(no.html,/частично/);
});
test('report transport sends a new rich message, falls back only on rejection',async()=>{
 const r={id:'1',wallet:a,positions:[],coverage:[]};let calls=[];
 await sendReport(async(m,p)=>{calls.push(m);return {message_id:1};},1,r);assert.deepEqual(calls,['sendRichMessage']);
 calls=[];await sendReport(async(m,p)=>{calls.push(m);if(m==='sendRichMessage')throw Object.assign(Error('unsupported'),{status:404});return {};},1,r);assert.deepEqual(calls,['sendRichMessage','sendMessage']);
 calls=[];await assert.rejects(sendReport(async(m)=>{calls.push(m);throw Error('network timeout');},1,r));assert.deepEqual(calls,['sendRichMessage']);
});
test('management links cannot be injected by token metadata',()=>{
 assert.equal(positionLink({platform:'Getgems',contract:b,url:'https://evil.test/'}).url,`https://getgems.io/nft/${Address.parse(b).toString()}`);
 assert.equal(positionLink({platform:'Fragment',label:'@validname',contract:b}).url,'https://fragment.com/username/validname');
 assert.equal(positionLink({platform:'Fragment',label:'@evil/../../',contract:b}).url,'https://fragment.com/');
});
test('known flag numbers are resolved to Telegram IDs; unknown services stay undecorated',()=>{
 const flags=flagsFromSet({name:'TONecoFlags',sticker_type:'custom_emoji',stickers:Array.from({length:200},(_,i)=>({custom_emoji_id:String(10000+i+1)}))});
 assert.equal(flags.getgems,'10007');assert.equal(flags.jvault,'10167');assert.equal(flags.marketapp,'10006');assert.equal(flags.tonstakers,'10025');assert.equal(flags.bemo,'10026');assert.equal(flags.hipo,'10196');assert.equal(flags.kton,'10028');assert.equal(flags.mytonwallet,'10012');assert.equal(flags.webdom,'10168');assert.equal(flags.whales,undefined);assert.equal(flags.raffles,undefined);assert.throws(()=>flagsFromSet({name:'other'}));
});

function harness({quota=false,telegramFailure=()=>null}={}){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...v){return {
  first:async()=>sqlite.prepare(sql).get(...v)||null,
  all:async()=>({results:sqlite.prepare(sql).all(...v)}),
  run:async()=>{if(quota)throw Error("D1_ERROR: Your account has exceeded D1's free tier daily row write limit.");return {meta:{changes:Number(sqlite.prepare(sql).run(...v).changes)}};}
 };}};}};
 const queue=[],sent=[],sourceUrls=[],events=[];let messageId=10,updateId=1;
 const env={DB,BOT_TOKEN:'test',UPDATES:{send:async msg=>{events.push('queued');queue.push(msg);}}};
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  if(String(url).includes('api.telegram.org')){const method=String(url).split('/').at(-1),body=JSON.parse(options.body);sent.push({method,body});events.push(method);const failure=telegramFailure(method,body);if(failure)return Response.json({ok:false,error_code:failure,description:'test rejection'},{status:failure});return Response.json({ok:true,result:{message_id:method.startsWith('editMessage')?body.message_id:messageId++}});}
  sourceUrls.push(String(url));if(String(url).includes('/blockchain/accounts/'))return Response.json({address:a,status:'active',balance:'0'});
  if(String(url).includes('/nfts?'))return Response.json({nft_items:[]});throw Error('Unexpected source');
 };
 const deliver=async body=>worker.queue({messages:[{body,ack(){},retry(){assert.fail('unexpected retry');}}]},env);
 return {sqlite,env,queue,sent,sourceUrls,events,deliver,text:async text=>deliver({update_id:updateId++,message:{chat:{id:1,type:'private'},text}}),callback:async(data,id)=>{const n=id??updateId++;updateId=Math.max(updateId,n+1);return deliver({update_id:n,callback_query:{id:'cb',data,message:{message_id:20,chat:{id:1,type:'private'}}}});},session:()=>{const p=sqlite.prepare('SELECT session FROM chat_preferences WHERE chat_id=1').get();return p?.session?JSON.parse(p.session):null;},close(){globalThis.fetch=oldFetch;sqlite.close();}};
}
test('end-to-end onboarding, validation, empty selection, toggle replay, start replay and NEW final report',async()=>{
 const h=harness();try{
  await h.text('/start');assert.equal(h.sourceUrls.length,0);assert.match(h.sent.at(-1).body.text,/Choose language/);
  await h.callback('lang:en');assert.equal(h.sent.at(-1).body.text,'Send a wallet address or a .ton domain.');
  await h.text(a);assert.equal(h.sourceUrls.length,1);let s=h.session();assert.deepEqual(s.services,[]);assert.equal(h.queue.length,0);
  await h.callback(`go:${s.id}`);assert.equal(h.queue.length,0);assert.match(h.sent.findLast(x=>x.body.text)?.body.text,/at least one/);
  await h.callback(`pick:${s.id}:marketapp`,50);await h.callback(`pick:${s.id}:marketapp`,50);assert.deepEqual(h.session().services,['marketapp']);
  await h.callback(`go:${s.id}`,51);await h.callback(`go:${s.id}`,51);assert.equal(h.queue.length,2);assert.equal(h.sqlite.prepare('SELECT COUNT(*) AS n FROM scan_jobs').get().n,1);
  while(h.queue.length)await h.deliver(h.queue.shift());
  const final=h.sent.find(x=>x.method==='sendRichMessage');assert.ok(final);assert.match(final.body.rich_message.html,/Search completed/);assert.ok(h.sent.some(x=>x.method==='editMessageText'&&x.body.text==='Search completed'));
  assert.equal(h.sent.filter(x=>x.method==='sendRichMessage').length,1);assert.ok(h.sent.every(x=>!JSON.stringify(x.body).includes('cancel:')));
 }finally{h.close();}
});
test('stale project selector cannot change a newer wallet session; all and clear work across pages',async()=>{
 const h=harness();try{await h.callback('lang:ru');await h.text(a);const old=h.session().id;await h.text(a);const s=h.session();await h.callback(`pick:${old}:getgems`);assert.deepEqual(h.session().services,[]);await h.callback(`all:${s.id}`);assert.deepEqual(h.session().services,SERVICE_IDS);await h.callback(`page:${s.id}:2`);assert.equal(h.session().page,2);await h.callback(`none:${s.id}`);assert.deepEqual(h.session().services,[]);}finally{h.close();}
});

test('language selection reports exhausted D1 quota instead of silently retrying',async()=>{
 const h=harness({quota:true});try{
  await h.text('/start');assert.equal(h.sent.at(-1).body.reply_markup.inline_keyboard[0][0].text,'🇷🇺 Русский');
  await h.callback('lang:ru');assert.match(h.sent.at(-1).body.text,/Исчерпан суточный лимит/);assert.equal(h.sourceUrls.length,0);assert.equal(h.session(),null);
  await h.callback('lang:en');assert.match(h.sent.at(-1).body.text,/daily Cloudflare database limit/);assert.equal(h.sent.at(-1).body.reply_markup.inline_keyboard[0][1].text,'🇬🇧 English');
 }finally{h.close();}
});

import {ensureCallbacks} from './configure-telegram.mjs';
test('webhook repair enables button callbacks without dropping pending updates',async()=>{
 let payload;const result=await ensureCallbacks(async(method,body)=>{if(method==='getWebhookInfo')return {url:'https://ton-scout.vadikvladun.workers.dev/telegram',allowed_updates:['message'],pending_update_count:2};payload=body;return true;},'test-secret');
 assert.equal(result.callbackDelivery,'repaired');assert.deepEqual(payload.allowed_updates,['message','callback_query','widget_query']);assert.equal(payload.drop_pending_updates,false);assert.equal(payload.secret_token,'test-secret');
 let calls=0;await ensureCallbacks(async()=>{calls++;return {url:'https://ton-scout.vadikvladun.workers.dev/telegram',allowed_updates:[]};},'test-secret');assert.equal(calls,1);
 let repaired;await ensureCallbacks(async(method,body)=>{if(method==='getWebhookInfo')return {url:'https://previous-host.test/telegram'};repaired=body;return true;},'test-secret');assert.equal(repaired.url,'https://ton-scout.vadikvladun.workers.dev/telegram');assert.equal(repaired.drop_pending_updates,false);
});

test('friendly address presentation preserves the supplied address and resolves domain display separately',()=>{
 const uq=Address.parse(a).toString({bounceable:false}),eq=Address.parse(a).toString();
 assert.equal(walletPresentation(eq,a).displayWallet,eq);assert.equal(walletPresentation(uq,a).displayWallet,uq);
 assert.equal(walletPresentation('1613.ton',a).domain,'1613.ton');assert.equal(walletPresentation('1613.ton',a).displayWallet,uq);
 assert.doesNotMatch(walletHTML({wallet:a,input:'1613.ton'}),/0:/);assert.match(walletHTML({wallet:a,input:'1613.ton'}),/1613.ton/);
});
test('public reports and legacy detail routes omit infrastructure while preserving debts and unlock dates',()=>{
 const r={id:'x',wallet:a,positions:[{platform:'Getgems Sales',label:'NFT #123',contract:b,note:'TonAPI indirect ownership owner secret',source:'TonAPI',status:'listed'},{platform:'JVault',label:'TOKEN',poolName:'POOL',amount:'123',status:'debt',unlockAt:'2027-01-01',note:'SDK receipt owner'}],coverage:[]};
 for(const text of [reportView(r).html,groupView(r,'getgems',0).text,groupView(r,'jvault',0).text]){assert.doesNotMatch(text,/TonAPI|SDK|receipt|ownership|owner|tonviewer|0:/);}
 assert.match(reportView(r).html,/2027-01-01/);assert.match(reportView(r).html,/Долговых/);
 assert.equal(positionLink({platform:'Unknown',contract:b}),null);
 assert.equal(positionLink({platform:'MarketApp',contract:b}).url,`https://marketapp.org/nft/${Address.parse(b).toString()}/`);
 assert.equal(positionLink({platform:'JVault',poolName:'LUDOMAN',contract:b}).url,'https://jvault.xyz/staking/v2/stake/LUDOMAN');
 assert.equal(positionLink({platform:'STON.fi',kind:'lp',contract:b}).url,`https://app.ston.fi/pools/${Address.parse(b).toString()}`);
});
test('widget selection payload is bounded and rejects empty, malformed and unknown bits',()=>{
 assert.deepEqual(parseSelection('run:123:1'),{token:'123',services:['getgems']});
 assert.equal(parseSelection('run:123:'+(2**SERVICE_IDS.length-1).toString(36)).services.length,SERVICE_IDS.length);
 for(const bad of ['run:123:0','run:evil:1','run:123:-1','run:123:'+String((2**SERVICE_IDS.length).toString(36)),'pick:123:1'])assert.throws(()=>parseSelection(bad));
 const html=selectorWidget({id:'123',wallet:a,services:[]},'ru').html;assert.ok(Buffer.byteLength(html)<32768);assert.ok(deflateSync(html,{level:9}).length<=4096);assert.equal((html.match(/class="project"/g)||[]).length,18);
 assert.doesNotMatch(html,/https?:|fetch\(|XMLHttpRequest|<script src/);
});
test('widget Start commits the full selection once, without a prior toggle request or source scan',async()=>{
 const h=harness();try{
  await h.callback('lang:ru');await h.text(a);const s=h.session(),reads=h.sourceUrls.length;
  const sent=h.sent.find(x=>x.method==='sendWidget');assert.ok(sent);assert.equal(h.queue.length,0);assert.deepEqual(h.session().services,[]);
  const message={update_id:800,widget_query:{id:'widget1',from:{id:1,language_code:'ru'},chat:{id:1,type:'private'},message_id:20,type:{type:'data'},data:`run:${s.id}:6`}};
  await handleWidget(message,h.env);assert.deepEqual(h.session().services,['marketapp','fragment']);assert.equal(h.queue.length,1);assert.equal(h.sourceUrls.length,reads);
  await handleWidget(message,h.env);assert.equal(h.sqlite.prepare('SELECT COUNT(*) AS n FROM scan_jobs').get().n,1);
  assert.equal(JSON.parse(h.sent.filter(x=>x.method==='answerWidgetQuery').at(-1).body.data).ok,true);
  const before=h.queue.length;await handleWidget({...message,update_id:801,widget_query:{...message.widget_query,from:{id:2}}},h.env);assert.equal(h.queue.length,before);
 }finally{h.close();}
});

test('pending Webdom direct coverage is a limitation, never a failed source',async()=>{
 const s={...newJob(a,'custom',['webdom']),wallet:a,phase:'nft'};
 let reads=0;
 const get=async u=>{reads++;assert.match(u,/\/nfts\?/);return {nft_items:[{address:b,owner:{address:b},sale:{address:b,owner:{address:a},market:{name:'webdom.ton'}}}]};};
 for(let i=0;i<8&&s.phase!=='done';i++)await advance(s,{get});
 assert.equal(s.phase,'done');assert.equal(reads,1);assert.equal(s.positions.length,1);
 assert.ok(s.coverage.some(c=>c.name==='WebDOM direct'&&c.status==='pending'));
 const r={id:'coverage',wallet:a,services:s.services,positions:s.positions,coverage:s.coverage};
 for(const [lang,limited,error] of [['ru','Ограниченный охват: webdom.ton','Не удалось завершить проверку'],['en','Limited coverage: webdom.ton','Checks could not be completed']]){
  const view=reportView(r,lang);
  for(const text of [view.text,view.html]){assert.ok(text.includes(limited));assert.ok(!text.includes(error));assert.ok(!text.includes('WebDOM direct'));}
 }
 const errorView=reportView({...r,coverage:[...r.coverage,{name:'NFT',status:'error',note:'offline'}]});
 assert.match(errorView.text,/Не удалось завершить проверку: webdom\.ton/);
 assert.match(errorView.text,/Ограниченный охват: webdom\.ton/);
 assert.equal(errorView.html.match(/<summary>/g).length,1);
});

test('navigation reuses one text screen and replaces widgets without removing completed reports',async()=>{
 const h=harness();try{
  await h.text('/start');const first=h.sent.find(x=>x.method==='sendMessage');
  await h.callback('lang:en');await h.callback('language');await h.callback('lang:ru');await h.callback('wallets');
  assert.equal(h.sent.filter(x=>x.method==='sendMessage').length,1);
  assert.ok(h.sent.filter(x=>x.method==='editMessageText').every(x=>x.body.message_id===first.body.message_id||x.body.message_id===10));
  await h.text(a);const widget=h.sent.find(x=>x.method==='sendWidget');assert.ok(widget);
  assert.ok(h.sent.some(x=>x.method==='deleteMessage'&&x.body.message_id===10));
  await h.callback(`plain:${h.session().id}`);
  assert.equal(h.sent.filter(x=>x.method==='sendMessage').length,2);
  assert.equal(h.sent.filter(x=>x.method==='deleteMessage').length,2);
  const report={id:'r',wallet:a,positions:[{id:'n',platform:'Getgems',label:'NFT',contract:b}],coverage:[]};
  h.sqlite.prepare('INSERT INTO reports(chat_id,report) VALUES (?,?)').run(1,JSON.stringify(report));
  const before=h.sent.filter(x=>x.method==='sendMessage').length;
  await h.callback('group:r:getgems:0');await h.callback('report:r');await h.callback('home');
  assert.equal(h.sent.filter(x=>x.method==='sendMessage').length,before);
  assert.equal(h.sent.filter(x=>x.method==='sendRichMessage').length,0);
  assert.equal(h.sourceUrls.length,1);assert.equal(h.queue.length,0);
 }finally{h.close();}
});

test('rejected text edits replace the screen, while transient errors do not duplicate messages',async()=>{
 let status=400;const h=harness({telegramFailure:method=>method==='editMessageText'?status:null});try{
  await h.text('/start');await h.callback('lang:en');
  assert.equal(h.sent.filter(x=>x.method==='sendMessage').length,2);assert.equal(h.sent.filter(x=>x.method==='deleteMessage').length,1);
  status=500;
  const before=h.sent.filter(x=>x.method==='sendMessage').length;
  await assert.rejects(h.callback('language'),/unexpected retry/);
  assert.equal(h.sent.filter(x=>x.method==='sendMessage').length,before);
 }finally{h.close();}
});
