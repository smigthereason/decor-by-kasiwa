const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(file,mocks){const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(code.diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length,0);const m={exports:{}};new Function('require','module','exports',code.outputText)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),m,m.exports);return m.exports;}
const next={'next/server':{NextResponse:{json:(data,opts)=>Response.json(data,opts)}}};
test('DBK183I admin promotion validates an active store and atomically assigns it without changing identity',async()=>{
 let actor={ok:true,role:'ADMIN',customerId:'admin'},location=true,updates=[];
 const route=load('app/api/backoffice/customers/[id]/route.ts',{...next,'@/lib/auth/api-authorization':{getApiStaff:async()=>actor},'@/sanity/lib/serverClient':{serverClient:{fetch:async(q)=>q.includes('storeLocation')?(location?{_id:'store1'}:null):{_id:'customer'},patch:id=>({set:set=>({commit:async()=>updates.push({id,set})})})}}});
 const ctx={params:Promise.resolve({id:'customer'})};const request=body=>new Request('https://example.com',{method:'PATCH',body:JSON.stringify(body)});
 assert.equal((await route.PATCH(request({role:'STORE_STAFF'}),ctx)).status,400);assert.equal(updates.length,0);
 location=false;assert.equal((await route.PATCH(request({role:'STORE_STAFF',assignedStoreId:'store1'}),ctx)).status,400);
 location=true;assert.equal((await route.PATCH(request({role:'STORE_STAFF',assignedStoreId:'store1'}),ctx)).status,200);assert.equal(updates[0].id,'customer');assert.deepEqual(updates[0].set.assignedStore,{_type:'reference',_ref:'store1'});assert.equal(updates[0].set.role,'STORE_STAFF');assert.equal(updates[0].set.email,undefined);assert.equal(updates[0].set.permissions,undefined);
 actor={ok:false,status:403};assert.equal((await route.PATCH(request({role:'ADMIN'}),ctx)).status,403);assert.equal(updates.length,1);
});
test('DBK183I sales metrics are scoped to the authenticated seller ID, reject nonstaff, and fail visibly on database errors',async()=>{
 let actor={ok:true,customerId:'seller1'},fail=false,calls=0;
 const route=load('app/api/backoffice/staff/my-sales/route.ts',{...next,'@/lib/auth/api-authorization':{getApiStaff:async()=>actor},'@/lib/db/dbk62-pos-cutover':{dbk62GetProductionSql:()=>async(parts,...v)=>{calls++;assert.deepEqual(v,['seller1','seller1']);const q=parts.join('?');assert.match(q,/o\.seller_id=\?/);assert.match(q,/sellerId' =\?|sellerId'=\?/);assert.match(q,/refund_minor/);assert.match(q,/Africa\/Nairobi/);assert.match(q,/provider_receipt/);if(fail)throw Error('db unavailable');return [{today:'10000',week:'20000',month:'40000',month_sales:4}];}}});
 const res=await route.GET();assert.equal(res.status,200);assert.deepEqual(await res.json(),{today:100,week:200,month:400,monthSales:4});assert.equal(res.headers.get('cache-control'),'private, no-store');
 fail=true;assert.equal((await route.GET()).status,503);actor={ok:false,status:403};assert.equal((await route.GET()).status,403);assert.equal(calls,2);
});
test('DBK183I abandonment is an atomic, scoped audit without altering financial status; only aged identifier-less attempts eligible',async()=>{
 let eligible=true,queries=0;
 const m=load('lib/db/dbk36-production-payments.ts',{'server-only':{},'@neondatabase/serverless':{neon:()=>async(parts,...v)=>{queries++;assert.deepEqual(v,['254716000000','DBKWA1234567']);const q=parts.join('?');assert.match(q,/checkout_abandoned_at=now\(\)/);assert.match(q,/status='review_required'/);assert.match(q,/checkout_id IS NULL AND merchant_id IS NULL AND receipt IS NULL AND paid_at IS NULL/);assert.match(q,/24 hours/);assert.match(q,/INSERT INTO public.dbk36_wa_prod_payment_audit/);assert.doesNotMatch(q,/SET status=/);return eligible?[{reference:'DBKWA1234567'}]:[];}},'@/lib/mpesa/dbk173-transport':{},'@/sanity/lib/catalog':{},'@/lib/product-pricing':{},'@/lib/whatsapp/dbk36-stock-check-core':{},'@/lib/whatsapp/dbk36-production-daraja':{},'@/lib/db/dbk36-fulfillment':{},'@/lib/whatsapp/dbk36-production-core':{PROD_REF:/^DBKWA[A-Z0-9]{7}$/},'@/lib/whatsapp/dbk183k-delivery':{},'@/lib/whatsapp/dbk178-policy':{},'@/lib/whatsapp/dbk165-checkout-intent':{},'@/lib/whatsapp/dbk155-sales-core':{},'@/lib/whatsapp/dbk36-production-auth':{productionBridgeEnabled:()=>true}});
 assert.equal(await m.abandonUnidentifiedCheckout('254716000000','DBKWA1234567'),true);eligible=false;assert.equal(await m.abandonUnidentifiedCheckout('254716000000','DBKWA1234567'),false);await assert.rejects(m.abandonUnidentifiedCheckout('invalid','DBKWA1234567'),/INVALID/);assert.equal(queries,2);
});


