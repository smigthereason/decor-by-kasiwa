import {NextResponse} from 'next/server';
import {signedInternalRequest} from '@/lib/whatsapp/dbk36-production-auth';
import {analyseLearningBatch,contextLearningEnabled,purgeContextLearning} from '@/lib/whatsapp/dbk197-context-learning';
import {backgroundAnalysisEnabled} from '@/lib/whatsapp/dbk202-ai-budget';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=60;
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function POST(req:Request){
 if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return out({error:'CONTENT_TYPE_DENIED'},415);
 const raw=await req.text();if(!signedInternalRequest(req.headers,raw))return out({error:'SERVICE_AUTH_DENIED'},403);
 try{
  if(raw==='{"job":"purge-context"}'){await purgeContextLearning();return out({purged:true});}
  if(raw!=='{"job":"learn-context"}')return out({error:'INVALID_JOB'},400);
  if(!contextLearningEnabled())return out({error:'LEARNING_DISABLED'},404);
  if(!backgroundAnalysisEnabled())return out({enabled:false,processed:0,paused:true});
  await purgeContextLearning();return out(await analyseLearningBatch());
 }catch{return out({error:'ANALYSIS_UNAVAILABLE'},503);}
}
