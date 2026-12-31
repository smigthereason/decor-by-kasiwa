const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const root=path.resolve(__dirname,'..');
function harness(extra={}){
 const modules=new Map();
 const real=new Set(['lib/pos/server.ts','lib/pos/manual-payment.ts','lib/db/dbk68-daraja-core.ts','lib/db/dbk68-daraja-neon.ts','lib/inventory/stock.ts','lib/product-pricing.ts']);
 const mocks={'@/sanity/lib/serverClient':{serverClient:{fetch:async()=>[{_id:'p1',name:'Test product',price:100,available:true,posEnabled:true}]}},'@/lib/dbk205-promotion-server':{getConfiguredBulkPromotion:async()=>undefined},...extra};
 function load(file){if(modules.has(file))return modules.get(file).exports;const m={exports:{}};modules.set(file,m);
 const req=id=>id==='server-only'?{}:id.startsWith('node:')?require(id):id in mocks?mocks[id]:id.startsWith('@/')?(real.has(id.slice(2)+'.ts')?load(id.slice(2)+'.ts'):{}):require(id);
 const out=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 new Function('require','module','exports',out.outputText)(req,m,m.exports);return m.exports;}
 return {load};
}
const seller={id:'staff1',name:'Cashier',role:'ADMIN',email:'',storeLocationId:'store1'};
const input={requestId:'test-12345678',paymentMethod:'mpesa',customerName:'Test',customerPhone:'0700000000',cart:[{productId:'p1',quantity:2}],discount:{type:'fixed',value:20,reason:'Test'}};
const delivery={...input,deliveryLocation:'Nairobi',deliveryFee:25,deliveryAddressLine:'Test address'};
async function withEnv(flag,fn){const values={DBK175_POS_DIRECT_DELIVERY:flag,DBK68_MPESA_BACKEND:'neon',DBK68_CUTOVER_APPROVED:'YES'};const old=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));Object.assign(process.env,values);try{await fn();}finally{for(const k in old){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}}
function row(snapshot){return {reference:snapshot.reference,order_id:snapshot.orderId,order_number:snapshot.orderNumber,store_id:snapshot.storeId,snapshot,amount_minor:snapshot.totalMinor,payment_status:'PAID',stock_status:'COMMITTED',created_at:'2026-11-27T09:00:00Z'};}
test('delivery adds fee to the exact discounted product subtotal and retains address',()=>withEnv('YES',async()=>{const h=harness();const s=await h.load('lib/pos/server.ts').prepareDBK68MpesaSale(delivery,seller);assert.equal(s.subtotalMinor,20000);assert.equal(s.discountMinor,2000);assert.equal(s.deliveryMinor,2500);assert.equal(s.totalMinor,20500);assert.equal(s.deliveryAddress.phone,'+254700000000');const summary=h.load('lib/db/dbk68-daraja-core.ts').dbk68Summary(row(s));assert.equal(summary.total,205);assert.equal(summary.deliveryFee,25);assert.equal(summary.status,'processing');}));
test('in-store order still uses the existing snapshot without delivery fields',()=>withEnv('NO',async()=>{const h=harness();const s=await h.load('lib/pos/server.ts').prepareDBK68MpesaSale(input,seller);assert.equal(s.totalMinor,18000);assert.equal(s.deliveryMinor,undefined);assert.equal(h.load('lib/db/dbk68-daraja-core.ts').dbk68Summary(row(s)).deliveryFee,0);}));
test('delivery is gated, invalid destination and fractional STK totals fail closed',()=>withEnv('NO',async()=>{const h=harness();const p=h.load('lib/pos/server.ts');await assert.rejects(p.prepareDBK68MpesaSale(delivery,seller),/in-store POS only/);await assert.rejects(p.prepareDBK68MpesaSale({...input,deliveryFee:25},seller),/destination/);process.env.DBK175_POS_DIRECT_DELIVERY='YES';await assert.rejects(p.prepareDBK68MpesaSale({...delivery,deliveryFee:25.5},seller),/whole-KES/);}));
test('persisted delivery summary rejects inconsistent gross amount and missing address or fee',()=>withEnv('YES',async()=>{const h=harness();const s=await h.load('lib/pos/server.ts').prepareDBK68MpesaSale(delivery,seller);const summary=h.load('lib/db/dbk68-daraja-core.ts').dbk68Summary;for(const invalid of [{...s,totalMinor:18000},{...s,deliveryAddress:undefined},{...s,deliveryMinor:undefined}])assert.throws(()=>summary(row(invalid)),/invalid delivery/);}));
test('delivery stock shortage is rejected before OAuth, order claim or STK',()=>withEnv('YES',async()=>{let calls=0,auth=0;const h=harness({'@/lib/db/dbk62-pos-cutover':{dbk62CutoverRequested:()=>true,dbk62GetProductionSql:()=>async()=>++calls===1?[]:[{requested_count:'1',missing_count:'1'}]},'@/lib/mpesa/daraja':{prepareDarajaStkPush:async()=>{auth++;throw Error('unexpected auth');}}});await assert.rejects(h.load('lib/db/dbk68-daraja-neon.ts').dbk68CreateSale(delivery,seller),/stock unavailable/);assert.equal(calls,2);assert.equal(auth,0);}));
test('same request cannot replay with different delivery fee or address',()=>withEnv('YES',async()=>{const s=await harness().load('lib/pos/server.ts').prepareDBK68MpesaSale(delivery,seller);const h=harness({'@/lib/db/dbk62-pos-cutover':{dbk62CutoverRequested:()=>true,dbk62GetProductionSql:()=>async()=>[row(s)]}});const pos=h.load('lib/db/dbk68-daraja-neon.ts');for(const changed of [{...delivery,deliveryFee:30},{...delivery,deliveryAddressLine:'Other address'}])await assert.rejects(pos.dbk68CreateSale(changed,seller),/different cart or customer/);assert.equal((await pos.dbk68CreateSale(delivery,seller)).paymentStatus,'paid');}));

test('DBK205 POS uses the managed all-products rate and refuses a stale displayed subtotal before payment',async()=>{
 const promotion={percent:20,startsAt:'2000-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z'};
 const h=harness({'@/lib/dbk205-promotion-server':{getConfiguredBulkPromotion:async()=>promotion}});
 const pos=h.load('lib/pos/server.ts');
 const discounted=await pos.prepareDBK68MpesaSale({...input,expectedSubtotal:160},seller);
 assert.equal(discounted.subtotalMinor,16000);
 await assert.rejects(pos.prepareDBK68MpesaSale({...input,expectedSubtotal:200},seller),/PROMOTION_PRICE_CHANGED/);
});