test('DBK183I a different basket can open a new quote but an unresolved identical basket cannot',async()=>{
 let identical=true,inserts=0;
 const order={reference:'DBKWA1234567',waId:'254716000000',amountKes:350,cart:[{productId:'vase',variantId:'pink',quantity:1,subtotalMinor:35000}],fulfillment:'pickup'};
 const m=load('lib/db/dbk36-production-payments.ts',{'server-only':{},'@neondatabase/serverless':{neon:()=>async(parts,...v)=>{const q=parts.join('?');if(q.includes("SET status='cancelled'"))return [];if(q.includes('SELECT reference,status,amount_kes,cart_snapshot')){assert.match(q,/checkout_abandoned_at IS NULL/);return [];}if(q.includes('SELECT reference FROM public.dbk36_wa_prod_payment_orders old')){assert.match(q,/old.checkout_abandoned_at IS NOT NULL AND old.status='review_required'/);assert.match(q,/jsonb_array_elements\(old.cart_snapshot\)/);assert.deepEqual(JSON.parse(v[1]),order.cart);return identical?[{reference:'DBKWAOLD1234'}]:[];}if(q.includes('INSERT INTO public.dbk36_wa_prod_payment_orders')){inserts++;assert.match(q,/'quoted'/);return [{reference:order.reference}];}throw Error('Unexpected SQL');}},'@/lib/mpesa/dbk173-transport':{},'@/sanity/lib/catalog':{getStoreProducts:async()=>[]},'@/lib/product-pricing':{whatsappQuoteCatalogue:p=>p},'@/lib/whatsapp/dbk36-stock-check-core':{compareAuthoritativeQuote:()=>true},'@/lib/whatsapp/dbk36-production-daraja':{},'@/lib/db/dbk36-fulfillment':{},'@/lib/whatsapp/dbk36-production-core':{parseCheckout:()=>order},'@/lib/whatsapp/dbk183k-delivery':{},'@/lib/whatsapp/dbk178-policy':{},'@/lib/whatsapp/dbk165-checkout-intent':{},'@/lib/whatsapp/dbk155-sales-core':{},'@/lib/whatsapp/dbk36-production-auth':{productionBridgeEnabled:()=>true}});
 const before=process.env.DBK36_WA_STORE_LOCATION_ID;process.env.DBK36_WA_STORE_LOCATION_ID='storeLocation.4fcbd28b74494e7da7176525e63d73f4';
 try{await assert.rejects(m.createProductionCheckout(order),/ABANDONED_CART_REVIEW_REQUIRED/);assert.equal(inserts,0);identical=false;assert.equal((await m.createProductionCheckout(order)).status,'quoted');assert.equal(inserts,1);}finally{if(before===undefined)delete process.env.DBK36_WA_STORE_LOCATION_ID;else process.env.DBK36_WA_STORE_LOCATION_ID=before;}
});

test('DBK183I V2 active inbox excludes terminal unpaid attempts without deleting financial records',()=>{
 const route=fs.readFileSync(path.join(root,'app/api/backoffice/whatsapp/inbox/route.ts'),'utf8');assert.match(route,/o.status NOT IN \('failed','cancelled'\)/);
 const payment=fs.readFileSync(path.join(root,'lib/db/dbk36-production-payments.ts'),'utf8');assert.doesNotMatch(payment,/DELETE FROM public\.dbk36_wa_prod_payment_orders/i);
 assert.match(payment,/recent.status IN \('starting','prompt_sent','review_required','paid'\)/);
});
