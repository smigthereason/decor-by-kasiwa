const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

// Exercise the real API handler with in-memory service doubles, never a live DB.
function fixture({role='ADMIN', previous={wholesalePrice:undefined,wholesaleMinQuantity:7}, category='category.diy', currentProduct={}, existingDraft=null, savedDraft=null}={}) {
  const writes=[];
  const current={_rev:'rev-1',available:true,variants:[],...currentProduct};
  const mock={
    fetch:async (query,params)=>{
      if(query.includes('"product":') && query.includes('dbk142CreateRequestId')) return existingDraft || {product:null,inventory:null};
      if(query.includes('"product":') && query.includes('"variantKeys"')) return savedDraft || {product:{_rev:'new-product-rev',variantKeys:[],available:false},inventory:{_rev:'new-inventory-rev'}};
      if(query.includes('dbk151Pending')) return current;
      if(query.includes('[0]{wholesalePrice,wholesaleMinQuantity}')) return previous;
      if(query.includes('primaryCategory._ref')) return category;
      if(query.includes('_type == "category"')) return params.primaryCategory===category ? category : null;
      if(query.includes('defaultStore._ref')) return 'store.main';
      if(query.endsWith('[0].price')) return 100;
      if(query.includes('storeLocation')) return {_id:'store.main',name:'Main',locationType:'MAIN'};
      if(query.startsWith('count(')) return false;
      throw new Error('Unexpected query: '+query);
    },
    transaction:()=>({
      patch:(id,fn)=>{const out={id};const builder={set:x=>{out.set=x;return builder},unset:x=>{out.unset=x;return builder},ifRevisionId:x=>{out.rev=x;return builder}};fn(builder);writes.push(out);},
      create:doc=>writes.push({create:doc}),
      commit:async()=>{},
    }),
    patch:id=>({ifRevisionId:()=>({set:obj=>({commit:async()=>{writes.push({id,set:obj})}})})}),
  };
  const mocks={
    'next/cache':{revalidatePath:()=>{}},'next/server':{NextResponse:{json:(data,init)=>Response.json(data,init)}},
    '@/lib/auth/api-authorization':{getApiStaff:async roles=>roles.includes(role)?{ok:true,role,customerId:'staff',storeLocationId:'store.main'}:{ok:false,status:403}},
    '@/lib/db/dbk109-maintenance':{dbk109MaintenanceDecision:async()=> 'OPEN'},
    '@/lib/db/dbk109-cutover-authority':{dbk109LegacyInventoryWriteBlocked:()=>true,dbk109NeonAuthorityRequested:()=>true},
    '@/lib/db/dbk151-allocation':{parsePending:()=>null},
    '@/lib/db/dbk69-inventory-neon':{dbk69InventoryEnabled:()=>true},
    '@/lib/db/dbk69-inventory-core':{},'@/lib/db/dbk120-variant-registration':{},
    '@/lib/db/dbk142-new-product':{dbk142RegisterZeroStockProduct:async()=>{}},
    '@/lib/inventory/location-stock':{},'@/lib/sanity-error':{toSanityServiceError:e=>({message:e.message,status:500})},
    '@/sanity/lib/sku':{generateProductSku:()=> 'TEST-SKU'},'@/sanity/lib/serverClient':{serverClient:mock},
  };
  function load(file){const result=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);const m={exports:{}};new Function('require','module','exports',result.outputText)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),m,m.exports);return m.exports;}
  const edit=load('app/api/backoffice/products/[id]/route.ts');
  const create=load('app/api/backoffice/products/route.ts');
  return {writes,edit:body=>edit.PATCH(new Request('https://example.com/api/product/p',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{params:Promise.resolve({id:'p'})}),
    create:body=>{const f=new FormData();for(const [k,v] of Object.entries({createRequestId:'12345678-1234-4123-8123-123456789abc',name:'Retail item',price:'100',primaryCategory:category,storeLocationId:'store.main',...body}))f.set(k,String(v));return create.POST(new Request('https://example.com/api/products',{method:'POST',body:f}));}};
}

