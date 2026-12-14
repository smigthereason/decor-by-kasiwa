import 'server-only';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash,randomUUID} from 'node:crypto';
import {neon} from '@neondatabase/serverless';

// USD per million tokens (equivalently microdollars per token). Conservative
// cache-write ceiling for Luna/Sol; actual cost is an estimate, not an invoice.
const rates:Record<string,{input:number;output:number;cached:number;write:number}>={
 'gpt-6-luna':{input:.10,output:.50,cached:.01,write:.25},
 'gpt-6.2-sol':{input:2,output:10,cached:.10,write:5},
 'gpt-4.1-mini':{input:.40,output:1.60,cached:.10,write:.40},
 'text-embedding-3-small':{input:.02,output:0,cached:.02,write:.02},
};
export type AiOperation='shopping'|'county'|'vision'|'vision_compare'|'knowledge'|'intro'|'learning'|'learning_embedding'|'retrieval_embedding';
const scope=new AsyncLocalStorage<{id:string;blocked:boolean;calls:Map<AiOperation,number>;seen:Set<string>}>();
export const withAiMessage=<T>(id:string,fn:()=>Promise<T>)=>scope.run({id,blocked:false,calls:new Map(),seen:new Set()},fn);
export const aiMessageBlocked=()=>scope.getStore()?.blocked===true;
export const budgetEnabled=()=>process.env.DBK202_AI_BUDGET_ENABLED==='YES';
export const backgroundAnalysisEnabled=()=>process.env.DBK202_BACKGROUND_ANALYSIS_ENABLED!=='NO'&&(!budgetEnabled()||process.env.DBK202_BACKGROUND_ANALYSIS_ENABLED==='YES');
const learning=(op:AiOperation)=>op==='learning'||op==='learning_embedding';
const db=()=>neon(process.env.DATABASE_URL!,{fetchOptions:{signal:AbortSignal.timeout(5000)}});
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function positiveUSD(s:string|undefined){const v=Number(s);return Number.isFinite(v)&&v>0&&v<=10000?Math.floor(v*1e6):0;}
export function budgetConfig(){const daily=positiveUSD(process.env.DBK202_AI_DAILY_USD),total=positiveUSD(process.env.DBK202_AI_TOTAL_USD),key=process.env.DBK202_AI_BUDGET_ID||'';return daily&&total&&daily<=total&&/^[a-zA-Z0-9_-]{1,60}$/.test(key)?{daily,total,key}:null;}
export function reserveEstimate(body:Record<string,unknown>):number|null{
 const rate=Object.hasOwn(rates,String(body.model))?rates[String(body.model)]:null;if(!rate||!['default',undefined].includes(body.service_tier as string|undefined)||body.background||body.stream||body.previous_response_id||body.conversation)return null;
 // Avoid counting base64 as text; reserve generously for each visual. Only
 // existing read-only function tools are permitted, never billable hosted tools.
 if(Array.isArray(body.tools)&&body.tools.some(t=>t?.type!=='function'))return null;
 let images=0;const serialized=JSON.stringify(body,(k,v)=>{if(k==='image_url'){images++;return '[image]';}return v;});
 const input=Buffer.byteLength(serialized,'utf8')+512+8192*images;
 const output=body.model==='text-embedding-3-small'?0:Number(body.max_output_tokens);
 if(input>200000||!Number.isInteger(output)||output<0||output>10000||(!output&&body.model!=='text-embedding-3-small'))return null;
 return Math.max(1,Math.ceil(input*rate.write+output*rate.output));
}
const int=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
export function usageEstimate(model:string,data:unknown){
 const r=Object.hasOwn(rates,model)?rates[model]:null,u=(data as {usage?:Record<string,unknown>}|null)?.usage;if(!r||!u)return null;
 const input=int(u.input_tokens??u.prompt_tokens),output=model==='text-embedding-3-small'?0:int(u.output_tokens);if(input===null||output===null)return null;
 const details=u.input_tokens_details as Record<string,unknown>|undefined;
 const cached=Math.min(input,int(details?.cached_tokens)??0),reasoning=Math.min(output,int((u.output_tokens_details as Record<string,unknown>|undefined)?.reasoning_tokens)??0);
 // Use upper cache-write rate for uncached input, no assumed discount other
 // than reported cache reads. Reasoning tokens are included in output already.
 return {input,output,cached,reasoning,micros:Math.max(1,Math.ceil((input-cached)*r.write+cached*r.cached+output*r.output))};
}
function denied(op:AiOperation,reason:string){console.warn('DBK202_AI_BLOCKED',{operation:op,reason});const s=scope.getStore();if(s&&op!=='retrieval_embedding')s.blocked=true;return new Response(JSON.stringify({error:{code:reason}}),{status:429,headers:{'Content-Type':'application/json'}});}
export async function budgetedOpenAI(op:AiOperation,url:string,init:RequestInit):Promise<Response>{
 if(learning(op)&&!backgroundAnalysisEnabled())return denied(op,'learning_paused');
 if(!budgetEnabled())return fetch(url,init);
 if(!['https://api.openai.com/v1/responses','https://api.openai.com/v1/embeddings'].includes(url)||init.method!=='POST')return denied(op,'endpoint_denied');
 const config=budgetConfig();if(!config)return denied(op,'budget_config');
 let body:Record<string,unknown>;try{body=JSON.parse(String(init.body));if(!body||typeof body!=='object'||Array.isArray(body))throw Error();}catch{return denied(op,'invalid_body');}
 const model=String(body.model),reserved=reserveEstimate(body);
 if(reserved===null||(!learning(op)&&model==='gpt-6.2-sol'))return denied(op,'model_or_request_denied');
 const message=scope.getStore();let id:string=randomUUID();
 if(message){
  const max=op==='shopping'?3:1,seq=(message.calls.get(op)||0)+1,signature=digest(op+'\0'+String(init.body));
  if(seq>max||[...message.calls.values()].reduce((a,b)=>a+b,0)>=6||message.seen.has(signature))return denied(op,'message_call_limit');
  message.calls.set(op,seq);message.seen.add(signature);id=digest(message.id+'\0'+op+'\0'+seq);
 }
 let sql:ReturnType<typeof db>;
 try{sql=db();
  const row=await sql`SELECT public.dbk202_reserve_ai(${id},${config.key},${op},${model},${reserved},${config.daily},${config.total}) AS result`;
  if(row[0]?.result!=='ok')return denied(op,String(row[0]?.result||'budget_unavailable'));
 }catch{return denied(op,'budget_unavailable');}
 let response:Response;
 try{response=await fetch(url,init);}catch{console.warn('DBK202_AI_UNCERTAIN',{operation:op,model});try{await sql`SELECT public.dbk202_finish_ai(${id},NULL,NULL,NULL,NULL,NULL,0,60)`;}catch{/* reservation remains */}return denied(op,'request_uncertain');}
 let data:unknown;try{data=await response.clone().json();}catch{data=null;}
 const u=usageEstimate(model,data),error=(data as {error?:{code?:string;type?:string}}|null)?.error;
 const billing=response.status===401||response.status===403||response.status===429&&['insufficient_quota','credit_balance_exhausted','billing_hard_limit_reached','billing_not_active','usage_limit_reached'].some(code=>error?.code===code||error?.type===code);
 const transient=response.status===429||response.status>=500;
 try{
  // Unknown usage keeps the reservation (including timeouts/failed responses).
  // Never release an uncertain charge just to permit additional spend.
  await sql`SELECT public.dbk202_finish_ai(${id},${u?.micros??null},${u?.input??null},${u?.output??null},${u?.cached??null},${u?.reasoning??null},${response.status},${billing?900:transient?60:0})`;
 }catch{console.warn('DBK202_AI_ACCOUNTING_DEFERRED',{operation:op,model});}
 console.info('DBK202_AI_USAGE',{operation:op,model,status:response.status,...(u||{reserved,unknown:true})});
 if(!response.ok&&op!=='retrieval_embedding'&&message)message.blocked=true;
 return response;
}
