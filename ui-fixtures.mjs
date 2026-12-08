// Offline UI fixtures: synthetic addresses and a fake TelegramWidget bridge only.
import {writeFileSync,mkdirSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import {selectorWidget} from './selector.mjs';
import {reportView} from './ui.mjs';
mkdirSync('.preview',{recursive:true});
const session={id:'123',wallet:'0:'+'a'.repeat(64),input:'1613.ton',domain:'1613.ton',services:[]};
for(const lang of ['ru','en']){
 const html=selectorWidget(session,lang).html;
 if(Buffer.byteLength(html)>32768||deflateSync(html,{level:9}).length>4096)throw Error('Widget exceeds Telegram limits after flag build');
 writeFileSync('.preview/selector-'+lang+'.html',html);
 console.log('Widget budget',lang,Buffer.byteLength(html),deflateSync(html,{level:9}).length);
}
const r={...session,services:undefined,id:'123',positions:[{platform:'Getgems Sales',label:'NFT #123456',contract:'0:'+'b'.repeat(64),status:'listed',note:'API owner receipt'},{platform:'JVault',poolName:'LUDOMAN',label:'LUDOMAN',amount:'1500000',contract:'0:'+'b'.repeat(64),status:'position'},{platform:'MarketApp',label:'@example',contract:'0:'+'c'.repeat(64),status:'listed'}],coverage:[]};
writeFileSync('.preview/report.html','<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px system-ui;margin:12px;background:#202a33;color:#eee;overflow-wrap:anywhere}table{width:100%;table-layout:fixed}td{padding:7px;overflow-wrap:anywhere}td:last-child{width:100px}a{color:#78caff}code{white-space:normal;overflow-wrap:anywhere}details{margin:10px 0}footer{font-size:11px;color:#aaa}</style>'+reportView(r,'ru').html);
