const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// No production keys, HTTP calls or database writes. Real inventory overlay,
// catalogue/metadata mapping and SQL construction run against controlled inputs.
function harness() {
  const host = 'ep-steep-scene-bausr4ct-pooler.c-8.eu-central-1.aws.neon.tech';
  const env = { ...process.env };
  Object.assign(process.env, {
    NEXT_PUBLIC_SANITY_PROJECT_ID:'mock',
    DBK_INVENTORY_BACKEND:'neon',
    DBK69_EXPECTED_NEON_HOST:host,
    DATABASE_URL:'postgresql://mock@'+host+'/neondb',
  });
  const p = {_id:'p',name:'Vase',slug:'vase',price:1000,available:true,initialStock:999,
    variants:[{_key:'white',colour:'White',stockQuantity:999}],
    pairingIds:['q'],merchandisedSampleIds:['q'],primaryCategory:{_id:'cat',title:'Vases',slug:'vases'}};
  const q = {_id:'q',name:'Bowl',slug:'bowl',price:500,initialStock:999};
  const look = {_id:'look',title:'Room',slug:'room',featured:true,description:'A room',products:[{product:p,quantity:2}]};
  const emptyLook = {_id:'empty',title:'Empty',slug:'empty',featured:true,products:[]};
  const row = (product_id,variant_id,location_id,on_hand) => ({product_id,variant_id,location_id,on_hand,incoming:0});
  let rows = [row('p','white','A',3),row('p','white','B',5),row('p','__UNALLOCATED_VARIANT__','A',99),row('q','','A',2),row('unrelated','','A',9)];
  let sqlCalls=[], sanityCalls=[], promotionCalls=0;
  const campaign={percent:20,startsAt:'2000-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z'};
  const fetch = async (query, params, opts) => {
    sanityCalls.push({query,params,opts});
    if(query.includes('_type == "shopLook"')) return params.slug ? (params.slug==='room'?look:emptyLook) : [emptyLook,look];
    if(query.includes('{"slug":slug.current,available}')) return [{slug:'vase',available:true},{slug:'bowl'},{slug:'unavailable',available:false}];
    if(params.slug) return params.slug==='vase'?p:null;
    if(params.ids) return [q];
    if(params.id) return [q];
    return [p,q];
  };
  const image = () => {const x={image:()=>x,width:()=>x,fit:()=>x,quality:()=>x,auto:()=>x,url:()=> 'https://example.invalid/image'};return x;};
  const mockSql = async (strings,...params) => {
    const query=strings.join('?');sqlCalls.push({query,params});
    if(query.includes('WHERE product_id = ANY')) return rows.filter(row=>params[0].includes(row.product_id));
    if(query.includes('FROM public.dbk51_stock_balances ORDER BY')) return rows;
    throw new Error('Unexpected SQL in read-only audit test: '+query);
  };
  const mocks={
    'server-only':{},
    '@/lib/db/neon':{getNeonSql:()=>mockSql},
    '@/lib/dbk205-promotion-server':{getConfiguredBulkPromotion:async()=>{promotionCalls++;return campaign;}},
    '@sanity/image-url':{default:image},
    './client':{client:{fetch}}, './serverClient':{serverClient:{fetch}},
  };
  const loaded=new Map();
  function load(file) {
    if(loaded.has(file))return loaded.get(file);
    const m={exports:{}};loaded.set(file,m.exports);
    const out=ts.transpileModule(read(file),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
    assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
    const req=id=>{
      if(Object.hasOwn(mocks,id))return mocks[id];
      if(id.startsWith('@/')) return load(id.slice(2)+'.ts');
      if(id.startsWith('.')) return load(path.relative(root,path.resolve(root,path.dirname(file),id+'.ts')));
      throw new Error('Unexpected import '+id);
    };
    new Function('require','module','exports',out.outputText)(req,m,m.exports);
    return m.exports;
  }
  return {db:load('lib/db/dbk69-inventory-neon.ts'),cat:load('sanity/lib/catalog.ts'),sqlCalls,sanityCalls,
    promotionCalls:()=>promotionCalls,setRows:v=>{rows=v;},disable:()=>{process.env.DBK_INVENTORY_BACKEND='sanity';},
    restore:()=>{for(const key of ['NEXT_PUBLIC_SANITY_PROJECT_ID','DBK_INVENTORY_BACKEND','DBK69_EXPECTED_NEON_HOST','DATABASE_URL'])if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key];}};
}
async function run(fn){const h=harness();try{await fn(h);}finally{h.restore();}}
test('metadata, navigation previews and sitemap do not query Neon; managed pricing remains in product metadata',()=>run(async h=>{
  assert.deepEqual(await h.cat.getStoreProductMetadataBySlug('vase'),{name:'Vase',slug:'vase',description:'Product details are being prepared. Contact Decor by Kasiwa for more information about this piece.',price:800,heroImage:''});
  assert.equal(await h.cat.getStoreProductMetadataBySlug('missing'),null);
  assert.equal((await h.cat.getFeaturedShopLookPreview()).title,'Room');
  assert.equal((await h.cat.getShopLookMetadataBySlug('room')).title,'Room');
  assert.equal(await h.cat.getShopLookMetadataBySlug('empty'),null);
  assert.deepEqual(await h.cat.getSitemapCatalogueSlugs(),{products:['vase','bowl'],looks:['room']});
  assert.equal(h.sqlCalls.length,0);
  assert.equal(h.promotionCalls(),1);
}));
test('scoped SQL deduplicates IDs, preserves all locations and variants, and does not wake compute for empty selections',()=>run(async h=>{
  const rows=await h.db.dbk69BalancesForProducts(['p','p']);
  assert.equal(rows.length,3);
  assert.deepEqual(h.sqlCalls[0].params,[['p']]);
  assert.match(h.sqlCalls[0].query,/WHERE product_id = ANY\(\?::text\[\]\)/);
  assert.doesNotMatch(h.sqlCalls[0].query,/AND location_id/);
  assert.deepEqual(await h.db.dbk69BalancesForProducts([]),[]);
  assert.equal(h.sqlCalls.length,1);
  await assert.rejects(h.db.dbk69BalancesForProducts(['']),/Invalid/);
  process.env.DBK69_EXPECTED_NEON_HOST='invalid';
  await assert.rejects(h.db.dbk69BalancesForProducts(['p']),/host mismatch/);
  assert.equal(h.sqlCalls.length,1);
}));
test('product details batch the focal product and curated related IDs; live stock and prices are preserved',()=>run(async h=>{
  const product=await h.cat.getStoreProductBySlug('vase');
  assert.equal(h.sqlCalls.length,1);
  assert.deepEqual(h.sqlCalls[0].params,[['p','q']]);
  assert.equal(product.stockQuantity,8);assert.equal(product.variants[0].stockQuantity,8);
  assert.equal(product.price,800);assert.equal(product.pairings[0].stockQuantity,2);
  assert.equal(product.merchandisedSamples[0].price,400);
  const related=await h.cat.getRelatedStoreProducts(product,4);
  assert.equal(related[0].stockQuantity,2);
  assert.deepEqual(h.sqlCalls[1].params,[['q']]);
}));
test('missing seed, unknown nonzero variant and database pin still fail closed',()=>run(async h=>{
  h.setRows([{product_id:'q',variant_id:'',location_id:'A',on_hand:2,incoming:0}]);
  await assert.rejects(h.cat.getStoreProductBySlug('vase'),/absent from Neon/);
  h.setRows([{product_id:'p',variant_id:'unexpected',location_id:'B',on_hand:2,incoming:0}]);
  await assert.rejects(h.cat.getStoreProductBySlug('vase'),/variants do not match/);
}));
test('shop-look cards read only their own products and show live stock',()=>run(async h=>{
  const looks=await h.cat.getShopLooks();
  assert.equal(looks.length,1);assert.equal(looks[0].products[0].product.stockQuantity,8);
  assert.deepEqual(h.sqlCalls[0].params,[['p']]);
  const single=await h.cat.getShopLookBySlug('room');
  assert.equal(single.products[0].product.stockQuantity,8);
  assert.deepEqual(h.sqlCalls[1].params,[['p']]);
}));
test('one operation-local stock snapshot serves both catalogue channels; subsequent ordinary reads remain fresh',()=>run(async h=>{
  const context={};
  const global=await h.cat.getStoreProducts('ecommerce',undefined,true,context);
  const local=await h.cat.getStoreProducts('pos','A',false,context);
  assert.equal(h.sqlCalls.length,1);assert.equal(global[0].stockQuantity,8);assert.equal(local[0].stockQuantity,3);
  h.setRows([{product_id:'p',variant_id:'white',location_id:'A',on_hand:1,incoming:0},{product_id:'q',variant_id:'',location_id:'A',on_hand:0,incoming:0}]);
  const fresh=await h.cat.getStoreProducts('pos','A');
  assert.equal(h.sqlCalls.length,2);assert.equal(fresh[0].stockQuantity,1);
  const next=await h.cat.getStoreProducts('ecommerce',undefined,true,{});
  assert.equal(h.sqlCalls.length,3);assert.equal(next[0].stockQuantity,1);
}));
test('disabled Neon branch does not silently change legacy catalogue behavior',()=>run(async h=>{
  h.disable();const product=await h.cat.getStoreProductBySlug('vase');
  assert.equal(product.stockQuantity,999);assert.equal(h.sqlCalls.length,0);
}));
test('root retains authentication and feedback while only the shop mounts CommerceProvider',()=>{
  const rootProviders=read('app/providers.tsx'),shop=read('app/(shop)/layout.tsx');
  assert.match(rootProviders,/<SessionProvider>/);assert.match(rootProviders,/<ButtonPressFeedback/);
  assert.doesNotMatch(rootProviders,/CommerceProvider/);
  assert.match(shop,/<CommerceProvider>[\s\S]*?<SiteHeader[\s\S]*?\{children\}[\s\S]*?<\/CommerceProvider>/);
  assert.match(shop,/getFeaturedShopLookPreview\(\)/);
});
test('catalogue refresh shares the snapshot only within one refresh and preserves timestamps, worker and payment routes',()=>{
  const source=read('lib/whatsapp/dbk36-production-chat.ts');
  assert.match(source,/const snapshot:CatalogueReadContext=\{\}/);
  assert.match(source,/getStoreProducts\('ecommerce',undefined,true,snapshot\)/);
  assert.match(source,/getStoreProducts\('pos',storeId,false,snapshot\)/);
  assert.match(source,/current_cache\.products_json IS DISTINCT FROM excluded\.products_json/);
  assert.match(source,/synced_at=excluded\.synced_at/);
  assert.match(source,/age<=60\*60\*1000/);
  assert.match(read('infra/dbk36/production-worker/dbk36-prod-worker.mjs'),/event\.cron==='\*\/30 \* \* \* \*'/);
  assert.match(read('app/api/whatsapp/production-learning-analysis/route.ts'),/if\(!backgroundAnalysisEnabled\(\)\)return out/);
});
