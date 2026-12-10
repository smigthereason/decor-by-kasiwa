import 'server-only';
import {neon} from '@neondatabase/serverless';
// Only developer-authored style rules may enter the runtime prompt. Never pass
// customer/staff text, prices, identities or business-policy claims from learning.
const rules = {
 clarify:'When a broad request lacks a necessary colour, size or design, ask one short clarifying question instead of sending a long menu. Never ask again for a detail already provided.',
 photo:'If a product cannot be identified from its description, ask for a photo or screenshot only when it would help. Do not ask for a photo already supplied.',
 check:'When a fact cannot be verified, acknowledge uncertainty briefly and offer a useful next step. Do not claim a check or staff handover occurred.',
 options:'Offer a small number of relevant verified choices, not an unrelated product or mandatory command.',
} as const;
type Cue=keyof typeof rules;
export type LearnedGuidance={cue:Cue;rule:string;groups:number}[];
export const learnedStyleEnabled=()=>!(process.env.DBK199_DYNAMIC_LEARNING_ENABLED==='YES'&&process.env.DBK199_LEARNING_POLICY_APPROVED==='YES')&&process.env.DBK195_LEARNED_STYLE_ENABLED==='YES'&&process.env.DBK192A_SILENT_LEARNING_ENABLED==='YES'&&process.env.DBK186_PASSIVE_LEARNING_ENABLED==='YES';
export function deriveGuidance(rows:readonly Record<string,unknown>[]):LearnedGuidance{
 const result:LearnedGuidance=[];
 for(const cue of Object.keys(rules) as Cue[]){
  const row=rows.find(r=>r.cue===cue);const n=Number(row?.groups);
  if(Number.isSafeInteger(n)&&n>=3&&n<=5000)result.push({cue,rule:rules[cue],groups:n});
 }
 return result.sort((a,b)=>b.groups-a.groups||a.cue.localeCompare(b.cue));
}
let cached:{expires:number;guidance:LearnedGuidance}|undefined;
let pending:Promise<LearnedGuidance>|undefined;
export async function getLearnedGuidance():Promise<LearnedGuidance>{
 if(!learnedStyleEnabled())return [];
 if(cached&&cached.expires>Date.now())return cached.guidance;
 if(pending)return pending;
 pending=(async()=>{try{
  const sql=neon(process.env.DATABASE_URL!,{fetchOptions:{signal:AbortSignal.timeout(1500)}});
  // Bounded, already-filtered examples. Only aggregate counts leave the DB.
  // Count distinct daily groups, not repeated words or arbitrary instructions.
  const rows=await sql`WITH recent AS (
   SELECT thread_key,event_key,direction,occurred_at,sample_text FROM public.dbk192a_learning_examples
   WHERE occurred_at>=now()-interval '30 days' ORDER BY occurred_at DESC,event_key DESC LIMIT 5000
  ), first_customer AS (
   SELECT thread_key,min(occurred_at) AS first_at FROM recent WHERE direction='customer' GROUP BY thread_key
  ), paired AS (
   SELECT s.thread_key,s.sample_text FROM recent s JOIN first_customer c ON c.thread_key=s.thread_key
   WHERE s.direction='staff' AND c.first_at<s.occurred_at
  ), cues AS (
   SELECT thread_key,'clarify' AS cue FROM paired WHERE sample_text ~* '(^| )(which|what|gani|rangi)( |$)' AND sample_text ~* '(^| )(colour|color|size|rangi|design)( |$)'
   UNION ALL SELECT thread_key,'photo' FROM paired WHERE sample_text ~* '(^| )(send|share|tuma|nitumie)( |$)' AND sample_text ~* '(^| )(photo|picture|screenshot|picha)( |$)'
   UNION ALL SELECT thread_key,'check' FROM paired WHERE sample_text ~* '(^| )(check|confirm)( |$)'
   UNION ALL SELECT thread_key,'options' FROM paired WHERE sample_text ~* '(^| )(options|alternatives|designs)( |$)'
  ) SELECT cue,count(DISTINCT thread_key)::int AS groups FROM cues GROUP BY cue`;
  const guidance=deriveGuidance(rows);cached={guidance,expires:Date.now()+60000};
  console.info('DBK195_LEARNED_GUIDANCE',guidance.map(({cue,groups})=>({cue,groups})));return guidance;
 }catch{console.warn('DBK195_LEARNED_GUIDANCE_UNAVAILABLE');return [];}})().finally(()=>{pending=undefined;});
 return pending;
}
