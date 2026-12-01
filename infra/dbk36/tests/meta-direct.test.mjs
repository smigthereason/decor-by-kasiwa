import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,webcrypto} from 'node:crypto';
import worker from '../production-worker/dbk36-prod-worker.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const url='https://dbk36-whatsapp-production.victor-dmaina.workers.dev';
const number='254707098723',bridge='b'.repeat(48),app='s'.repeat(40);
const env={DBK36_PRODUCTION_WORKER:'YES',DBK36_STAGING_WORKER:'NO',
 DBK36_PRODUCTION_BACKEND_ORIGIN:'https://www.decorbykasiwa.co.ke',
 DBK36_PRODUCTION_META_ENABLED:'YES',DBK36_PRODUCTION_YCLOUD_ENABLED:'NO',
 DBK36_META_PUBLIC_BOT:'NO',DBK36_META_TEST_NUMBERS:number,
 DBK36_WA_PRODUCTION_BRIDGE_SECRET:bridge,WHATSAPP_WABA_ID:'1659955715520682',
 WHATSAPP_PHONE_NUMBER_ID:'1485264144663755',WHATSAPP_GRAPH_VERSION:'v27.0',
 WHATSAPP_ACCESS_TOKEN:'EAA'+'T'.repeat(64),WHATSAPP_APP_SECRET:app,
 WHATSAPP_VERIFY_TOKEN:'long_random_verify_token_12345678'};
const post=(path,body,headers={})=>worker.fetch(new Request(url+path,{method:'POST',headers,body}),env);
const sign=(body)=>{const ts=String(Math.floor(Date.now()/1000));return {
 'x-dbk36-timestamp':ts,'x-dbk36-signature':createHmac('sha256',bridge).update(`${ts}.${body}`).digest('hex')};};
const inbound=(from=number,waba=env.WHATSAPP_WABA_ID,phone=env.WHATSAPP_PHONE_NUMBER_ID)=>JSON.stringify({
 object:'whatsapp_business_account',entry:[{id:waba,changes:[{field:'messages',value:{
 metadata:{phone_number_id:phone},messages:[{from,id:'wamid.HBgLMTIzNDU2Nzg5',type:'text',text:{body:'hello'}}]}}]}]});
const metaSig=body=>({'x-hub-signature-256':'sha256='+createHmac('sha256',app).update(body).digest('hex')});
async function mocked(fetchFn,fn){const old=globalThis.fetch;globalThis.fetch=fetchFn;
 try{await fn();}finally{globalThis.fetch=old;}}

test('Meta only and no YCloud webhook',async()=>{
 const health=await worker.fetch(new Request(url+'/__dbk36/health'),env);
 assert.equal((await health.json()).provider,'meta');
 assert.equal((await post('/api/whatsapp/ycloud-webhook','{}')).status,404);
});
test('both providers enabled fails closed',async()=>{
 env.DBK36_PRODUCTION_YCLOUD_ENABLED='YES';
 try{assert.equal((await post('/__dbk36/send','{}')).status,503);}
 finally{env.DBK36_PRODUCTION_YCLOUD_ENABLED='NO';}
});
test('Meta verifies the challenge but refuses bad verification token',async()=>{
 const good=`hub.mode=subscribe&hub.challenge=12345&hub.verify_token=${env.WHATSAPP_VERIFY_TOKEN}`;
 const result=await worker.fetch(new Request(url+'/api/whatsapp/webhook?'+good),env);
 assert.equal(await result.text(),'12345');
 const bad=await worker.fetch(new Request(url+'/api/whatsapp/webhook?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=wrong'),env);
 assert.equal(bad.status,403);
});
test('Meta inbound requires signature and filters unapproved sender, wrong WABA and phone',async()=>{
 assert.equal((await post('/api/whatsapp/webhook',inbound())).status,401);
 const calls=[];
 await mocked(async (uri,opts)=>{calls.push({url:String(uri),body:JSON.parse(opts.body)});return Response.json({accepted:1});},async()=>{
  assert.equal((await post('/api/whatsapp/webhook',inbound(),metaSig(inbound()))).status,200);
  for(const body of [inbound('254711111111'),inbound(number,'8888888888'),inbound(number,env.WHATSAPP_WABA_ID,'7777777777')]){
   const response=await post('/api/whatsapp/webhook',body,metaSig(body));
   assert.deepEqual(await response.json(),{received:true,queued:false});
  }
 });
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://www.decorbykasiwa.co.ke/api/whatsapp/production-webhook');
 assert.equal(calls[0].body.entry[0].changes[0].value.messages[0].from,number);
});
test('Meta outbound requires HMAC and recipient allowlist, rejects unsupported BSUID',async()=>{
 const raw=JSON.stringify({to:number,text:'Hi'});
 assert.equal((await post('/__dbk36/send',raw)).status,401);
 const denied=JSON.stringify({to:'254711111111',text:'Hi'});
 assert.equal((await post('/__dbk36/send',denied,sign(denied))).status,403);
 const bsuid=JSON.stringify({to:'KE.1234567890123456',text:'Hi'});
 assert.equal((await post('/__dbk36/send',bsuid,sign(bsuid))).status,400);
});
test('Meta send calls Graph API and requires returned wamid',async()=>{
 const raw=JSON.stringify({to:number,text:'Hello'});const calls=[];
 await mocked(async(uri,opts)=>{calls.push({uri:String(uri),payload:JSON.parse(opts.body)});
  return Response.json({messages:[{id:'wamid.HBgLMTIzNDU2Nzg5'}]});},async()=>{
  const response=await post('/__dbk36/send',raw,sign(raw));
  assert.deepEqual(await response.json(),{sent:true,messageId:'wamid.HBgLMTIzNDU2Nzg5'});
 });
 assert.equal(calls[0].uri,'https://graph.facebook.com/v27.0/1485264144663755/messages');
 assert.equal(calls[0].payload.to,number);
 await mocked(async()=>Response.json({error:{code:141006}},{status:400}),async()=>{
  assert.equal((await post('/__dbk36/send',raw,sign(raw))).status,502);
 });
 await mocked(async()=>Response.json({ok:true}),async()=>{
  assert.equal((await post('/__dbk36/send',raw,sign(raw))).status,502);
 });
});
