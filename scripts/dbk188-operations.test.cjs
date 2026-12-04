const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = p => fs.readFileSync(p,'utf8');
function load(file,deps={}) {
  const compiled=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,file);
  const m={exports:{}};
  new Function('require','module','exports',compiled.outputText)(id=>{assert.ok(id in deps,`Unexpected dependency ${id}`);return deps[id];},m,m.exports);
  return m.exports;
}
const pages=load('lib/db/dbk188-history-pages.ts');
const {dbk188HistoryPages}=pages;
const balance=load('lib/inventory/dbk188-movement-validation.ts');
const cursorOf=r=>({id:r.id,time:r.time});
const rows=Array.from({length:751},(_,i)=>({id:String(10000-i),time:'2026-12-03 08:01:00.123456+00'}));
test('keyset history reads beyond 500 with exact timestamp and tied row IDs, without silently dropping rows',async()=>{
  const cursors=[];const results=await dbk188HistoryPages(async(cursor,size)=>{cursors.push(cursor);const start=cursor?rows.findIndex(r=>r.id===cursor.id)+1:0;return rows.slice(start,start+size);},cursorOf,'test');
  assert.deepEqual(results,rows);assert.equal(cursors.length,4);assert.equal(cursors[1].time,rows[249].time);assert.equal(cursors[2].id,rows[499].id);
});
test('history fails closed on excessive volume, non-progressing cursors and page failures',async()=>{
  const repeated=rows.slice(0,2);
  await assert.rejects(dbk188HistoryPages(async()=>repeated,cursorOf,'test',10,2),/cursor invalid/);
  await assert.rejects(dbk188HistoryPages(async()=>repeated,cursorOf,'test',1,2),/exceeds 1/);
  await assert.rejects(dbk188HistoryPages(async()=>{throw Error('source unavailable')},cursorOf,'test'),/source unavailable/);
});
function authFixture(role,assignedStoreId='main') {
  let called=0,scope;
  const deps={'next/server':{NextResponse:{json:(x,o)=>Response.json(x,o)}},'@/lib/auth/api-authorization':{getApiStaff:async roles=>roles.includes(role)?{ok:true,role,storeLocationId:assignedStoreId}:{ok:false,status:403}},'@/lib/pos/operations':{getSalesReport:async(period,filters)=>{called++;scope=filters;return {stockReview:2,totalSales:9000,operatingProfit:4500};}},'@/lib/db/dbk62-pos-cutover':{dbk62CutoverRequested:()=>true},'@/lib/pos/dbk75-neon-report':{dbk75NeonReportsRequested:()=>true}};
  const report=load('app/api/backoffice/pos/reports/route.ts',deps),review=load('app/api/backoffice/inventory/stock-posting-review/route.ts',deps);
  const req=new Request('https://example.invalid/api?period=month&from=2026-12-01&to=2026-12-31&store=other');
  return {report:()=>report.GET(req),review:()=>review.GET(req),state:()=>({called,scope})};
}
test('Store Manager cannot read reports directly; inventory review exposes count only',async()=>{
  const h=authFixture('STORE');assert.equal((await h.report()).status,403);assert.equal(h.state().called,0);
  const r=await h.review();assert.equal(r.status,200);assert.deepEqual(await r.json(),{stockReview:2});assert.equal(h.state().scope.storeId,'other');
});
test('Admin and assigned Manager retain reports; branch scoping and Sales Staff denial are enforced',async()=>{
  const admin=authFixture('ADMIN');assert.equal((await admin.report()).status,200);assert.equal(admin.state().scope.storeId,'other');
  const manager=authFixture('MANAGER');assert.equal((await manager.report()).status,200);assert.equal(manager.state().scope.storeId,'main');assert.equal((await manager.review()).status,200);assert.equal(manager.state().scope.storeId,'main');
  for(const h of [authFixture('MANAGER',''),authFixture('STORE_STAFF')]) {assert.equal((await h.report()).status,403);assert.equal((await h.review()).status,403);assert.equal(h.state().called,0);}
});
test('screenshot reproduction: four variants have 20 incoming, zero on hand; block transfer, permit receiving, then transfer',()=>{
  const variants=['Red Wine','Yellow','Grey','Pink'].map((title,i)=>({id:String(i),title}));const entries=variants.map(v=>[v.id,'4']);const stock=variants.map(v=>({variantId:v.id,onHand:0,incoming:20}));
  assert.match(balance.dbk188BatchBalanceIssue('TRANSFER',variants,entries,stock,'main'),/Red Wine: only 0 on-hand units/);
  assert.equal(balance.dbk188BatchBalanceIssue('RECEIVE',variants,entries,stock,'main'),null);
  const received=stock.map(s=>({...s,onHand:4,incoming:16}));assert.equal(balance.dbk188BatchBalanceIssue('TRANSFER',variants,entries,received,'main'),null);
  assert.match(balance.dbk188BatchBalanceIssue('RECEIVE',variants,[['3','21']],stock,'main'),/Pink: only 20 incoming units/);
  assert.equal(balance.dbk188BatchBalanceIssue('PURCHASE',variants,entries,stock,'main'),null);
  assert.equal(balance.dbk188BatchBalanceIssue('TRANSFER',variants,entries,undefined,'__UNALLOCATED__'),null);
});
test('UI checks all selected variants, retains retry IDs, prevents report fetch and binds assigned store on create',()=>{
  const ui=read('components/backoffice/InventoryManagementPage.tsx');assert.match(ui,/dbk188BatchBalanceIssue\(action, selectedProductRaw.variants \|\| \[\], batchEntries/);assert.match(ui,/if \(movementBlocker && !batchPending\)/);assert.match(ui,/batchPending \|\| \{body/);
  const report=read('components/backoffice/PosOperationsPage.tsx');assert.match(report,/const canViewReports = role === "ADMIN" \|\| role === "MANAGER";/);assert.match(report,/target === "reports" && !canViewReports/);
  const create=read('components/backoffice/ProductCreatePage.tsx');assert.match(create,/if \(assignedStoreId\) form.set\("storeLocationId", assignedStoreId\)/);const page=read('app/store/(sales)/products/new/page.tsx');assert.match(page,/role !== "MANAGER"/);assert.match(page,/assignedStoreId=\{customer.assignedStore._id\}/);
});
test('history route returns no partial ledger and logs the actual failing source',async()=>{
  const deps={'next/server':{NextResponse:{json:(x,o)=>Response.json(x,o)}},'@/lib/auth/api-authorization':{getApiStaff:async()=>({ok:true,role:'ADMIN'})},'@/lib/pos/operations':{listSalesHistory:async()=>[],listSalesCashiers:async()=>[]},'@/lib/db/dbk61-pos-compat':{},'@/lib/db/dbk62-pos-cutover':{dbk62ReadEnabled:()=>true,dbk62ReadHistory:async()=>[]},'@/lib/db/dbk68-daraja-neon':{dbk68ReadEnabled:()=>false},'@/lib/db/dbk161-whatsapp-sales':{readWhatsAppSales:async()=>[],assertWhatsAppDisjoint:()=>{}},'@/lib/db/dbk64-sales-history':{dbk64ReadPaidSalesHistory:async()=>{throw Error('DBK188 online paid history exceeds 10000 rows; use a narrower range.');}}};
  const api=load('app/api/backoffice/pos/history/route.ts',deps);const r=await api.GET(new Request('https://example.invalid/api/history'));assert.equal(r.status,503);const p=await r.json();assert.equal(p.code,'HISTORY_RANGE_LIMIT');assert.equal(p.orders,undefined);assert.match(p.message,/narrower date range/);
});
