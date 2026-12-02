import {NextResponse} from 'next/server';
import {getApiStaff} from '@/lib/auth/api-authorization';
import {passiveLearningEnabled,learningSummary} from '@/lib/whatsapp/dbk186-learning';
export const runtime='nodejs';export const dynamic='force-dynamic';
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store, private'}});
export async function GET(){
 try{const staff=await getApiStaff(['ADMIN']);if(!staff.ok)return out({error:'ACCESS_DENIED'},staff.status);
 const enabled=passiveLearningEnabled();return out({enabled,rows:enabled?await learningSummary():[]});
 }catch{return out({error:'LEARNING_UNAVAILABLE'},503);}
}
