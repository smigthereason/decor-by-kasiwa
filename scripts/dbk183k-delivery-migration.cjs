/** Read-only by default. --install is a schema-only atomic migration; no payments or inventory writes. */
const {neon}=require('@neondatabase/serverless');
const definitions=require('./dbk183k-delivery-functions.json');
async function main(){
 const productionHost='ep-steep-scene-bausr4ct-pooler.c-8.eu-central-1.aws.neon.tech';
 const testBranch=process.argv.includes('--test-branch');
 const u=new URL((testBranch?process.env.DBK183K_TEST_DATABASE_URL:process.env.DATABASE_URL)||'');
 const endpoint=host=>host.split('.')[0].replace(/-pooler$/,'');
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.pathname!=='/neondb'||(testBranch?(!u.hostname.endsWith('.neon.tech')||endpoint(u.hostname)===endpoint(productionHost)):u.hostname!==productionHost))throw Error('PINNED_DATABASE_REQUIRED');
 const install=process.argv.includes('--install');
 const approveProduction=process.argv.includes('--approve-production-schema');
 if(approveProduction&&(testBranch||!install))throw Error('PRODUCTION_APPROVAL_REQUIRES_PRODUCTION_INSTALL');
 if(!testBranch&&install&&!approveProduction)throw Error('PRODUCTION_INSTALL_REQUIRES_EXPLICIT_APPROVAL');
 if(!testBranch&&install&&process.env.DBK183K_STANDARD_DELIVERY_PAYMENTS==='YES')throw Error('DISABLE_DELIVERY_PAYMENTS_BEFORE_SCHEMA_INSTALL');
 const sql=neon(u.toString());
 // No edits unless live definitions still match the supplied preflight, or the exact installed version.
 const state=await Promise.all(definitions.map(async d=>{const r=await sql`SELECT pg_get_functiondef(to_regprocedure(${d.signature})) AS definition`;const text=String(r[0]?.definition||'').trim();return {signature:d.signature,baseline:text===d.before,installed:text===d.after};}));
 const cols=await sql`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='dbk36_wa_prod_payment_orders' AND column_name IN ('delivery_fee_kes','delivery_location','delivery_county','delivery_confirmed_at') ORDER BY column_name`;
 const constraints=await sql`SELECT conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.dbk36_wa_prod_payment_orders'::regclass AND conname IN ('dbk36_wa_prod_payment_orders_fulfillment_mode_check','dbk183k_delivery_fields')`;
 const ready=state.every(x=>x.installed)&&cols.length===4&&constraints.some(x=>x.conname==='dbk183k_delivery_fields');
 console.log({functions:state,deliveryColumns:cols.length,installed:ready,constraints});
 if(!process.argv.includes('--install')){if(!state.every(x=>x.baseline||x.installed))throw Error('LIVE_DEFINITION_DRIFT');return;}
 if(ready)return;
 if(!state.every(x=>x.baseline)||cols.length!==0||constraints.length!==1||constraints[0].conname!=='dbk36_wa_prod_payment_orders_fulfillment_mode_check'||!constraints[0].definition.includes("fulfillment_mode = 'pickup'"))throw Error('LIVE_SCHEMA_DRIFT_NO_CHANGES');
 const guards=definitions.map(d=>`IF btrim(pg_get_functiondef(to_regprocedure('${d.signature}')), E' \\n\\r\\t') IS DISTINCT FROM $baseline$${d.before}$baseline$ THEN RAISE EXCEPTION 'DBK183K_LIVE_DEFINITION_DRIFT'; END IF;`).join('\n');
 // The identifiers and function definitions below are fixed, reviewed source files, not user input.
 await sql.transaction([
   sql.query("SET LOCAL lock_timeout = '5s'",[]),
   sql.query('LOCK TABLE public.dbk36_wa_prod_payment_orders IN ACCESS EXCLUSIVE MODE',[]),
   sql.query(`DO $guard$ BEGIN ${guards} END; $guard$`,[]),
   sql`ALTER TABLE public.dbk36_wa_prod_payment_orders ADD COLUMN delivery_fee_kes integer NOT NULL DEFAULT 0, ADD COLUMN delivery_location text, ADD COLUMN delivery_county text, ADD COLUMN delivery_confirmed_at timestamptz`,
   sql`ALTER TABLE public.dbk36_wa_prod_payment_orders DROP CONSTRAINT dbk36_wa_prod_payment_orders_fulfillment_mode_check`,
   sql`ALTER TABLE public.dbk36_wa_prod_payment_orders ADD CONSTRAINT dbk183k_delivery_fields CHECK ((fulfillment_mode='pickup' AND delivery_fee_kes=0 AND delivery_location IS NULL AND delivery_county IS NULL AND delivery_confirmed_at IS NULL) OR (fulfillment_mode='delivery' AND delivery_fee_kes BETWEEN 1 AND 100000 AND amount_kes>delivery_fee_kes AND delivery_location IS NOT NULL AND length(btrim(delivery_location)) BETWEEN 1 AND 70 AND delivery_county IS NOT NULL AND length(btrim(delivery_county)) BETWEEN 1 AND 40 AND pickup_confirmed_at IS NULL AND (status NOT IN ('starting','prompt_sent','paid','review_required') OR delivery_confirmed_at IS NOT NULL)))`,
   ...definitions.map(d=>sql.query(d.after,[]))
 ]);
 console.log('DBK183K_DELIVERY_SCHEMA_INSTALLED. Feature flag remains disabled until separate approval.');
}
main().catch(e=>{console.error('DBK183K_DELIVERY_MIGRATION_FAILED',String(e?.code||e?.message||'UNKNOWN').slice(0,100));process.exitCode=1;});
