// Read-only by default. Install before deploying DBK183I. Never changes payment status.
const {neon}=require('@neondatabase/serverless');
async function main(){
 const u=new URL(process.env.DATABASE_URL||'');
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='ep-steep-scene-bausr4ct-pooler.c-8.eu-central-1.aws.neon.tech'||u.pathname!=='/neondb')throw Error('PINNED_PRODUCTION_DATABASE_REQUIRED');
 const sql=neon(u.toString());
 if(process.argv.includes('--install'))await sql.transaction([
   sql`ALTER TABLE public.dbk36_wa_prod_payment_orders ADD COLUMN IF NOT EXISTS checkout_abandoned_at timestamptz`,
   sql`DROP INDEX IF EXISTS public.dbk36_prod_active_per_sender`,
   sql`CREATE UNIQUE INDEX dbk36_prod_active_per_sender ON public.dbk36_wa_prod_payment_orders(wa_id) WHERE checkout_abandoned_at IS NULL AND status IN ('quoted','starting','prompt_sent','review_required')`,
   sql`DROP INDEX IF EXISTS public.dbk178_active_per_payer`,
   sql`CREATE UNIQUE INDEX dbk178_active_per_payer ON public.dbk36_wa_prod_payment_orders ((coalesce(payer_phone,wa_id))) WHERE checkout_abandoned_at IS NULL AND status IN ('starting','prompt_sent','review_required')`,
   sql`CREATE INDEX IF NOT EXISTS dbk183i_abandoned_review ON public.dbk36_wa_prod_payment_orders(wa_id,checkout_abandoned_at DESC) WHERE checkout_abandoned_at IS NOT NULL AND status='review_required'`
 ]);
 const cols=await sql`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='dbk36_wa_prod_payment_orders' AND column_name='checkout_abandoned_at'`;
 const indexes=await sql`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='dbk36_wa_prod_payment_orders' AND indexname IN ('dbk36_prod_active_per_sender','dbk178_active_per_payer') ORDER BY indexname`;
 const installed=cols.length===1&&indexes.length===2&&indexes.every(i=>i.indexdef.includes('checkout_abandoned_at IS NULL'));
 console.log({abandonmentSchemaInstalled:installed});console.table(indexes);
 if(!installed&&process.argv.includes('--install'))throw Error('ABANDONMENT_SCHEMA_NOT_INSTALLED');
}
main().catch(e=>{console.error('DBK183I_SCHEMA_FAILED',String(e?.code||e?.name||'UNKNOWN'));process.exitCode=1;});
