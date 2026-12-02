import 'server-only';
import {neon} from '@neondatabase/serverless';
const topics=['mirror','vase','flowers','wrapping','portrait','mat','glue','delivery','collection','wholesale','availability','size','price','other'] as const;
const cues=['check','options','clarify','welcome','photo','other','none'] as const;
export type LearningSignal={key:string;timestamp:number;direction:'customer'|'staff';topic:string;cue:string};
export const passiveLearningEnabled=()=>process.env.DBK186_PASSIVE_LEARNING_ENABLED==='YES';
export function validateLearning(raw:unknown,now=Math.floor(Date.now()/1000)):LearningSignal[]|null{
 if(!raw||typeof raw!=='object')return null;
 const o=raw as Record<string,unknown>;
 const phone=process.env.DBK36_WA_PRODUCTION_PHONE_NUMBER_ID||'';
 const cutoff=Number(process.env.DBK184_EC_MIN_TIMESTAMP||0);
 if(o.purpose!=='dbk186-learning'||!/^\d{8,25}$/.test(phone)||o.phoneId!==phone||!Number.isSafeInteger(cutoff)||cutoff<1000000000||!Array.isArray(o.signals)||!o.signals.length||o.signals.length>40)return null;
 const result:LearningSignal[]=[];
 for(const signal of o.signals){
   if(!signal||typeof signal!=='object'||Object.keys(signal).sort().join(',')!=='cue,direction,key,timestamp,topic'||
     typeof signal.key!=='string'||!/^[a-f0-9]{64}$/.test(signal.key)||!Number.isSafeInteger(signal.timestamp)||signal.timestamp<cutoff||signal.timestamp<now-86400||signal.timestamp>now+300||
     !['customer','staff'].includes(signal.direction)||!topics.includes(signal.topic)||!cues.includes(signal.cue)||(signal.direction==='customer'&&signal.cue!=='none'))return null;
   result.push({key:signal.key,timestamp:signal.timestamp,direction:signal.direction,topic:signal.topic,cue:signal.cue});
 }
 return result;
}
export async function recordLearning(signals:LearningSignal[]){
 const sql=neon(process.env.DATABASE_URL!);
 // Store categorical observations only, idempotent across webhook retries.
 const [,rows]=await sql.transaction([sql`DELETE FROM public.dbk186_learning_signals WHERE occurred_at<now()-interval '30 days'`,sql`INSERT INTO public.dbk186_learning_signals(event_key,occurred_at,direction,topic,cue)
 SELECT event_key,to_timestamp(ts),direction,topic,cue FROM jsonb_to_recordset(${JSON.stringify(signals.map(s=>({event_key:s.key,ts:s.timestamp,direction:s.direction,topic:s.topic,cue:s.cue})))}::jsonb)
 AS x(event_key text,ts bigint,direction text,topic text,cue text) ON CONFLICT(event_key) DO NOTHING RETURNING event_key`]);
 return rows.length;
}
export async function learningSummary(){
 const sql=neon(process.env.DATABASE_URL!);
 const rows=await sql`SELECT direction,topic,cue,count(*)::int AS observations FROM public.dbk186_learning_signals
 WHERE occurred_at>=now()-interval '30 days' GROUP BY direction,topic,cue ORDER BY observations DESC, direction,topic,cue`;
 return rows.map(r=>({direction:String(r.direction),topic:String(r.topic),cue:String(r.cue),observations:Number(r.observations)}));
}
