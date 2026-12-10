import 'server-only';
import {neon} from '@neondatabase/serverless';
import {validMinimisedText} from '../../infra/dbk36/production-worker/dbk192a-learning.mjs';
export type LearningExample={key:string;thread:string;timestamp:number;direction:'customer'|'staff';text:string};
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const silentLearningEnabled=()=>process.env.DBK192A_SILENT_LEARNING_ENABLED==='YES'&&process.env.DBK186_PASSIVE_LEARNING_ENABLED==='YES';
export const shadowEnabled=()=>silentLearningEnabled()&&process.env.DBK192A_SHADOW_PREVIEW_ENABLED==='YES';
const db=()=>neon(process.env.DATABASE_URL!);
export function validateExamples(raw:unknown,now=Math.floor(Date.now()/1000)):LearningExample[]|null{
 if(!raw||typeof raw!=='object')return null;
 const o=raw as Record<string,unknown>,phone=process.env.DBK36_WA_PRODUCTION_PHONE_NUMBER_ID||'',cutoff=Number(process.env.DBK184_EC_MIN_TIMESTAMP||0);
 if(Object.keys(o).sort().join(',')!=='examples,phoneId,purpose'||o.purpose!=='dbk192a-learning'||!/^\d{8,25}$/.test(phone)||o.phoneId!==phone||!Number.isSafeInteger(cutoff)||cutoff<1000000000||!Array.isArray(o.examples)||!o.examples.length||o.examples.length>12)return null;
 const result:LearningExample[]=[];
 for(const e of o.examples){
  if(!e||typeof e!=='object'||Object.keys(e).sort().join(',')!=='direction,key,text,thread,timestamp'||!hex(e.key)||!hex(e.thread)||!Number.isSafeInteger(e.timestamp)||e.timestamp<cutoff||e.timestamp<now-86400||e.timestamp>now+300||!['customer','staff'].includes(e.direction)||!validMinimisedText(e.text))return null;
  result.push({key:e.key,thread:e.thread,timestamp:e.timestamp,direction:e.direction,text:e.text});
 }
 return result;
}
export async function recordExamples(examples:LearningExample[]){
 const sql=db();
 const rows=await sql`INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text)
 SELECT event_key,thread_key,to_timestamp(ts),direction,sample_text FROM jsonb_to_recordset(${JSON.stringify(examples.map(e=>({event_key:e.key,thread_key:e.thread,ts:e.timestamp,direction:e.direction,sample_text:e.text})))}::jsonb)
 AS x(event_key text,thread_key text,ts bigint,direction text,sample_text text) ON CONFLICT(event_key) DO NOTHING RETURNING event_key`;
 return rows.length;
}
export async function purgeExamples(){const sql=db();await sql`DELETE FROM public.dbk192a_learning_examples WHERE occurred_at<now()-interval '30 days'`;}
export async function reviewExamples(){
 const sql=db();
 const [counts,rows]=await sql.transaction([
 sql`SELECT count(*)::int AS messages,count(DISTINCT thread_key)::int AS threads,count(*) FILTER(WHERE direction='staff')::int AS staff FROM public.dbk192a_learning_examples WHERE occurred_at>=now()-interval '30 days' AND sample_text NOT LIKE '[context-v2] %'`,
 sql`WITH recent AS (SELECT thread_key,max(occurred_at) AS latest FROM public.dbk192a_learning_examples WHERE occurred_at>=now()-interval '30 days' AND sample_text NOT LIKE '[context-v2] %' GROUP BY thread_key HAVING count(*) FILTER(WHERE direction='customer')>0 AND count(*) FILTER(WHERE direction='staff')>0 ORDER BY latest DESC LIMIT 20)
 SELECT r.thread_key,e.event_key,e.direction,e.sample_text FROM recent r CROSS JOIN LATERAL (SELECT event_key,direction,sample_text,occurred_at FROM public.dbk192a_learning_examples WHERE thread_key=r.thread_key AND occurred_at>=now()-interval '30 days' ORDER BY occurred_at DESC,event_key DESC LIMIT 12) e ORDER BY r.latest DESC,r.thread_key,e.occurred_at,e.event_key`
 ]);
 return {counts:counts[0],rows:rows.filter(r=>validMinimisedText(r.sample_text)).map(r=>({thread:String(r.thread_key),key:String(r.event_key),direction:String(r.direction),text:String(r.sample_text)}))};
}
export async function shadowContext(key:string){
 if(!hex(key))return null;
 const sql=db();const rows=await sql`SELECT direction,sample_text,event_key FROM public.dbk192a_learning_examples WHERE thread_key=(SELECT thread_key FROM public.dbk192a_learning_examples WHERE event_key=${key} AND direction='customer' AND occurred_at>=now()-interval '30 days') AND occurred_at>=now()-interval '30 days' AND (occurred_at<(SELECT occurred_at FROM public.dbk192a_learning_examples WHERE event_key=${key}) OR event_key=${key}) ORDER BY occurred_at DESC,event_key DESC LIMIT 8`;
 if(!rows.length||!rows.every(r=>validMinimisedText(r.sample_text)))return null;
 return rows.reverse().map(r=>`${r.direction}: ${r.sample_text}`).join('\n');
}
