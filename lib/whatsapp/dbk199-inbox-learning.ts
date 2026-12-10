import 'server-only';
import {neon} from '@neondatabase/serverless';
import {createHmac} from 'node:crypto';
import {minimiseDynamicTurn} from '../../infra/dbk36/production-worker/dbk199-learning-privacy.mjs';

// Explicit independent gate. Never infer permission to reuse customer chats from coexistence.
export const dynamicLearningEnabled=()=>process.env.DBK199_DYNAMIC_LEARNING_ENABLED==='YES'&&process.env.DBK199_LEARNING_POLICY_APPROVED==='YES'&&process.env.DBK184_EC_QUEUE_MODE==='pilot'&&process.env.DBK192A_HUMAN_INBOX_ENABLED==='YES';
const phone=/^254[17]\d{8}$/;
const db=()=>neon(process.env.DATABASE_URL!,{fetchOptions:{signal:AbortSignal.timeout(3500)}});
const prefix='[context-v2] %';
const sign=(secret:string,purpose:string,value:string)=>createHmac('sha256',secret).update(purpose+'.'+value).digest('hex');
export function sourceIdentity(wa:string,bucket:string,secret:string){return sign(secret,'dbk199-thread',bucket+'.'+wa);}
export function sourceEvent(digest:string,secret:string){return sign(secret,'dbk199-event',digest);}
export function excludedNumbers(){return [...new Set([...(process.env.DBK184_EC_TEST_NUMBERS||'').split(','),...(process.env.DBK192A_LEARNING_EXCLUDED_NUMBERS||'').split(',')].map(x=>x.replace(/\D/g,'')).filter(x=>phone.test(x)))];}
// No raw inbox data goes into the analyst until locally minimised. The original
// inbox remains the source of truth, including human phone replies. This import
// has no send/order/payment tools; it writes only the isolated learning ledger.
export async function syncDynamicLearningSource(){
 if(!dynamicLearningEnabled())return {enabled:false,imported:0};
 const secret=process.env.DBK36_WA_PRODUCTION_BRIDGE_SECRET||'',cutoff=Number(process.env.DBK184_EC_MIN_TIMESTAMP||0),excluded=excludedNumbers();
 if(secret.length<32||!Number.isSafeInteger(cutoff)||cutoff<1000000000||!excluded.length)throw Error('DBK199_SOURCE_CONFIG');
 const sql=db();
 // Use UTC week buckets: retain consecutive days without permanent identity profiles.
 // Query only source fingerprints, counts and opaque customer identifiers locally.
 // Phone echoes only: AI, payment notices, and imported/replayed history are excluded.
 const groups=await sql`WITH events AS (
 SELECT wa_id,created_at AS at,'customer' AS direction,md5('customer:'||provider_message_id||':'||coalesce(message_text,'')||':'||coalesce(message_type,'')) AS digest FROM public.dbk36_wa_messages WHERE direction='in' AND provider_message_id IS NOT NULL AND status='done' AND created_at>=GREATEST(to_timestamp(${cutoff}),now()-interval '30 days') AND wa_id ~ '^254[17][0-9]{8}$' AND NOT (wa_id=ANY(${excluded}::text[]))
 UNION ALL SELECT wa_id,created_at,'staff',md5('staff:'||provider_message_id||':'||coalesce(message_text,'')) FROM public.dbk159_wa_outbound WHERE actor_id='PHONE_APP' AND status='accepted' AND provider_message_id IS NOT NULL AND created_at>=GREATEST(to_timestamp(${cutoff}),now()-interval '30 days') AND wa_id ~ '^254[17][0-9]{8}$' AND NOT (wa_id=ANY(${excluded}::text[]))
 ), buckets AS (SELECT *,date_trunc('week',at AT TIME ZONE 'UTC')::date::text AS bucket FROM events)
 SELECT wa_id,bucket,count(*)::int AS turns,(array_agg(digest ORDER BY digest))[1:161] AS digests,max(at)::text AS last_at FROM buckets GROUP BY wa_id,bucket
 HAVING min(at) FILTER(WHERE direction='customer')<max(at) FILTER(WHERE direction='staff') AND max(at)<now()-interval '10 minutes' ORDER BY max(at) DESC LIMIT 2001`;
 // Refuse to reconcile a partial metadata snapshot, rather than deleting valid rows.
 if(groups.length>2000){console.warn('DBK199_SOURCE_LIMIT',{groups:groups.length});throw Error('DBK199_SOURCE_LIMIT');}
 const existing=await sql`SELECT thread_key,array_agg(event_key ORDER BY event_key) AS keys FROM public.dbk192a_learning_examples WHERE sample_text LIKE ${prefix} GROUP BY thread_key`;
 const stored=new Map(existing.map(r=>[String(r.thread_key),(r.keys as string[]).slice().sort().join(',')]));
 const candidates=groups.map(g=>({wa:String(g.wa_id),bucket:String(g.bucket),turns:Number(g.turns),thread:sourceIdentity(String(g.wa_id),String(g.bucket),secret),keys:(g.digests as string[]).map(d=>sourceEvent(d,secret)).sort().join(',')}));
 const current=new Map(candidates.map(g=>[g.thread,g.keys]));
 // Remove source groups no longer eligible (opt-out, expiry or deletion). A group
 // undergoing a new active conversation is also temporarily excluded from retrieval.
 const obsolete=[...stored.keys()].filter(k=>current.get(k)!==stored.get(k));
 if(obsolete.length)await sql.transaction([sql`DELETE FROM public.dbk192a_learning_examples WHERE thread_key=ANY(${obsolete}::text[]) AND sample_text LIKE ${prefix}`,sql`DELETE FROM public.dbk197_learning_groups WHERE thread_key=ANY(${obsolete}::text[])`]);
 const pending=candidates.filter(g=>stored.get(g.thread)!==g.keys);
 const oversize=pending.filter(g=>g.turns>160).length,eligible=pending.filter(g=>g.turns<=160);
 // Alternate new material with backlog; never starve newly closed groups.
 const selected=Array.from(new Map([...eligible.slice(0,3),...eligible.slice(-3)].map(g=>[g.thread,g])).values());
 let imported=0,turns=0;
 await Promise.all(selected.map(async g=>{
  const rows=await sql`WITH events AS (
  SELECT created_at AS at,'customer' AS direction,message_text AS text,message_type,md5('customer:'||provider_message_id||':'||coalesce(message_text,'')||':'||coalesce(message_type,'')) AS digest FROM public.dbk36_wa_messages WHERE wa_id=${g.wa} AND direction='in' AND provider_message_id IS NOT NULL AND status='done' AND created_at>=GREATEST(to_timestamp(${cutoff}),now()-interval '30 days') AND date_trunc('week',created_at AT TIME ZONE 'UTC')::date=${g.bucket}::date
  UNION ALL SELECT created_at,'staff',message_text,'text',md5('staff:'||provider_message_id||':'||coalesce(message_text,'')) FROM public.dbk159_wa_outbound WHERE wa_id=${g.wa} AND actor_id='PHONE_APP' AND status='accepted' AND provider_message_id IS NOT NULL AND created_at>=GREATEST(to_timestamp(${cutoff}),now()-interval '30 days') AND date_trunc('week',created_at AT TIME ZONE 'UTC')::date=${g.bucket}::date
  ) SELECT * FROM events ORDER BY at,digest LIMIT 161`;
  const actual=rows.map(r=>sourceEvent(String(r.digest),secret)).sort().join(',');
  if(actual!==g.keys)return; // concurrent arrivals: retry next cycle
  const payload=rows.map(r=>({event_key:sourceEvent(String(r.digest),secret),thread_key:g.thread,occurred_at:new Date(String(r.at)).toISOString(),direction:r.direction,sample_text:minimiseDynamicTurn(String(r.text||''),{isImage:r.message_type==='image'})||'[context-v2] [private turn]'}));
  await sql.transaction([sql`DELETE FROM public.dbk192a_learning_examples WHERE thread_key=${g.thread} AND sample_text LIKE ${prefix}`,sql`INSERT INTO public.dbk192a_learning_examples(event_key,thread_key,occurred_at,direction,sample_text) SELECT event_key,thread_key,occurred_at,direction,sample_text FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb) AS x(event_key text,thread_key text,occurred_at timestamptz,direction text,sample_text text) ON CONFLICT(event_key) DO NOTHING`]);
  imported++;turns+=payload.length;
 }));
 console.info('DBK199_SOURCE_SYNC',{eligible_groups:groups.length,imported,turns,oversize});
 return {enabled:true,imported,turns,oversize};
}
