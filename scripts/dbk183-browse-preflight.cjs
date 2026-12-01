const {neon}=require('@neondatabase/serverless');
async function main(){
 const u=new URL(process.env.DATABASE_URL||'');
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='ep-steep-scene-bausr4ct-pooler.c-8.eu-central-1.aws.neon.tech'||u.pathname!=='/neondb')throw Error('PINNED_PRODUCTION_DATABASE_REQUIRED');
 const sql=neon(u.toString());
 if(process.argv.includes('--install'))await sql`ALTER TABLE public.dbk155_wa_shortlists ADD COLUMN IF NOT EXISTS browse_context jsonb`;
 const columns=await sql`SELECT column_name,data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='dbk155_wa_shortlists' AND column_name='browse_context'`;
 console.log({browseContextInstalled:columns.some(x=>x.data_type==='jsonb')});
 const [row]=await sql`SELECT synced_at,products_json FROM public.dbk36_wa_catalogue_cache WHERE cache_key='ecommerce'`;
 const products=Array.isArray(row?.products_json)?row.products_json:[];
 console.log({syncedAt:row?.synced_at??null,catalogueCount:products.length,withImages:products.filter(p=>p.imageUrl).length});
 const interesting=products.filter(p=>/\b(?:pillows?|cushions?|vases?|dummy books?|decorative books?|faux books?)\b/i.test([p.name,p.category,...(p.searchTags||[])].join(' ')));
 console.table(interesting.map(p=>({name:p.name,sku:p.sku??'',category:p.category??'',price:p.price,stock:p.stockQuantity,image:!!p.imageUrl,variants:(p.variantOptions||[]).map(v=>`${v.label}: ${v.stockQuantity??'unknown'}`).join('; ')})));
 if(!columns.some(x=>x.data_type==='jsonb')&&process.argv.includes('--install'))throw Error('BROWSE_SCHEMA_NOT_INSTALLED');
}
main().catch(e=>{console.error('DBK183_PREFLIGHT_FAILED',String(e?.code||e?.name||'UNKNOWN'));process.exitCode=1;});