test('retail-only existing item with stale minimum saves, clears wholesale fields, keeps category and inventory untouched',async()=>{
  for(const wholesalePrice of ['',0,'0']){const f=fixture();const r=await f.edit({name:'Retail item',price:'100',wholesalePrice,wholesaleMinQuantity:'7',productRevision:'rev-1'});assert.equal(r.status,200,JSON.stringify(await r.json()));assert.equal(f.writes.length,1);assert.equal(f.writes[0].rev,'rev-1');assert.deepEqual(f.writes[0].unset,['wholesalePrice','wholesaleMinQuantity']);assert.equal(f.writes[0].set.primaryCategory,undefined);assert.equal(f.writes[0].set.initialStock,undefined);}
});
test('wholesale price requires a whole threshold and rejects invalid or higher prices without writes',async()=>{
  for(const [wholesalePrice,wholesaleMinQuantity] of [[70,''],[70,1],[70,2.5],[101,2],[-1,2],['foo',2]]){const f=fixture();const r=await f.edit({price:100,wholesalePrice,wholesaleMinQuantity});assert.equal(r.status,400);assert.equal(f.writes.length,0);}
});
test('valid wholesale numeric JSON and partial quantity updates preserve pricing semantics',async()=>{
  const f=fixture({previous:{wholesalePrice:70,wholesaleMinQuantity:3}});const r=await f.edit({wholesaleMinQuantity:4});assert.equal(r.status,200);assert.equal(f.writes[0].set.wholesalePrice,70);assert.equal(f.writes[0].set.wholesaleMinQuantity,4);
  const f2=fixture();assert.equal((await f2.edit({price:100,wholesalePrice:70,wholesaleMinQuantity:2})).status,200);assert.equal(f2.writes[0].set.wholesalePrice,70);
});
test('category changes validate the target; additional categories exclude the saved primary',async()=>{
  const f=fixture();assert.equal((await f.edit({primaryCategory:'missing'})).status,400);assert.equal(f.writes.length,0);
  const f2=fixture();assert.equal((await f2.edit({categories:JSON.stringify(['category.diy','category.other'])})).status,200);assert.deepEqual(f2.writes[0].set.categories.map(x=>x._ref),['category.other']);
});
test('inventory location and sales staff pricing restrictions still enforced',async()=>{
  const f=fixture();assert.equal((await f.edit({storeLocationId:'store.other'})).status,409);assert.equal(f.writes.length,0);
  const sales=fixture({role:'STORE_STAFF'});assert.equal((await sales.edit({price:100,wholesalePrice:'',wholesaleMinQuantity:''})).status,403);assert.equal(sales.writes.length,0);
});
test('create retail-only product with stale threshold and valid category/location; stock starts at zero',async()=>{
  for(const wholesalePrice of ['',0]){const f=fixture();const r=await f.create({wholesalePrice,wholesaleMinQuantity:'7'});assert.equal(r.status,201,JSON.stringify(await r.json()));const product=f.writes.find(x=>x.create?._type==='product').create;assert.equal(product.wholesalePrice,undefined);assert.equal(product.wholesaleMinQuantity,undefined);assert.equal(product.primaryCategory._ref,'category.diy');assert.equal(product.initialStock,0);const inventory=f.writes.find(x=>x.create?._type==='inventoryRecord').create;assert.equal(inventory.defaultStore._ref,'store.main');assert.equal(inventory.locationBalances[0].onHand,0);}
});
test('creation rejects missing or fractional minimum when wholesale is enabled',async()=>{
  for(const wholesaleMinQuantity of ['',1,2.5]){const f=fixture();const r=await f.create({wholesalePrice:70,wholesaleMinQuantity});assert.equal(r.status,400);assert.equal((await r.json()).code,'DBK143_WHOLESALE_MINIMUM');assert.equal(f.writes.length,0);}
});

test('DBK188 Manager creates zero-stock product at assigned store; tampered requests and other roles remain blocked',async()=>{
  const permitted=fixture({role:'MANAGER'});const response=await permitted.create({});assert.equal(response.status,201,JSON.stringify(await response.json()));
  const inventory=permitted.writes.find(x=>x.create?._type==='inventoryRecord').create;assert.equal(inventory.defaultStore._ref,'store.main');assert.equal(inventory.locationBalances[0].onHand,0);
  const store=fixture({role:'STORE'});assert.equal((await store.create({})).status,201);
  const stock=fixture({role:'STORE'});assert.equal((await stock.create({initialStock:5})).status,400);assert.equal(stock.writes.length,0);
  for(const [role,body,code] of [['MANAGER',{initialStock:5},'PRODUCT_STOCK_FIELDS_FORBIDDEN'],['MANAGER',{storeLocationId:'other'},'PRODUCT_STORE_SCOPE'],['STORE_STAFF',{},'PRODUCT_ROLE_REQUIRED']]){
    const f=fixture({role});const r=await f.create(body);assert.equal(r.status,403);assert.equal((await r.json()).code,code);assert.equal(f.writes.length,0);
  }
});


