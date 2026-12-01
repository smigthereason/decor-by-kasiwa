const {neon}=require('@neondatabase/serverless');
async function main(){
 const reference=String(process.argv[2]||'').toUpperCase();
 if(!/^DBKWA[A-F0-9]{7}$/.test(reference))throw Error('VALID_ORDER_REFERENCE_REQUIRED');
 const u=new URL(process.env.DATABASE_URL||'');
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='ep-steep-scene-bausr4ct-pooler.c-8.eu-central-1.aws.neon.tech'||u.pathname!=='/neondb')throw Error('PINNED_PRODUCTION_DATABASE_REQUIRED');
 const sql=neon(u.toString());
 const rows=await sql`SELECT o.reference,o.amount_kes,o.status,o.last_error_code,o.created_at,o.updated_at,
 (o.checkout_id IS NOT NULL) AS checkout_id_present,(o.merchant_id IS NOT NULL) AS merchant_id_present,
 EXISTS(SELECT 1 FROM public.dbk36_wa_prod_callback_inbox cb WHERE cb.checkout_id=o.checkout_id AND cb.merchant_id=o.merchant_id) AS matching_callback_present,
 c.mode,(c.staff_owner_id IS NOT NULL) AS staff_assigned,(c.reply_lock IS NOT NULL) AS reply_locked,c.reply_locked_at,c.staff_review_reason
 FROM public.dbk36_wa_prod_payment_orders o LEFT JOIN public.dbk36_wa_conversations c ON c.wa_id=o.wa_id WHERE o.reference=${reference}`;
 console.table(rows);
 const inbound=await sql`SELECT m.status,m.message_type,m.attempts,m.last_error,m.created_at,m.updated_at
 FROM public.dbk36_wa_messages m JOIN public.dbk36_wa_prod_payment_orders o ON o.wa_id=m.wa_id
 WHERE o.reference=${reference} AND m.direction='in' ORDER BY m.created_at DESC LIMIT 12`;
 console.table(inbound);
 console.log('READ ONLY: no payment or conversation state changed.');
}
main().catch(e=>{console.error('DBK183F_DIAGNOSTIC_FAILED',String(e?.code||e?.name||'UNKNOWN'));process.exitCode=1;});
