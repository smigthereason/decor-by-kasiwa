const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
function load(path,deps={}) {
  const source=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(source.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,path);
  const m={exports:{}};
  new Function('require','module','exports',source.outputText)(id=>{assert.ok(id in deps,id);return deps[id];},m,m.exports);
  return m.exports;
}
const {dbk188HistoryPages}=load('lib/db/dbk188-history-pages.ts');
const mapper=load('lib/db/dbk62-pos-mapper.ts');
const rows=Array.from({length:566},(_,i)=>{
  const key=(1000-i).toString(16).padStart(24,'0');
  const date='2026-12-03T08:00:00.000Z';
  return {order_id:'dbk62.order.'+key,order_number:'DBK62-POS-'+key,store_id:i<520?'main':'otc',seller_id:'staff',subtotal_minor:10000,discount_minor:0,delivery_minor:0,total_minor:10000,collected_minor:10000,balance_due_minor:0,overpaid_minor:0,financial_status:'PAID',created_at:date,display_snapshot:{internalReference:'DBK-POS-'+key,paymentReference:'RECEIPT-'+key,productNames:['Item'],lineDetails:[{}],storeName:i<520?'Main':'OTC',sellerName:'Cashier'},lines:[{product_id:'item',variant_id:'',quantity:1,unit_price_minor:10000}],payments:[{provider:'manual',provider_reference:'RECEIPT-'+key,payment_purpose:'INITIAL',amount_minor:10000,event_key:'event-'+key,recorded_at:date}]};
});
function fixture(role='ADMIN',assigned='main',failure='',readEnabled=true,ledger=rows){
  let scope,legacyScope,calls=0,pages=0;
  const cutover={dbk62ReadEnabled:()=>readEnabled,dbk62ListRealOrders:async filters=>{scope=filters;calls++;const selected=ledger.filter(r=>!filters.storeId||r.store_id===filters.storeId);return dbk188HistoryPages(async(cursor,size)=>{pages++;if(failure==='page'&&pages===2)throw Error('simulated private connection failure');const start=cursor?selected.findIndex(r=>r.order_id===cursor.id)+1:0;return selected.slice(start,start+size);},r=>({id:r.order_id,time:r.created_at}),'manual POS');}};
  const reader=load('lib/db/dbk63-financial-neon.ts',{'server-only':{},'@/lib/db/dbk62-pos-cutover':cutover,'@/lib/db/dbk63-financial-core':{},'@/lib/db/dbk62-pos-mapper':mapper});
  const route=load('app/api/backoffice/pos/reconciliation/route.ts',{'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}},'@/lib/auth/api-authorization':{getApiStaff:async roles=>roles.includes(role)?{ok:true,role,storeLocationId:assigned}:{ok:false,status:403}},'@/lib/pos/operations':{getPaymentReconciliation:async(limit,store)=>{legacyScope=store;if(failure==='legacy')throw Error('private legacy error');return [{id:'legacy',createdAt:'2026-12-04T08:00:00.000Z'}];}},'@/lib/db/dbk62-pos-cutover':cutover,'@/lib/db/dbk63-financial-neon':reader});
  return {read:store=>route.GET(new Request('https://example.invalid/api/reconciliation'+(store?'?store='+store:''))),state:()=>({scope,legacyScope,calls,pages})};
}
test('566 orders reconcile across three pages; exactly 500 also succeeds',async()=>{for(const ledger of [rows,rows.slice(0,500)]){const h=fixture('ADMIN','main','',true,ledger);const r=await h.read();assert.equal(r.status,200);const p=await r.json();assert.equal(p.payments.length,ledger.length+1);assert.equal(new Set(p.payments.map(x=>x.id)).size,ledger.length+1);assert.equal(p.payments[0].id,'legacy');assert.equal(p.payments[1].amount,100);assert.equal(h.state().pages,3);}});
test('both branch filters reach the paginated SQL reader before mapping',async()=>{for(const [store,count] of [['main',520],['otc',46]]){const h=fixture();const r=await h.read(store);assert.equal(r.status,200);const p=await r.json();assert.equal(p.payments.length,count+1);assert.ok(p.payments.slice(1).every(x=>x.storeLocationId===store));assert.equal(h.state().scope.storeId,store);assert.equal(h.state().legacyScope,store);}});
test('Manager and Sales Staff remain scoped to assigned store; unauthorized roles denied',async()=>{for(const role of ['MANAGER','STORE_STAFF']){const h=fixture(role,'otc');assert.equal((await h.read('main')).status,200);assert.equal(h.state().scope.storeId,'otc');assert.equal(h.state().legacyScope,'otc');assert.equal((await fixture(role,'').read()).status,403);}assert.equal((await fixture('CUSTOMER').read()).status,403);});
test('source failure returns no partial results and never leaks raw error',async()=>{for(const reason of ['page','legacy']){const r=await fixture('ADMIN','main',reason).read();assert.equal(r.status,503);const p=await r.json();assert.equal(p.code,'RECONCILIATION_SOURCE_FAILED');assert.equal(p.payments,undefined);assert.doesNotMatch(p.message,/private/);assert.equal(r.headers.get('cache-control'),'private, no-store');}});
test('unverifiable payment still rejects entire reconciliation; other store is isolated',async()=>{const bad=structuredClone(rows);bad[0].payments[0].event_key='';const h=fixture('ADMIN','main','',true,bad);const r=await h.read('main');assert.equal(r.status,503);assert.equal((await r.json()).code,'RECONCILIATION_LEDGER_REVIEW');assert.equal((await h.read('otc')).status,200);});
test('legacy-only configuration stays legacy-only',async()=>{const h=fixture('ADMIN','main','',false);const r=await h.read();assert.equal(r.status,200);assert.equal((await r.json()).payments.length,1);assert.equal(h.state().calls,0);});
test('UI differentiates unavailable from empty and suppresses stale branch data and exports',()=>{const s=fs.readFileSync('components/backoffice/PosOperationsPage.tsx','utf8');assert.match(s,/Payment records unavailable\. This does not indicate zero payments/);assert.match(s,/reconciliationReady && filteredPayments.length === 0/);assert.match(s,/reconciliationRequest === reconciliationGeneration.current/);assert.match(s,/tab !== "reconciliation" \|\| reconciliationReady/);});
