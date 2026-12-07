import {NextResponse} from 'next/server';
import {signedInternalRequest} from '@/lib/whatsapp/dbk36-production-auth';
import {silentLearningEnabled,validateExamples,recordExamples,purgeExamples} from '@/lib/whatsapp/dbk192a-learning';
export const runtime='nodejs';export const dynamic='force-dynamic';
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function POST(req:Request){
 if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return out({error:'CONTENT_TYPE_DENIED'},415);
 const raw=await req.text();if(!signedInternalRequest(req.headers,raw))return out({error:'SERVICE_AUTH_DENIED'},403);
 let body;try{body=JSON.parse(raw);}catch{return out({error:'INVALID_JSON'},400);}
 try{
  if(body&&Object.keys(body).length===1&&body.purpose==='dbk192a-purge'){await purgeExamples();return out({purged:true});}
  if(!silentLearningEnabled())return out({error:'LEARNING_DISABLED'},404);
  const examples=validateExamples(body);if(!examples)return out({error:'INVALID_EXAMPLES'},400);
  return out({accepted:await recordExamples(examples)});
 }catch{return out({error:'LEARNING_UNAVAILABLE'},503);}
}
