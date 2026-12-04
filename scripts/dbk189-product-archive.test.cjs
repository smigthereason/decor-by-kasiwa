const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = 'app/api/backoffice/products/[id]/archive/route.ts';
const read = p => fs.readFileSync(p,'utf8');
function fixture({role='ADMIN',store='main',defaultStore='main',maintenance='OPEN',product={_id:'p',_rev:'create-1',available:true,ecommerceEnabled:true,posEnabled:true,variants:[{_key:'pink'},{_key:'blue'}]},conflicts=0,archiveElsewhere=false,failStatus=0}={}) {
  let current=product && structuredClone(product), reads=0; const writes=[], invalidations=[];
  const client={fetch:async (_query,_params,options)=>{assert.equal(options.cache,'no-store');if(_query.includes('defaultStore._ref'))return defaultStore;reads++;return current && structuredClone(current);},
    patch:id=>({ifRevisionId:revision=>({set:fields=>({commit:async()=>{
      assert.equal(id,'p');writes.push({revision,fields});assert.equal(revision,current._rev);
      if(failStatus)throw Object.assign(new Error('Service failed'),{statusCode:failStatus});
      if(conflicts-- > 0){current={...current,_rev:`new-${reads}`,name:'Concurrent catalogue edit',...(archiveElsewhere?{available:false,ecommerceEnabled:false,posEnabled:false,dbk189Archived:true}:{})};throw Object.assign(new Error('Revision conflict'),{statusCode:409});}
      current={...current,...fields,_rev:`archive-${reads}`};
    }})})})};
  const mocks={'next/cache':{revalidatePath:p=>invalidations.push(p)},'next/server':{NextResponse:{json:(d,o)=>Response.json(d,o)}},'@/lib/auth/api-authorization':{getApiStaff:async roles=>roles.includes(role)?{ok:true,role,storeLocationId:store}:{ok:false,status:403}},'@/lib/db/dbk109-maintenance':{dbk109MaintenanceDecision:async()=>maintenance,dbk109FreezeMessage:()=> 'Frozen'},'@/sanity/lib/serverClient':{serverClient:client}};
  const compiled=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(compiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const m={exports:{}};new Function('require','module','exports',compiled.outputText)(id=>{assert.ok(id in mocks,id);return mocks[id];},m,m.exports);
  return {call:()=>m.exports.POST(new Request('https://example.test/archive',{method:'POST'}),{params:Promise.resolve({id:'p'})}),writes,invalidations,readCount:()=>reads,current:()=>current};
}
const hidden={available:false,ecommerceEnabled:false,posEnabled:false,dbk189Archived:true};
test('new product with registered variant identities archives immediately, retaining every variant and metadata',async()=>{
  const f=fixture(); const result=await f.call();assert.equal(result.status,200);assert.equal((await result.json()).archived,true);assert.deepEqual(f.writes,[{revision:'create-1',fields:hidden}]);assert.deepEqual(f.current().variants,[{_key:'pink'},{_key:'blue'}]);assert.ok(f.invalidations.includes('/store/products'));assert.ok(f.invalidations.includes('/admin/pos'));
  const retry=await f.call();assert.equal(retry.status,200);assert.equal(f.writes.length,1);assert.equal(f.invalidations.length,12);
});
test('transient revision conflict retries against a fresh revision without overwriting unrelated changes',async()=>{
  const f=fixture({conflicts:1});assert.equal((await f.call()).status,200);assert.deepEqual(f.writes.map(x=>x.revision),['create-1','new-1']);assert.equal(f.current().name,'Concurrent catalogue edit');assert.deepEqual(f.writes[1].fields,hidden);
});
test('concurrent archive is idempotent; continuous conflict stops after three attempts',async()=>{
  const f=fixture({conflicts:1,archiveElsewhere:true});assert.equal((await f.call()).status,200);assert.equal(f.writes.length,1);
  const g=fixture({conflicts:10});const response=await g.call();assert.equal(response.status,409);assert.equal((await response.json()).code,'DBK189_ARCHIVE_CONFLICT');assert.equal(g.writes.length,3);assert.equal(g.current().available,true);assert.equal(g.invalidations.length,0);
});
test('missing item, unauthorized roles, maintenance and pending allocations fail without a catalogue write',async()=>{
  for(const [options,status] of [[{role:'MANAGER',store:'other'},403],[{role:'MANAGER',store:''},403],[{role:'STORE_STAFF'},403],[{maintenance:'FROZEN'},503],[{product:null},404],[{product:{_id:'p',_rev:'r',...hidden,dbk151Pending:'pending'}},409]]){
    const f=fixture(options);const response=await f.call();assert.equal(response.status,status);assert.equal(f.writes.length,0);assert.equal(f.invalidations.length,0);
    if(options.product?.dbk151Pending) assert.equal((await response.json()).code,'DBK189_ALLOCATION_PENDING');
  }
});
test('non-conflict service error is not blindly retried or reported as success',async()=>{
  const f=fixture({failStatus:503});const r=await f.call();assert.equal(r.status,500);assert.equal(f.writes.length,1);assert.equal(f.invalidations.length,0);
});
test('explicit archive marker distinguishes existing disabled products from archive',()=>{
  assert.match(read('lib/operations/live.ts'),/archived: row\.dbk189Archived === true/);
  const list=read('components/backoffice/ProductCataloguePage.tsx');assert.match(list,/useState\("Active"\)/);assert.match(list,/archiveFilter === "Active" && item\.archived === true/);assert.match(list,/archiveFilter === "Archived" && item\.archived !== true/);
  const detail=read('components/backoffice/ProductDetailPage.tsx');assert.match(detail,/canArchive && !isArchived/);assert.match(detail,/result\?\.archived !== true/);assert.match(detail,/Archived — removed from active sales/);
  const editor=read('components/backoffice/ProductCreatePage.tsx');assert.match(editor,/!salesChannels\.ecommerce && !salesChannels\.pos && !unchangedDisabled/);assert.doesNotMatch(editor,/save a draft|Available in shop/);assert.match(editor,/isEditing && product\?\.available === false && <VisibilityToggle label="Enable sales"/);
  assert.match(editor,/incoming units at/);assert.match(editor,/receive only stock that has physically arrived/);
  assert.doesNotMatch(list,/Draft \/ unpublished|item\.draft|value="Draft"/);assert.match(list,/Sales disabled/);assert.doesNotMatch(read('lib/operations/live.ts'),/draft: row/);
});

test('Store Manager and assigned Manager can archive; unassigned Manager cannot',async()=>{
  for(const role of ['STORE','MANAGER']) {const f=fixture({role});assert.equal((await f.call()).status,200);assert.equal(f.current().dbk189Archived,true);assert.equal(f.current().variants.length,2);}
  const pending=fixture({product:{_id:'p',_rev:'r',dbk189CreateFinished:false}});assert.equal((await pending.call()).status,409);assert.equal(pending.writes.length,0);
});
