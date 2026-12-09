import {learningSignal} from './dbk186-learning.mjs';
import {minimiseLearningText,minimiseContextText} from './dbk192a-learning.mjs';
/** DBK-36 dedicated PRODUCTION WhatsApp perimeter. Never connects to staging Neon.
 * All payments/stock are handled by the verified main-Vercel backend.
 * Public WhatsApp and checkout gates are OFF until official number onboarding.
 */
const base='https://www.decorbykasiwa.co.ke';
const cache={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const error=(status=404)=>new Response('Not found',{status,headers:cache});
function configured(env){
  return env.DBK36_PRODUCTION_WORKER==='YES'&&env.DBK36_STAGING_WORKER!=='YES'&&
    env.DBK36_PRODUCTION_BACKEND_ORIGIN===base;
}
async function sign(ts,raw,secret){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${ts}.${raw}`));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function relay(raw,destination,env,extra={},timeout){
  if(!configured(env)||!env.DBK36_WA_PRODUCTION_BRIDGE_SECRET||
    env.DBK36_WA_PRODUCTION_BRIDGE_SECRET.length<32)return error(503);
  const ts=String(Math.floor(Date.now()/1000));
  const signature=await sign(ts,raw,env.DBK36_WA_PRODUCTION_BRIDGE_SECRET);
  const res=await fetch(base+destination,{
    method:'POST',headers:{'Content-Type':'application/json','x-dbk36-timestamp':ts,
      'x-dbk36-signature':signature,...extra},body:raw,redirect:'manual',...(timeout?{signal:AbortSignal.timeout(timeout)}:{}),
  });
  if(res.status>=300&&res.status<400)return error(502);
  return new Response(res.body,{status:res.status,headers:cache});
}
/** The public Meta bot is restricted to explicit test phones until cutover is approved. */
const onlyMeta=(env)=>env.DBK36_PRODUCTION_META_ENABLED==='YES' &&
  env.DBK36_PRODUCTION_YCLOUD_ENABLED!=='YES';
const digits=(value)=>String(value||'').replace(/[^0-9]/g,'');
const validPhone=(value)=>/^254(?:7|1)\d{8}$/.test(value);
const testPhones=(env)=>String(env.DBK36_META_TEST_NUMBERS||'').split(',')
  .map(digits).filter(validPhone);
const allowed=(number,env)=>env.DBK192A_HUMAN_INBOX_ENABLED==='YES'
  ?env.DBK36_META_PUBLIC_BOT==='NO'&&testPhones(env).includes(number)
  :env.DBK36_META_PUBLIC_BOT==='YES'||testPhones(env).includes(number);
function filterMetaInbound(raw,env,stats){
  let body;try{body=JSON.parse(raw);}catch{return null;}
  const expectedWaba=String(env.WHATSAPP_WABA_ID||'');
  const phoneId=String(env.WHATSAPP_PHONE_NUMBER_ID||'');
  if(!/^\d{8,25}$/.test(expectedWaba)||!/^\d{8,25}$/.test(phoneId)||
    body?.object!=='whatsapp_business_account'||!Array.isArray(body.entry))return null;
  const entry=[];
  for(const e of body.entry.slice(0,4)){
    if(!Array.isArray(e?.changes))continue;
    if(String(e?.id||'')!==expectedWaba){stats.wabaMismatch+=e.changes.reduce((n,c)=>n+(Array.isArray(c?.value?.messages)?c.value.messages.length:0),0);continue;}
    const changes=[];
    for(const c of e.changes.slice(0,4)){
      if(c?.field!=='messages')continue;
      if(String(c.value?.metadata?.phone_number_id||'')!==phoneId){stats.phoneMismatch+=Array.isArray(c.value?.messages)?c.value.messages.length:0;continue;}
      const messages=(Array.isArray(c.value.messages)?c.value.messages:[]).slice(0,15).filter(m=>{
        const from=String(m?.from||'');
        stats.received++;
        if(!validPhone(from)){stats.unsupportedSender++;return false;}
        if(!allowed(from,env)){stats.notAllowed++;return false;}
        if(!/^wamid\.[\w:=+/.-]{8,200}$/.test(String(m.id||''))){stats.invalidId++;return false;}
        if(!((m?.type==='text'&&typeof m?.text?.body==='string'&&Boolean(m.text.body.trim()))||(m?.type==='image'&&/^\d{5,30}$/.test(String(m.image?.id||''))))){stats.unsupportedMessage++;return false;}
        stats.forwarded++;return true;
      });
      if(messages.length)changes.push({field:'messages',value:{metadata:{phone_number_id:phoneId},messages}});
    }
    if(changes.length)entry.push({id:expectedWaba,changes});
  }
  return entry.length?{object:'whatsapp_business_account',entry}:null;
}
async function metaSigned(raw,header,secret){
  if(!secret||secret.length<20||!/^sha256=[a-f0-9]{64}$/.test(header||''))return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(header.slice(7).match(/../g).map(h=>parseInt(h,16)));
  return crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(raw));
}
// DBK184: Managed forwarding uses its own secret, never the old Meta app secret.
const ecEnabled=env=>onlyMeta(env)&&env.DBK184_EC_ENABLED==='YES';
async function readEcBody(req){
  const limit=3*1024*1024;
  if(Number(req.headers.get('content-length'))>limit||!req.body)return null;
  const reader=req.body.getReader(),chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
    if(size>limit){await reader.cancel();return null;}chunks.push(value);}
  const body=new Uint8Array(size);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}return body;
}
async function ecSigned(raw,header,secret){
  const m=/^t=(\d{10}),v1=([a-f0-9]{64})$/.exec(header||'');
  if(!m||typeof secret!=='string'||secret.length<24||Math.abs(Date.now()/1000-Number(m[1]))>300)return false;
  const prefix=new TextEncoder().encode(m[1]+'.'),signed=new Uint8Array(prefix.length+raw.length);
  signed.set(prefix);signed.set(raw,prefix.length);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(m[2].match(/../g).map(x=>parseInt(x,16))),signed);
}
async function receiveEc(req,env){
  const reject=(status,reason)=>{console.warn('DBK184_EC_REJECT',{status,reason});return error(status);};
  if(!ecEnabled(env))return reject(404,'feature_gate');
  if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return reject(415,'content_type');
  const raw=await readEcBody(req);if(!raw)return reject(413,'body_limit_or_empty');
  if(!await ecSigned(raw,req.headers.get('x-ec-signature'),env.DBK184_EC_FORWARD_SECRET))return reject(401,'signature_or_timestamp');
  let d;try{d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{return reject(400,'invalid_json');}
  const waba=String(env.WHATSAPP_WABA_ID||''),phoneId=String(env.WHATSAPP_PHONE_NUMBER_ID||''),connection=String(env.DBK184_EC_CONNECTION_ID||'');
  if(!/^\d{8,25}$/.test(waba)||!/^\d{8,25}$/.test(phoneId)||!connection)return reject(503,'connection_config');
  if(!d||d.connection?.id!==connection)return reject(403,'connection_id');
  if(String(d.connection?.waba_id)!==waba)return reject(403,'waba_id');
  if(String(d.connection?.phone_number_id)!==phoneId)return reject(403,'phone_id');
  if(typeof d.id!=='string'||d.id!==req.headers.get('x-ec-delivery')||d.event!==req.headers.get('x-ec-event'))return reject(400,'event_headers');
  const event=['messages','smb_message_echoes','history','smb_app_state_sync','account_update'].includes(d.event)?d.event:'other';
  const ack=(reason,counts={})=>{console.info('DBK184_EC_ACK',{event,reason,...counts});return Response.json({received:true,queued:false},{headers:cache});};
  // Never replay imported history, app-state updates, or delivery receipts as orders.
  if(!['messages','smb_message_echoes'].includes(d.event))return ack('non_message_event');
  const v=d.value;
  if(!v||String(v.metadata?.phone_number_id)!==phoneId)return reject(403,'metadata_phone_id');
  const field=d.event==='messages'?'messages':'message_echoes';
  const events=v[field]??[];if(!Array.isArray(events))return reject(400,'event_array');
  if(!events.length)return ack(Array.isArray(v.statuses)&&v.statuses.length?'delivery_status_only':'empty_event_array');
  const cutoff=String(env.DBK184_EC_MIN_TIMESTAMP||'');
  if(!/^\d{10}$/.test(cutoff))return reject(503,'cutover_config');
  const current=Math.floor(Date.now()/1000);
  const clean=[], human=[], learning=[], silent=[];
  const humanInbox=env.DBK192A_HUMAN_INBOX_ENABLED==='YES'&&env.DBK36_META_PUBLIC_BOT==='NO'&&testPhones(env).length>0;
  const silentEnabled=env.DBK192A_SILENT_LEARNING_ENABLED==='YES'&&env.DBK186_PASSIVE_LEARNING_ENABLED==='YES'&&env.DBK36_META_PUBLIC_BOT==='NO';
  const learningExcluded=new Set(String(env.DBK192A_LEARNING_EXCLUDED_NUMBERS||'').split(',').map(digits).filter(validPhone));
  const counts={received:events.length,invalidIdentity:0,notAllowed:0,invalidId:0,invalidTimestamp:0,preCutover:0,futureTimestamp:0,tooOld:0,unsupported:0};
  for(const m of events){
    const identity=String(d.event==='messages'?m?.from||'':m?.to||'');
    const timestamp=String(m?.timestamp||'');
    if(!validPhone(identity)){counts.invalidIdentity++;continue;}
    const replyAllowed=allowed(identity,env);
    if(!replyAllowed&&!humanInbox&&env.DBK186_PASSIVE_LEARNING_ENABLED!=='YES'){counts.notAllowed++;continue;}
    if(!/^wamid\.[\w:=+/.-]{8,200}$/.test(String(m?.id||''))){counts.invalidId++;continue;}
    if(!/^\d{10}$/.test(timestamp)){counts.invalidTimestamp++;continue;}
    if(Number(timestamp)<Number(cutoff)){counts.preCutover++;continue;}
    if(Number(timestamp)>current+300){counts.futureTimestamp++;continue;}
    if(current-Number(timestamp)>86400){counts.tooOld++;continue;}
    // Capture independent of the reply allowlist. Only validated, current text events.
    if(env.DBK186_PASSIVE_LEARNING_ENABLED==='YES'&&m.type==='text'){
      const signal=learningSignal(m.text?.body,d.event==='messages'?'customer':'staff');
      if(signal)learning.push({...signal,id:m.id,timestamp:Number(timestamp)});
    }
    if(!replyAllowed){
      if(silentEnabled&&!learningExcluded.has(identity)&&silent.length<24&&m.type==='text'&&learningSignal(m.text?.body,d.event==='messages'?'customer':'staff')){
        const text=env.DBK197_CONTEXT_LEARNING_ENABLED==='YES'?minimiseContextText(m.text?.body):minimiseLearningText(m.text?.body);
        if(text)silent.push({id:m.id,identity,timestamp:Number(timestamp),direction:d.event==='messages'?'customer':'staff',text});
      }
      counts.notAllowed++;if(!humanInbox)continue;
    }
    const destination=replyAllowed?clean:human;
    const before=destination.length;
    if(d.event==='messages'){
      if(m.type==='text'&&typeof m.text?.body==='string'&&m.text.body.trim())destination.push({id:m.id,from:identity,timestamp,type:'text',text:{body:m.text.body.slice(0,500)},context:m.context?.id?{id:String(m.context.id).slice(0,210)}:undefined});
      else if(m.type==='image'&&/^\d{5,30}$/.test(String(m.image?.id||'')))destination.push({id:m.id,from:identity,timestamp,type:'image',image:{id:String(m.image.id),caption:String(m.image.caption||'').slice(0,500)},context:m.context?.id?{id:String(m.context.id).slice(0,210)}:undefined});
      else if(!replyAllowed&&['audio','video','document','sticker','location','contacts','reaction','interactive','button','unsupported'].includes(m.type))destination.push({id:m.id,from:identity,timestamp,type:'text',text:{body:`[Customer ${m.type}]`}});
    }else{
      // Phone-originated replies are outbound records, never customer commands.
      const type=String(m.type||'unknown');
      const label=type==='text'&&typeof m.text?.body==='string'?m.text.body:
        (['image','video','document','audio','sticker','location','contacts','reaction'].includes(type)?`[Phone ${type}]`:'[Phone message]')+(typeof m[type]?.caption==='string'?' '+m[type].caption:'');
      if(label.trim())destination.push({id:m.id,to:identity,timestamp,type:'text',text:{body:label.slice(0,3500)}});
    }
    if(destination.length===before)counts.unsupported++;
  }
  const capture=async()=>{
    if(!learning.length)return;
    try{
      for(let i=0;i<learning.length;i+=40){
        const signals=await Promise.all(learning.slice(i,i+40).map(async ({id,...signal})=>({...signal,key:await sign('dbk186-learning',id,env.DBK36_WA_PRODUCTION_BRIDGE_SECRET)})));
        const body=JSON.stringify({purpose:'dbk186-learning',phoneId,signals});
        const result=await relay(body,'/api/whatsapp/production-learning',env,{},3000);
        if(!result.ok){console.warn('DBK186_CAPTURE_FAILED',{status:result.status});return;}
      }
      console.info('DBK186_CAPTURE_ACCEPTED',{count:learning.length});
    }catch{console.warn('DBK186_CAPTURE_FAILED',{reason:'relay'});}
  };
  // Independent best-effort learning path; never forward an identity, raw event or action.
  const captureSilent=async()=>{
    if(!silent.length||!env.DBK36_WA_PRODUCTION_BRIDGE_SECRET||env.DBK36_WA_PRODUCTION_BRIDGE_SECRET.length<32)return;
    try{
      for(let i=0;i<silent.length;i+=12){
        const examples=await Promise.all(silent.slice(i,i+12).map(async ({id,identity,timestamp,direction,text})=>({
          key:await sign('dbk192a-event',id,env.DBK36_WA_PRODUCTION_BRIDGE_SECRET),
          // Daily UTC rotation deliberately prevents persistent customer profiles.
          thread:await sign('dbk192a-thread-'+Math.floor(timestamp/86400),identity,env.DBK36_WA_PRODUCTION_BRIDGE_SECRET),
          timestamp,direction,text
        })));
        const res=await relay(JSON.stringify({purpose:'dbk192a-learning',phoneId,examples}),'/api/whatsapp/production-silent-learning',env,{},3000);
        if(!res.ok){console.warn('DBK192A_CAPTURE_FAILED',{status:res.status});return;}
      }
      console.info('DBK192A_CAPTURE_ACCEPTED',{count:silent.length});
    }catch{console.warn('DBK192A_CAPTURE_FAILED',{reason:'relay'});}
  };
  if(!clean.length&&!human.length){await Promise.all([capture(),captureSilent()]);return ack('filtered',counts);}
  console.info('DBK184_EC_INGRESS',{event,...counts,forwarded:clean.length});
  // Send bounded, independently idempotent batches. Return failure if any batch was not durable.
  try{
    for(let i=0;i<clean.length;i+=4){
      const body=JSON.stringify({object:'whatsapp_business_account',source:'easycoexistence',entry:[{id:waba,changes:[{field:d.event,value:{metadata:{phone_number_id:phoneId},[field]:clean.slice(i,i+4)}}]}]});
      const result=await relay(body,'/api/whatsapp/production-webhook',env);
      if(!result.ok){console.warn('DBK184_EC_RELAY',{event,status:result.status});return result;}
      const response=await result.json().catch(()=>null);
      console.info('DBK184_EC_RELAY',{event,status:result.status,accepted:typeof response?.accepted==='number'?response.accepted:null});
    }
    // Non-pilot traffic has a separate, storage-only backend route. A failed
    // durable write must be retried by the provider; no AI fallback is permitted.
    for(let i=0;i<human.length;i+=4){
      const body=JSON.stringify({object:'whatsapp_business_account',source:'easycoexistence',entry:[{id:waba,changes:[{field:d.event,value:{metadata:{phone_number_id:phoneId},[field]:human.slice(i,i+4)}}]}]});
      const result=await relay(body,'/api/whatsapp/production-human-inbox',env);
      if(!result.ok){console.warn('DBK192B_INBOX_FAILED',{event,status:result.status});return result;}
      const response=await result.json().catch(()=>null);
      console.info('DBK192B_INBOX_STORED',{event,accepted:response?.accepted??0,phoneEchoes:response?.phoneEchoes??0});
    }
    await Promise.all([capture(),captureSilent()]);
    return Response.json({received:true,queued:clean.length>0},{headers:cache});
  }catch{return reject(503,'relay_exception');}
}
// Only the production backend can request media. No public media proxy or caller-supplied URL.
const MEDIA_MAX=4*1024*1024;
async function downloadMetaImage(req,env){
  if(!onlyMeta(env))return error(503);
  const raw=await req.text(),ts=req.headers.get('x-dbk36-timestamp')||'',sig=req.headers.get('x-dbk36-signature')||'';
  const secret=env.DBK36_WA_PRODUCTION_BRIDGE_SECRET||'';
  if(raw.length>500||secret.length<32||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>45||!/^[a-f0-9]{64}$/.test(sig))return error(401);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const signature=Uint8Array.from(sig.match(/../g).map(x=>parseInt(x,16)));
  if(!await crypto.subtle.verify('HMAC',key,signature,new TextEncoder().encode(`${ts}.${raw}`)))return error(401);
  let data;try{data=JSON.parse(raw);}catch{return error(400);}
  if(data?.purpose!=='inbound-image'||typeof data.mediaId!=='string'||!/^\d{5,30}$/.test(data.mediaId))return error(400);
  const token=String(env.WHATSAPP_ACCESS_TOKEN||''),graph=String(env.WHATSAPP_GRAPH_VERSION||'v27.0'),phoneId=String(env.WHATSAPP_PHONE_NUMBER_ID||'');
  if(token.length<30||!/^v\d{2}\.\d{1,2}$/.test(graph)||!/^\d{8,25}$/.test(phoneId))return error(503);
  const headers={Authorization:`Bearer ${token}`};
  try{
    const meta=await fetch(`https://graph.facebook.com/${graph}/${data.mediaId}?phone_number_id=${phoneId}`,{headers,redirect:'manual',signal:AbortSignal.timeout(5000)});
    if(!meta.ok)return error(502);
    const info=await meta.json();
    if(!['image/jpeg','image/png'].includes(info.mime_type)||!Number.isSafeInteger(info.file_size)||info.file_size<1||info.file_size>MEDIA_MAX)return error(415);
    const url=new URL(info.url);
    if(url.protocol!=='https:'||url.hostname!=='lookaside.fbsbx.com'||url.username||url.password||url.port)return error(502);
    const res=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(7000)});
    if(!res.ok||res.headers.get('content-type')?.split(';')[0]!==info.mime_type||!res.body)return error(502);
    const reader=res.body.getReader();let length=0;const chunks=[];
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MEDIA_MAX){await reader.cancel();return error(413);}chunks.push(value);}
    if(length!==info.file_size)return error(502);
    const bytes=new Uint8Array(length);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength;}
    const jpeg=length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const png=length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
    if(info.mime_type==='image/jpeg'?!jpeg:!png)return error(415);
    if(typeof info.sha256==='string'&&/^[a-f0-9]{64}$/i.test(info.sha256)){
      const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');if(digest!==info.sha256.toLowerCase())return error(502);
    }
    return new Response(bytes,{headers:{...cache,'Content-Type':info.mime_type}});
  }catch{return error(502);}
}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(req.method==='GET'&&url.pathname==='/__dbk36/health')
      return Response.json({service:'dbk36-whatsapp-production',installed:configured(env),
        whatsappEnabled:onlyMeta(env),provider:onlyMeta(env)?'meta':'disabled',
        callbackEnabled:env.DBK36_PRODUCTION_MPESA_CALLBACK_ENABLED==='YES'},
        {headers:cache});
    if(!configured(env))return error();
    if(req.method==='POST'&&url.pathname==='/api/whatsapp/easycoexistence')return receiveEc(req,env);
    if(req.method==='POST'&&url.pathname==='/__dbk36/media')return downloadMetaImage(req,env);
    // PRIVATE outbound boundary. A verified HMAC from the production backend
    // is required. No public chatbot or YCloud fallback is permitted.
    if(req.method==='POST'&&url.pathname==='/__dbk36/send'){
      if(!onlyMeta(env))return error(503);
      const raw=await req.text();
      if(raw.length>6000)return error(413);
      const ts=req.headers.get('x-dbk36-timestamp')||'';
      const sig=req.headers.get('x-dbk36-signature')||'';
      const secret=env.DBK36_WA_PRODUCTION_BRIDGE_SECRET||'';
      if(secret.length<32||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>45||
        !/^[a-f0-9]{64}$/.test(sig))return error(401);
      const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
        {name:'HMAC',hash:'SHA-256'},false,['verify']);
      const signature=Uint8Array.from(sig.match(/../g).map(x=>parseInt(x,16)));
      if(!await crypto.subtle.verify('HMAC',key,signature,new TextEncoder().encode(`${ts}.${raw}`)))return error(401);
      let data;try{data=JSON.parse(raw);}catch{return error(400);}
      const to=String(data?.to||'');
      if(!validPhone(to)||!allowed(to,env)||typeof data.text!=='string'||
        !data.text.trim()||data.text.length>3500)return error(validPhone(to)?403:400);
      const phoneId=String(env.WHATSAPP_PHONE_NUMBER_ID||'');
      const token=String(env.WHATSAPP_ACCESS_TOKEN||'');
      const graph=String(env.WHATSAPP_GRAPH_VERSION||'v27.0');
      if(!/^\d{8,25}$/.test(phoneId)||token.length<30||!/^v\d{2}\.\d{1,2}$/.test(graph))return error(503);
      try{
        const result=await fetch(`https://graph.facebook.com/${graph}/${phoneId}/messages`,{
          method:'POST',redirect:'manual',
          headers:{'Authorization':`Bearer ${token}`,'Content-Type':'application/json'},
          body:JSON.stringify({messaging_product:'whatsapp',...(!ecEnabled(env)?{messaging_account_id:env.WHATSAPP_WABA_ID}:{}),recipient_type:'individual',
            to,/* DBK155_META_IMAGE_PAYLOAD */ ...(() => {
          if (data.imageUrl === undefined) return {type:'text',text:{preview_url:false,body:data.text}};
          if (typeof data.imageUrl !== 'string' || data.imageUrl.length > 1500 || data.text.length > 1024) throw new Error('DBK155_MEDIA_INVALID');
          const image = new URL(data.imageUrl);
          if (image.protocol !== 'https:' || image.hostname !== 'cdn.sanity.io' || image.username || image.password || image.port || !image.pathname.startsWith('/images/')) throw new Error('DBK155_MEDIA_INVALID');
          return {type:'image',image:{link:image.toString(),caption:data.text}};
        })()}),
        });
        const response=await result.json().catch(()=>null);
        if(!result.ok){
          // Deliberately omit recipient, token, and message body from logs.
          console.log('DBK36_META_SEND_REJECTED',JSON.stringify({
            httpStatus:result.status,errorCode:Number(response?.error?.code)||null}));
          return error(502);
        }
        // An HTTP 200 without a Meta message ID is not a confirmed acceptance.
        if(!/^wamid\./.test(String(response?.messages?.[0]?.id||'')))return error(502);
        return Response.json({sent:true,messageId:response.messages[0].id},{headers:cache});
      }catch{return error(502);}
    }
    if(req.method==='POST'&&url.pathname==='/api/whatsapp/stk/callback'){
      if(env.DBK36_PRODUCTION_MPESA_CALLBACK_ENABLED!=='YES')return error();
      const raw=await req.text();
      if(raw.length>32768)return error(413);
      try{return await relay(raw,'/api/whatsapp/production-callback',env);}
      catch{return error(503);}
    }
    if(url.pathname==='/api/whatsapp/webhook'){
      if(!onlyMeta(env)||ecEnabled(env))return error();
      if(req.method==='GET'){
        const expected=env.WHATSAPP_VERIFY_TOKEN||'';
        const challenge=url.searchParams.get('hub.challenge')||'';
        if(expected.length<24||url.searchParams.get('hub.mode')!=='subscribe'||
          url.searchParams.get('hub.verify_token')!==expected||challenge.length>200||!challenge)
          return error(403);
        return new Response(challenge,{status:200,headers:cache});
      }
      if(req.method==='POST'){
        const raw=await req.text();
        if(raw.length>45000)return error(413);
        const sig=req.headers.get('x-hub-signature-256')||'';
        if(!await metaSigned(raw,sig,env.WHATSAPP_APP_SECRET))return error(401);
        const stats={received:0,forwarded:0,wabaMismatch:0,phoneMismatch:0,unsupportedSender:0,notAllowed:0,invalidId:0,unsupportedMessage:0};
        const permitted=filterMetaInbound(raw,env,stats);
        if(stats.received||stats.wabaMismatch||stats.phoneMismatch)console.info('DBK177_META_INGRESS',stats);
        // Acknowledge signed delivery/status webhooks even when bot is restricted.
        if(!permitted)return Response.json({received:true,queued:false},{headers:cache});
        try{const response=await relay(JSON.stringify(permitted),'/api/whatsapp/production-webhook',env);console.info('DBK177_META_RELAY',{status:response.status,forwarded:stats.forwarded});return response;}
        catch{console.warn('DBK177_META_RELAY_FAILED');return error(503);}
      }
    }
    return error();
  },
  async scheduled(event,env){
    if(!configured(env))return;
    // Retention remains active when capture is switched off. Failure must not affect commerce jobs.
    if(event.cron==='*/30 * * * *'){
      try{const res=await relay('{"purpose":"dbk192a-purge"}','/api/whatsapp/production-silent-learning',env,{},3000);
        if(!res.ok)console.warn('DBK192A_PURGE_FAILED',{status:res.status});
      }catch{console.warn('DBK192A_PURGE_FAILED',{reason:'relay'});}
      try{const res=await relay('{"job":"purge-context"}','/api/whatsapp/production-learning-analysis',env,{},3000);
        if(!res.ok)console.warn('DBK197_PURGE_DEFERRED',{status:res.status});
      }catch{console.warn('DBK197_PURGE_DEFERRED',{reason:'relay'});}
    }
    if(event.cron==='*/30 * * * *'&&env.DBK36_PRODUCTION_CATALOGUE_REFRESH_ENABLED==='YES'){
      const res=await relay('{"job":"catalogue"}','/api/whatsapp/production-catalogue',env);
      if(!res.ok)throw new Error('DBK36_PRODUCTION_CATALOGUE_REFRESH_DEFERRED');
    }
    if(event.cron==='*/5 * * * *'&&onlyMeta(env)&&
       env.DBK36_PRODUCTION_MESSAGE_RECOVERY_ENABLED==='YES'){
      const res=await relay('{"job":"messages"}','/api/whatsapp/production-queue',env);
      if(!res.ok)throw new Error('DBK36_PRODUCTION_MESSAGE_RECOVERY_DEFERRED');
    }
    if(event.cron==='*/5 * * * *'&&env.DBK36_PRODUCTION_RECONCILE_ENABLED==='YES'){
      const res=await relay('{"job":"recover"}','/api/whatsapp/production-reconcile',env);
      if(!res.ok)throw new Error('DBK36_PRODUCTION_RECONCILIATION_DEFERRED');
    }
    // The analysis job is bounded, signed, and never shares a commerce queue.
    // It runs after the existing scheduled duties and cannot fail them.
    if(event.cron==='*/5 * * * *'&&env.DBK197_CONTEXT_LEARNING_ENABLED==='YES'&&env.DBK192A_SILENT_LEARNING_ENABLED==='YES'&&env.DBK186_PASSIVE_LEARNING_ENABLED==='YES'&&env.DBK36_META_PUBLIC_BOT==='NO'&&testPhones(env).length>0){
      try{const res=await relay('{"job":"learn-context"}','/api/whatsapp/production-learning-analysis',env,{},50000);
        if(!res.ok)console.warn('DBK197_ANALYSIS_DEFERRED',{status:res.status});
      }catch{console.warn('DBK197_ANALYSIS_DEFERRED',{reason:'relay'});}
    }
  },
};