test('DBK191 archived edits preserve status and restore explicitly; active products cannot become drafts',async()=>{
  const hidden={available:false,ecommerceEnabled:false,posEnabled:false};
  const archived={...hidden,dbk189Archived:true};
  const f=fixture({currentProduct:archived});
  const r=await f.edit({name:'Archived test item',...hidden,productRevision:'rev-1'});
  assert.equal(r.status,200,JSON.stringify(await r.json()));assert.equal(f.writes[0].rev,'rev-1');assert.equal(f.writes[0].set.available,false);assert.equal(f.writes[0].set.dbk189Archived,undefined);
  const restore=fixture({currentProduct:archived});assert.equal((await restore.edit({available:true,ecommerceEnabled:true,posEnabled:false,productRevision:'rev-1'})).status,200);assert.equal(restore.writes[0].set.dbk189Archived,false);
  const stale=fixture({currentProduct:archived});assert.equal((await stale.edit({available:true,ecommerceEnabled:true,posEnabled:false,productRevision:'stale'})).status,409);assert.equal(stale.writes.length,0);
  const active=fixture();const disabled=await active.edit({...hidden,productRevision:'rev-1'});assert.equal(disabled.status,400);assert.equal((await disabled.json()).code,'DBK191_ACTIVE_REQUIRED');assert.equal(active.writes.length,0);
  const invalid=fixture();const res=await invalid.edit({...hidden,available:true});assert.equal(res.status,400);assert.equal((await res.json()).code,'DBK189_CHANNEL_REQUIRED');assert.equal(invalid.writes.length,0);
});
test('DBK191 all management roles create active zero-stock products; disabled creation and unauthorised staff are rejected',async()=>{
  for(const role of ['ADMIN','STORE','MANAGER']) {
    for(const [ecommerceEnabled,posEnabled] of [[true,true],[true,false],[false,true]]) {
      const f=fixture({role});const r=await f.create({available:true,ecommerceEnabled,posEnabled});assert.equal(r.status,201,JSON.stringify(await r.json()));
      const product=f.writes.find(x=>x.create?._type==='product').create;assert.equal(product.dbk189Archived,false);assert.equal(product.available,false);assert.equal(product.initialStock,0);assert.equal(product.ecommerceEnabled,ecommerceEnabled);assert.equal(product.posEnabled,posEnabled);assert.equal(f.writes.at(-1).set.dbk189CreateFinished,true);assert.equal(f.writes.at(-1).set.available,true);
    }
    for(const [body,code] of [[{available:false,ecommerceEnabled:false,posEnabled:false},'DBK143_CHANNEL_REQUIRED'],[{available:false},'DBK191_ACTIVE_REQUIRED'],[{available:true,ecommerceEnabled:false,posEnabled:false},'DBK143_CHANNEL_REQUIRED']]) {
      const f=fixture({role});const r=await f.create(body);assert.equal(r.status,400);assert.equal((await r.json()).code,code);assert.equal(f.writes.length,0);
    }
  }
  const denied=fixture({role:'STORE_STAFF'});assert.equal((await denied.create({})).status,403);
});
test('DBK191 active channel changes work but disabling the last channel or sales is rejected',async()=>{
  for(const role of ['ADMIN','STORE','MANAGER']) {
    const currentProduct={available:true,ecommerceEnabled:true,posEnabled:false};
    for(const body of [{ecommerceEnabled:false},{available:false},{available:false,ecommerceEnabled:false,posEnabled:false}]){const f=fixture({role,currentProduct});assert.equal((await f.edit(body)).status,400);assert.equal(f.writes.length,0);}
    const f=fixture({role,currentProduct});assert.equal((await f.edit({ecommerceEnabled:false,posEnabled:true})).status,200);assert.equal(f.writes[0].set.posEnabled,true);
  }
});
test('DBK191 existing disabled catalogue records can be edited without publishing and enabled explicitly',async()=>{
  const hidden={available:false,ecommerceEnabled:false,posEnabled:false,dbk189Archived:false};
  for(const role of ['ADMIN','STORE','MANAGER']){
    const f=fixture({role,currentProduct:hidden});assert.equal((await f.edit({available:false,ecommerceEnabled:false,posEnabled:false,name:'Existing disabled',productRevision:'rev-1'})).status,200);assert.equal(f.writes[0].set.available,false);assert.equal(f.writes[0].set.dbk189Archived,undefined);
    const partial=fixture({role,currentProduct:hidden});assert.equal((await partial.edit({posEnabled:true})).status,400);assert.equal(partial.writes.length,0);
    const enabled=fixture({role,currentProduct:hidden});assert.equal((await enabled.edit({available:true,posEnabled:true,productRevision:'rev-1'})).status,200);assert.equal(enabled.writes[0].set.available,true);
  }
});
test('DBK189 delayed create retry cannot republish an archived product',async()=>{
  const archived={available:false,ecommerceEnabled:false,posEnabled:false};
  const f=fixture({existingDraft:{product:archived,inventory:{_rev:'inventory'}}});const res=await f.create({});assert.equal(res.status,409);assert.equal((await res.json()).code,'DBK189_CREATE_ARCHIVED');assert.equal(f.writes.length,0);
  // Archive won between the initial draft check and the catalogue read.
  const g=fixture({savedDraft:{product:{_rev:'r2',...archived},inventory:{_rev:'i'}}});const race=await g.create({});assert.equal(race.status,409);assert.equal((await race.json()).code,'DBK189_CREATE_ARCHIVED');assert.ok(g.writes.every(x=>x.create));
});

test('completed legacy disabled create retry cannot publish or register stock again',async()=>{
  const f=fixture({savedDraft:{product:{_rev:'r2',available:false,ecommerceEnabled:false,posEnabled:false,dbk189Archived:false,dbk189CreateFinished:true},inventory:{_rev:'i'}}});
  const r=await f.create({});assert.equal(r.status,200);assert.ok(f.writes.every(x=>x.create));
});
test('incomplete new product cannot be edited until zero stock registration is confirmed',async()=>{
  const f=fixture({currentProduct:{dbk189CreateFinished:false}});const r=await f.edit({name:'Changed'});assert.equal(r.status,409);assert.equal((await r.json()).code,'DBK189_CREATE_PENDING');assert.equal(f.writes.length,0);
});
