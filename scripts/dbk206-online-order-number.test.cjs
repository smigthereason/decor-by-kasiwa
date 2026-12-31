const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const promotion = {percent:20,startsAt:'2000-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z'};
const collision = (constraint='dbk64_online_orders_order_number_key') => Object.assign(
  new Error(`duplicate key value violates unique constraint "${constraint}"`),
  {code:'23505',constraint},
);
const input = {
  email:'example@example.com', address:{fullName:'Test',phone:'0700000000',address1:'Test',city:'Nairobi',region:'Nairobi',country:'Kenya'},
  cart:[{productId:'p1',quantity:1}], paymentMethod:'Mobile money',
  expectedSubtotal:800, deliveryOptionId:'pickup', callbackBaseUrl:'https://dbk.example',
};
function harness({numbers=['DBK-COM-10000-2026'], failures=[], allocationError, providerError}={}) {
  const attempts=[], providerCalls=[], events=[], modules=new Map();
  let allocations=0;
  const sql=async(parts,...args)=>{
    const query=parts.join('?');
    if(query.includes('jsonb_to_recordset')) return [{product_id:'p1',variant_id:'',on_hand:5}];
    if(query.includes('dbk135_next_online_order_number')){
      events.push('allocate'); allocations++;
      if(allocationError)throw allocationError;
      return [{order_number:numbers.shift()}];
    }
    if(query.includes('dbk64_create_pending_checkout')){
      const snapshot=JSON.parse(args[1]); attempts.push(snapshot);
      assert.equal(args[0],snapshot.reference);
      const failure=failures.shift();
      if(failure)throw failure;
      events.push('persisted');
      return [{result:{created:true}}];
    }
    if(query.includes("payment_status='INIT_FAILED'")){ events.push('init_failed');return []; }
    throw new Error('Unexpected SQL: '+query);
  };
  const real=new Set(['lib/db/dbk64-online-core.ts','lib/db/dbk64-online-neon.ts','lib/paystack/server.ts',
    'lib/inventory/stock.ts','lib/product-pricing.ts','app/api/paystack/initialize/route.ts']);
  const mocks={
    '@/lib/db/dbk62-pos-cutover':{dbk62GetProductionSql:()=>sql},
    '@/sanity/lib/serverClient':{serverClient:{
      fetch:async()=>[{_id:'p1',name:'Plant',price:1000,retailPrice:1000,available:true}],
      create:()=>{throw Error('Unexpected Sanity write');},
    }},
    '@/lib/stores/main-store':{getMainStore:async()=>({id:'store1',name:'Main'})},
    '@/lib/dbk205-promotion-server':{getConfiguredBulkPromotion:async()=>promotion},
    '@/lib/operations/workflow':{workflowForProducts:async()=>({fulfilmentStages:[]})},
    '@/lib/shipping-server':{getDeliveryZoneById:async()=>({id:'pickup',label:'Collection',fee:0})},
    '@/lib/db/dbk109-maintenance':{dbk109MaintenanceDecision:async()=>'OPEN'},
    'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}},
  };
  const fetch=async(url,opts)=>{
    assert.equal(url,'https://api.paystack.co/transaction/initialize');
    const body=JSON.parse(opts.body);providerCalls.push(body);
    assert.equal(events.at(-1),'persisted'); events.push('provider');
    if(providerError)throw providerError;
    return Response.json({status:true,data:{authorization_url:'https://paystack.example/checkout',reference:body.reference}});
  };
  function load(file){
    if(modules.has(file))return modules.get(file).exports;
    const m={exports:{}};modules.set(file,m);
    const output=ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
    assert.equal(output.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
    const req=id=>id==='server-only'?{}:id.startsWith('node:')?require(id):id in mocks?mocks[id]:
      id.startsWith('@/')?(real.has(id.slice(2)+'.ts')?load(id.slice(2)+'.ts'):
      id==='@/lib/paystack/server'?load('lib/paystack/server.ts'):{}) : require(id);
    new Function('require','module','exports','fetch',output.outputText)(req,m,m.exports,fetch);
    return m.exports;
  }
  return {load,attempts,providerCalls,events,allocations:()=>allocations};
}
async function withEnv(fn){
  const values={DBK_INVENTORY_BACKEND:'neon',DBK64_ONLINE_BACKEND:'neon',DBK64_CUTOVER_APPROVED:'YES',PAYSTACK_SECRET_KEY:'mock-not-real'};
  const previous=Object.fromEntries([...Object.keys(values),'DBK64_ONLINE_FULFILMENT_STORE_ID'].map(k=>[k,process.env[k]]));
  Object.assign(process.env,values);delete process.env.DBK64_ONLINE_FULFILMENT_STORE_ID;
  try{await fn();}finally{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
}
test('five-digit COM number remains intact and promotion-priced order persists before one Paystack request',()=>withEnv(async()=>{
  const h=harness();
  const result=await h.load('lib/paystack/server.ts').initializePaystackCheckout(input);
  assert.equal(result.orderNumber,'DBK-COM-10000-2026');assert.equal(result.total,800);
  assert.equal(h.attempts.length,1);assert.equal(h.attempts[0].totalMinor,80000);
  assert.equal(h.providerCalls.length,1);assert.equal(h.providerCalls[0].amount,'80000');
  assert.equal(JSON.parse(h.providerCalls[0].metadata).order_number,result.orderNumber);
  assert.deepEqual(h.events,['allocate','persisted','provider']);
}));
test('actual duplicate-key recovery retains exact reference, order ID and amounts; provider sees only the successfully persisted number',()=>withEnv(async()=>{
  const h=harness({numbers:['DBK-COM-10000-2026','DBK-COM-10001-2026'],failures:[collision()]});
  const result=await h.load('lib/paystack/server.ts').initializePaystackCheckout(input);
  assert.equal(result.orderNumber,'DBK-COM-10001-2026');
  assert.equal(h.attempts.length,2);assert.equal(h.allocations(),2);
  const [first,second]=h.attempts;
  assert.deepEqual({...first,orderNumber:second.orderNumber},second);
  assert.equal(h.providerCalls.length,1);assert.equal(h.providerCalls[0].reference,second.reference);
  assert.equal(JSON.parse(h.providerCalls[0].metadata).order_number,second.orderNumber);
}));
test('unrelated unique violations and ambiguous database responses are never retried or followed by a provider call',()=>withEnv(async()=>{
  for(const failure of [collision('dbk64_online_orders_pkey'),new Error('connection interrupted'),Object.assign(new Error('duplicate key value violates unique constraint "dbk64_online_orders_order_number_key"'),{code:'08006'})]){
    const h=harness({failures:[failure]});
    await assert.rejects(h.load('lib/paystack/server.ts').initializePaystackCheckout(input),failure);
    assert.equal(h.attempts.length,1);assert.equal(h.allocations(),1);assert.equal(h.providerCalls.length,0);
  }
}));
test('exhausted bounded collision retry returns customer-safe 503 and sends no payment request',()=>withEnv(async()=>{
  const h=harness({numbers:['DBK-COM-10000-2026','DBK-COM-10001-2026','DBK-COM-10002-2026'],failures:[collision(),collision(),collision()]});
  const route=h.load('app/api/paystack/initialize/route.ts');
  const response=await route.POST(new Request('https://dbk.example/api/paystack/initialize',{method:'POST',body:JSON.stringify(input)}));
  const body=await response.json();
  assert.equal(response.status,503);assert.equal(body.code,'ONLINE_ORDER_NUMBER_UNAVAILABLE');
  assert.match(body.message,/No new payment was initiated/);assert.doesNotMatch(body.message,/dbk64|constraint|23505/);
  assert.equal(h.attempts.length,3);assert.equal(h.providerCalls.length,0);
}));
test('missing or exhausted annual sequence fails cleanly without creating an order or contacting Paystack',()=>withEnv(async()=>{
  const h=harness({allocationError:new Error('Annual online order number sequence has not been seeded; refuse checkout')});
  const route=h.load('app/api/paystack/initialize/route.ts');
  const response=await route.POST(new Request('https://dbk.example/api/paystack/initialize',{method:'POST',body:JSON.stringify(input)}));
  assert.equal(response.status,503);assert.equal((await response.json()).code,'ONLINE_ORDER_NUMBER_UNAVAILABLE');
  assert.equal(h.attempts.length,0);assert.equal(h.providerCalls.length,0);
}));
test('provider failures retain existing reconciliation path and are not retried',()=>withEnv(async()=>{
  const error=new Error('provider timeout');
  const h=harness({providerError:error});
  await assert.rejects(h.load('lib/paystack/server.ts').initializePaystackCheckout(input),error);
  assert.equal(h.providerCalls.length,1);assert.equal(h.attempts.length,1);
  assert.equal(h.events.at(-1),'init_failed');
}));
test('repair SQL preserves annual seeds, pads to at least four digits and never rewrites online orders',()=>{
  const sql=read('migration/dbk206_online_order_number_repair.sql');
  assert.match(sql,/lpad\(v_next::text, greatest\(4, length\(v_next::text\)\), '0'\)/);
  assert.doesNotMatch(sql,/lpad\(v_next::text\s*,\s*4\s*,/);
  assert.match(sql,/used\.highest > seq\.last_number/);
  assert.match(sql,/last_number = last_number \+ 1/);
  assert.match(sql,/timezone\('Africa\/Nairobi', transaction_timestamp\(\)\)/);
  assert.match(sql,/WHERE order_year = v_year AND last_number < 999999999/);
  assert.match(sql,/IF EXISTS \(SELECT 1 FROM public\.dbk64_online_orders WHERE order_number = v_order\)/);
  assert.doesNotMatch(sql,/(?:INSERT INTO|UPDATE|DELETE FROM|TRUNCATE|DROP TABLE)\s+public\.dbk64_online_orders/i);
  assert.doesNotMatch(sql,/INSERT INTO\s+public\.dbk135_online_order_sequence/i);
});
