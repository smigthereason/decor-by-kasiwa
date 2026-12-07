import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import worker from '../production-worker/dbk36-prod-worker.mjs';
import {minimiseLearningText,validMinimisedText} from '../production-worker/dbk192a-learning.mjs';
const now=()=>Math.floor(Date.now()/1000),secret='test-secret-'.repeat(4),phone='254711000001',other='254722000002',connection='test-connection';
const env={DBK192A_HUMAN_INBOX_ENABLED:'YES',DBK36_PRODUCTION_WORKER:'YES',DBK36_PRODUCTION_BACKEND_ORIGIN:'https://www.decorbykasiwa.co.ke',DBK36_PRODUCTION_META_ENABLED:'YES',DBK36_PRODUCTION_YCLOUD_ENABLED:'NO',DBK36_META_PUBLIC_BOT:'NO',DBK36_META_TEST_NUMBERS:phone,DBK36_WA_PRODUCTION_BRIDGE_SECRET:'b'.repeat(40),WHATSAPP_WABA_ID:'123456789012',WHATSAPP_PHONE_NUMBER_ID:'987654321012',DBK184_EC_ENABLED:'YES',DBK184_EC_FORWARD_SECRET:secret,DBK184_EC_CONNECTION_ID:connection,DBK184_EC_MIN_TIMESTAMP:String(now()-60),DBK186_PASSIVE_LEARNING_ENABLED:'YES',DBK192A_SILENT_LEARNING_ENABLED:'YES'};
const m={id:'wamid.learn123456789',from:other,timestamp:String(now()),type:'text',text:{body:'Habari, do you have kioo?'}};
function request(event='messages',message=m,key=secret){const d={id:'delivery1',event,connection:{id:connection,waba_id:env.WHATSAPP_WABA_ID,phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},value:{metadata:{phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},[event==='smb_message_echoes'?'message_echoes':'messages']:[message]}};const raw=JSON.stringify(d),t=now();return new Request('https://worker.example/api/whatsapp/easycoexistence',{method:'POST',body:raw,headers:{'content-type':'application/json','x-ec-event':event,'x-ec-delivery':d.id,'x-ec-signature':`t=${t},v1=${createHmac('sha256',key).update(t+'.'+raw).digest('hex')}`}});}
async function mocked(fn,fail=false){const old=global.fetch,calls=[];global.fetch=async(url,o)=>{calls.push({url:String(url),body:JSON.parse(o.body),headers:o.headers});return new Response(JSON.stringify({accepted:1}),{status:fail&&String(url).endsWith('production-silent-learning')?503:200});};try{await fn(calls);}finally{global.fetch=old;}}
const examples=calls=>calls.filter(c=>c.url.endsWith('/production-silent-learning'));
const inbox=calls=>calls.filter(c=>c.url.endsWith('/production-human-inbox'));
const noAI=calls=>assert.ok(!calls.some(c=>c.url.endsWith('/production-webhook')));
test('non-pilot customer text and phone reply use storage-only route; sanitized learning stays separate',async()=>mocked(async calls=>{
 const r=await worker.fetch(request(),env);assert.equal((await r.json()).queued,false);
 await worker.fetch(request('smb_message_echoes',{...m,id:'wamid.staff123456789',to:other,text:{body:'Yes dear, which size?'}}),env);
 noAI(calls);assert.equal(inbox(calls).length,2);assert.equal(examples(calls).length,2);
 const [a,b]=inbox(calls).map(c=>c.body.entry[0].changes[0]);assert.equal(a.value.messages[0].from,other);assert.equal(a.value.messages[0].text.body,m.text.body);assert.equal(b.value.message_echoes[0].to,other);
 for(const c of examples(calls)){assert.ok(!JSON.stringify(c.body).includes(other));assert.ok(!JSON.stringify(c.body).includes('wamid.'));}
}));
test('pilot stays on original route; disabled inbox or missing pilot list stays closed',async()=>mocked(async calls=>{
 await worker.fetch(request('messages',{...m,from:phone}),env);assert.equal(inbox(calls).length,0);assert.ok(calls.some(c=>c.url.endsWith('/production-webhook')));calls.length=0;
 for(const config of [{DBK192A_HUMAN_INBOX_ENABLED:'NO'},{DBK36_META_TEST_NUMBERS:''},{DBK36_META_PUBLIC_BOT:undefined}])await worker.fetch(request(),{...env,...config});assert.equal(inbox(calls).length,0);noAI(calls);
}));
test('inbox capture is independent of learning; image and unsupported media placeholder never invoke AI',async()=>mocked(async calls=>{
 const config={...env,DBK186_PASSIVE_LEARNING_ENABLED:'NO',DBK192A_SILENT_LEARNING_ENABLED:'NO'};
 await worker.fetch(request('messages',{...m,type:'image',image:{id:'123456789'}}),config);
 await worker.fetch(request('messages',{...m,type:'audio',audio:{id:'private'}}),config);
 assert.equal(inbox(calls).length,2);assert.equal(examples(calls).length,0);noAI(calls);assert.equal(inbox(calls)[0].body.entry[0].changes[0].value.messages[0].image.id,'123456789');assert.equal(inbox(calls)[1].body.entry[0].changes[0].value.messages[0].text.body,'[Customer audio]');assert.ok(!JSON.stringify(inbox(calls)[1]).includes('private'));
}));
test('bad signature, history and stale messages cannot enter inbox',async()=>mocked(async calls=>{
 await worker.fetch(request('messages',m,'wrong'),env);await worker.fetch(request('history'),env);await worker.fetch(request('messages',{...m,timestamp:String(now()-120)}),env);assert.equal(calls.length,0);
}));
test('storage failure is retried by provider without AI fallback',async()=>{
 const old=global.fetch;let calls=0;global.fetch=async(url)=>{calls++;assert.ok(String(url).endsWith('/production-human-inbox'));return new Response('failure',{status:503});};try{const r=await worker.fetch(request(),env);assert.equal(r.status,503);assert.equal(calls,1);}finally{global.fetch=old;}
});
test('non-pilot outbound remains forbidden even with inbox enabled',async()=>mocked(async calls=>{
 const body=JSON.stringify({to:other,text:'Hello'}),stamp=String(now()),signature=createHmac('sha256',env.DBK36_WA_PRODUCTION_BRIDGE_SECRET).update(stamp+'.'+body).digest('hex');
 const r=await worker.fetch(new Request('https://worker.example/__dbk36/send',{method:'POST',body,headers:{'content-type':'application/json','x-dbk36-timestamp':stamp,'x-dbk36-signature':signature}}),env);assert.equal(r.status,403);assert.equal(calls.length,0);
}));
test('mixed batch routes pilots and non-pilots separately; accidental public flag fails closed',async()=>mocked(async calls=>{
 const first=request();const body=JSON.parse(await first.text());body.value.messages.push({...m,from:phone,id:'wamid.pilot123456789'});const raw=JSON.stringify(body),t=now();const h=new Headers(first.headers);h.set('x-ec-signature',`t=${t},v1=${createHmac('sha256',secret).update(t+'.'+raw).digest('hex')}`);
 await worker.fetch(new Request(first.url,{method:'POST',body:raw,headers:h}),env);
 const ai=calls.filter(c=>c.url.endsWith('/production-webhook'));assert.equal(ai.length,1);assert.equal(ai[0].body.entry[0].changes[0].value.messages[0].from,phone);assert.equal(inbox(calls)[0].body.entry[0].changes[0].value.messages[0].from,other);
 calls.length=0;await worker.fetch(request(),{...env,DBK36_META_PUBLIC_BOT:'YES'});noAI(calls);assert.equal(inbox(calls).length,0);
}));
