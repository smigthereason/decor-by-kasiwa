import {NextResponse,after} from 'next/server';
import {signedInternalRequest} from '@/lib/whatsapp/dbk36-production-auth';
import {recordProductionWhatsAppInbound} from '@/lib/whatsapp/dbk36-production-messages';
import {ensureInboundImage} from '@/lib/whatsapp/dbk166-inbound-media';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=60;
const out=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
/** Storage only; no shopping planner, queue, send, cart or payment action. */
export async function POST(req:Request){
 if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return out({error:'CONTENT_TYPE_DENIED'},415);
 const raw=await req.text();if(!signedInternalRequest(req.headers,raw))return out({error:'SERVICE_AUTH_DENIED'},403);
 if(process.env.DBK192A_HUMAN_INBOX_ENABLED!=='YES'||process.env.DBK184_EC_ENABLED!=='YES'||process.env.DBK184_EC_QUEUE_MODE!=='pilot')return out({error:'HUMAN_INBOX_DISABLED'},404);
 try{
  const result=await recordProductionWhatsAppInbound(JSON.parse(raw),true);
  if(result.humanImages.length)after(async()=>{await Promise.allSettled(result.humanImages.map(id=>ensureInboundImage(id)));});
  return out({accepted:result.accepted,phoneEchoes:result.phoneEchoes??0});
 }catch{console.warn('DBK192B_INBOX_STORE_FAILED');return out({error:'HUMAN_INBOX_NOT_DURABLE'},503);}
}
