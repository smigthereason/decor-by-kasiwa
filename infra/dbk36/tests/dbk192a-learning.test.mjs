import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import worker from '../production-worker/dbk36-prod-worker.mjs';
import {minimiseLearningText,validMinimisedText} from '../production-worker/dbk192a-learning.mjs';
const now=()=>Math.floor(Date.now()/1000),secret='test-secret-'.repeat(4),phone='254711000001',other='254722000002',connection='test-connection';
const env={DBK36_PRODUCTION_WORKER:'YES',DBK36_PRODUCTION_BACKEND_ORIGIN:'https://www.decorbykasiwa.co.ke',DBK36_PRODUCTION_META_ENABLED:'YES',DBK36_PRODUCTION_YCLOUD_ENABLED:'NO',DBK36_META_PUBLIC_BOT:'NO',DBK36_META_TEST_NUMBERS:phone,DBK36_WA_PRODUCTION_BRIDGE_SECRET:'b'.repeat(40),WHATSAPP_WABA_ID:'123456789012',WHATSAPP_PHONE_NUMBER_ID:'987654321012',DBK184_EC_ENABLED:'YES',DBK184_EC_FORWARD_SECRET:secret,DBK184_EC_CONNECTION_ID:connection,DBK184_EC_MIN_TIMESTAMP:String(now()-60),DBK186_PASSIVE_LEARNING_ENABLED:'YES',DBK192A_SILENT_LEARNING_ENABLED:'YES'};
const m={id:'wamid.learn123456789',from:other,timestamp:String(now()),type:'text',text:{body:'Habari, do you have kioo?'}};
function request(event='messages',message=m,key=secret){const d={id:'delivery1',event,connection:{id:connection,waba_id:env.WHATSAPP_WABA_ID,phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},value:{metadata:{phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},[event==='smb_message_echoes'?'message_echoes':'messages']:[message]}};const raw=JSON.stringify(d),t=now();return new Request('https://worker.example/api/whatsapp/easycoexistence',{method:'POST',body:raw,headers:{'content-type':'application/json','x-ec-event':event,'x-ec-delivery':d.id,'x-ec-signature':`t=${t},v1=${createHmac('sha256',key).update(t+'.'+raw).digest('hex')}`}});}
async function mocked(fn,fail=false){const old=global.fetch,calls=[];global.fetch=async(url,o)=>{calls.push({url:String(url),body:JSON.parse(o.body),headers:o.headers});return new Response(JSON.stringify({accepted:1}),{status:fail&&String(url).endsWith('production-silent-learning')?503:200});};try{await fn(calls);}finally{global.fetch=old;}}
const examples=calls=>calls.filter(c=>c.url.endsWith('/production-silent-learning'));
const assertNoCommerce=calls=>assert.ok(calls.every(c=>/\/production-(?:silent-)?learning$/.test(c.url)));
test('non-pilot customer and staff are captured in separate learning route, never commerce',async()=>mocked(async calls=>{
 const r=await worker.fetch(request(),env);assert.equal((await r.json()).queued,false);
 await worker.fetch(request('smb_message_echoes',{...m,id:'wamid.staff123456789',to:other,text:{body:'Let me check the vase, Jane'}}),env);
 assertNoCommerce(calls);const [a,b]=examples(calls).map(c=>c.body.examples[0]);assert.equal(a.thread,b.thread);assert.notEqual(a.key,b.key);assert.equal(a.direction,'customer');assert.equal(b.direction,'staff');assert.equal(b.text,'let me check the vase [redacted]');
 for(const c of examples(calls)){assert.ok(!JSON.stringify(c.body).includes(other));assert.ok(!JSON.stringify(c.body).includes('wamid.'));assert.ok(!JSON.stringify(c.body).includes('Jane'));assert.ok(validMinimisedText(c.body.examples[0].text));}
}));
test('duplicate webhook yields same event and day key; distinct identity has different group',async()=>mocked(async calls=>{
 await worker.fetch(request(),env);await worker.fetch(request(),env);await worker.fetch(request('messages',{...m,id:'wamid.different123456',from:'254733000003'}),env);
 const [a,b,c]=examples(calls).map(x=>x.body.examples[0]);assert.deepEqual(a,b);assert.notEqual(a.thread,c.thread);assertNoCommerce(calls);
}));
test('pilot continues to existing webhook and categorical capture only',async()=>mocked(async calls=>{const r=await worker.fetch(request('messages',{...m,from:phone}),env);assert.equal((await r.json()).queued,true);assert.equal(examples(calls).length,0);assert.ok(calls.some(c=>c.url.endsWith('production-webhook')));}));
test('new flag off, passive off, opt-out, and public mode not explicitly NO never capture extended examples',async()=>mocked(async calls=>{
 for(const settings of [{DBK192A_SILENT_LEARNING_ENABLED:'NO'},{DBK186_PASSIVE_LEARNING_ENABLED:'NO'},{DBK192A_LEARNING_EXCLUDED_NUMBERS:other},{DBK36_META_PUBLIC_BOT:undefined},{DBK36_META_PUBLIC_BOT:'YES'}])await worker.fetch(request(),{...env,...settings});assert.equal(examples(calls).length,0);
}));
test('invalid signature, old event, history, images, payment and contact messages do not enter extended capture',async()=>mocked(async calls=>{
 await worker.fetch(request('messages',m,'wrong'),env);await worker.fetch(request('history'),env);await worker.fetch(request('messages',{...m,timestamp:String(now()-120)}),env);await worker.fetch(request('messages',{...m,type:'image',image:{id:'123456789'}}),env);
 for(const body of ['please pay now','hello dear my number is 0712345678','please email abc@example.com','hello dear https://example.com','please send OTP 9876'])await worker.fetch(request('messages',{...m,text:{body}}),env);assert.equal(examples(calls).length,0);assertNoCommerce(calls);
}));
test('learning failure remains silent and acknowledges regular customers',async()=>mocked(async calls=>{const r=await worker.fetch(request(),env);assert.equal(r.status,200);assert.equal((await r.json()).queued,false);assert.equal(examples(calls).length,1);assertNoCommerce(calls);},true));
test('minimiser preserves useful language, masks unknown words and amounts, validates on server',()=>{assert.equal(minimiseLearningText('Hi dear, nataka vase 250, Jane'), 'hi dear nataka vase [redacted] [redacted]');assert.equal(minimiseLearningText('John Doe'),null);assert.equal(minimiseLearningText('Hi please send PIN 1234'),null);assert.equal(validMinimisedText('hi dear Jane'),false);assert.equal(validMinimisedText('hi dear 250'),false);assert.equal(validMinimisedText('hi dear [redacted]'),true);});
test('retention cron runs even with capture disabled and preserves existing catalogue schedule',async()=>mocked(async calls=>{await worker.scheduled({cron:'*/30 * * * *'},{...env,DBK192A_SILENT_LEARNING_ENABLED:'NO',DBK36_PRODUCTION_CATALOGUE_REFRESH_ENABLED:'YES'});assert.equal(calls[0].body.purpose,'dbk192a-purge');assert.ok(calls[1].url.endsWith('/production-learning-analysis'));assert.deepEqual(calls[1].body,{job:'purge-context'});assert.ok(calls[2].url.endsWith('/production-catalogue'));},true));
test('signed outbound request for non-pilot remains forbidden with silent learning on',async()=>mocked(async calls=>{
 const body=JSON.stringify({to:other,text:'Hello'}),stamp=String(now()),signature=createHmac('sha256',env.DBK36_WA_PRODUCTION_BRIDGE_SECRET).update(stamp+'.'+body).digest('hex');
 const r=await worker.fetch(new Request('https://worker.example/__dbk36/send',{method:'POST',body,headers:{'content-type':'application/json','x-dbk36-timestamp':stamp,'x-dbk36-signature':signature}}),env);assert.equal(r.status,403);assert.equal(calls.length,0);
}));
test('daily group rotates across UTC midnight without altering identity or pilot allowlist',async()=>mocked(async calls=>{
 const boundary=Math.floor(now()/86400)*86400,config={...env,DBK184_EC_MIN_TIMESTAMP:String(boundary-60)};
 await worker.fetch(request('messages',{...m,timestamp:String(boundary-1)}),config);await worker.fetch(request('messages',{...m,id:'wamid.after123456789',timestamp:String(boundary+1)}),config);
 const [a,b]=examples(calls).map(c=>c.body.examples[0]);assert.notEqual(a.thread,b.thread);assertNoCommerce(calls);
}));
test('DBK197 expanded capture preserves useful context but no identity or raw amount',async()=>mocked(async calls=>{
 await worker.fetch(request('messages',{...m,text:{body:'Actually nataka white, nipee tano.'}}),{...env,DBK197_CONTEXT_LEARNING_ENABLED:'YES'});
 assert.equal(examples(calls)[0].body.examples[0].text,'actually nataka white , nipee tano .');assertNoCommerce(calls);
}));
test('DBK197 scheduled analysis only runs with explicit pilot and learning gates',async()=>mocked(async calls=>{
 for(const settings of [{},{DBK197_CONTEXT_LEARNING_ENABLED:'YES',DBK36_META_PUBLIC_BOT:'YES'},{DBK197_CONTEXT_LEARNING_ENABLED:'YES',DBK186_PASSIVE_LEARNING_ENABLED:'NO'}])await worker.scheduled({cron:'*/5 * * * *'},{...env,...settings});
 assert.equal(calls.filter(c=>c.body.job==='learn-context').length,0);
 await worker.scheduled({cron:'*/5 * * * *'},{...env,DBK197_CONTEXT_LEARNING_ENABLED:'YES'});
 assert.equal(calls.filter(c=>c.body.job==='learn-context'&&c.url.endsWith('/production-learning-analysis')).length,1);
}));
