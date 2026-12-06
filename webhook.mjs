// Run only after deployment and secrets configuration. Never prints tokens.
const {BOT_TOKEN,WEBHOOK_SECRET,WORKER_URL}=process.env;
if(!BOT_TOKEN||!WEBHOOK_SECRET||!WORKER_URL)throw Error('Set BOT_TOKEN, WEBHOOK_SECRET and WORKER_URL');
if(!/^[A-Za-z0-9_-]{1,256}$/.test(WEBHOOK_SECRET))throw Error('Invalid webhook secret');
const url=new URL(WORKER_URL);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Use HTTPS worker URL');
if(!(await fetch(new URL('/health',url))).ok)throw Error('Worker health check failed');
const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setWebhook`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:new URL('/telegram',url).href,secret_token:WEBHOOK_SECRET,allowed_updates:['message','callback_query']})});
const v=await r.json();if(!v.ok)throw Error(`setWebhook failed (${v.error_code})`);console.log('Webhook configured');
