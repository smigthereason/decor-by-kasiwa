import {NextRequest,NextResponse} from 'next/server';
import {getApiStaff} from '@/lib/auth/api-authorization';
import {silentLearningEnabled,shadowEnabled,reviewExamples,shadowContext} from '@/lib/whatsapp/dbk192a-learning';
import {contextLearningSummary} from '@/lib/whatsapp/dbk197-context-learning';
import {answerKnowledge} from '@/lib/whatsapp/dbk155-knowledge';
export const runtime='nodejs';export const dynamic='force-dynamic';
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'}});
export async function GET(){try{
 const staff=await getApiStaff(['ADMIN']);if(!staff.ok)return out({error:'ACCESS_DENIED'},staff.status);
 const enabled=silentLearningEnabled();return out({enabled,shadow:shadowEnabled(),contextLearning:await contextLearningSummary(),...(enabled?await reviewExamples():{counts:{messages:0,threads:0,staff:0},rows:[]})});
}catch{return out({error:'LEARNING_UNAVAILABLE'},503);}}
// On-demand informational shadow preview only. No customer-facing send or transaction functions.
export async function POST(req:NextRequest){try{
 const staff=await getApiStaff(['ADMIN']);if(!staff.ok)return out({error:'ACCESS_DENIED'},staff.status);
 if(!shadowEnabled())return out({error:'SHADOW_DISABLED'},404);
 if(req.headers.get('origin')!==req.nextUrl.origin||req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return out({error:'ORIGIN_DENIED'},403);
 const raw=await req.text();if(raw.length>200)return out({error:'INVALID_PREVIEW'},400);
 let body;try{body=JSON.parse(raw);}catch{return out({error:'INVALID_PREVIEW'},400);}
 if(!body||Object.keys(body).sort().join(',')!=='key'||typeof body.key!=='string'||! /^[a-f0-9]{64}$/.test(body.key))return out({error:'INVALID_PREVIEW'},400);
 const context=await shadowContext(body.key);if(!context)return out({error:'EXAMPLE_NOT_FOUND'},404);
 // Preserve the selected turn at the end of the 500-character informational preview input.
 const answer=await answerKnowledge(context.slice(-500));return answer?out({answer}):out({error:'PREVIEW_UNAVAILABLE'},503);
}catch{return out({error:'PREVIEW_UNAVAILABLE'},503);}}
