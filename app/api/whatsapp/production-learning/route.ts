import {NextResponse} from 'next/server';
import {signedInternalRequest} from '@/lib/whatsapp/dbk36-production-auth';
import {passiveLearningEnabled,validateLearning,recordLearning} from '@/lib/whatsapp/dbk186-learning';
export const runtime='nodejs';export const dynamic='force-dynamic';
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function POST(req:Request){
 if(!passiveLearningEnabled())return out({error:'LEARNING_DISABLED'},404);
 if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return out({error:'CONTENT_TYPE_DENIED'},415);
 const raw=await req.text();if(!signedInternalRequest(req.headers,raw))return out({error:'SERVICE_AUTH_DENIED'},403);
 let signals;try{signals=validateLearning(JSON.parse(raw));}catch{return out({error:'INVALID_SIGNALS'},400);}
 if(!signals)return out({error:'INVALID_SIGNALS'},400);
 try{return out({accepted:await recordLearning(signals)});}catch{return out({error:'LEARNING_UNAVAILABLE'},503);}
}
