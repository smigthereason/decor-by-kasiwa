import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {reportPaymentAmounts} from "../lib/pos/dbk75-report-core.ts";
import {mapDBK62History,mapDBK62Receipt} from "../lib/db/dbk62-pos-mapper.ts";
import {manualPaymentBreakdown, formatPosPaymentAmount, assertNeonManualPaymentAllowed, PosManualOverpaymentError} from '../lib/pos/manual-payment.ts';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('fractional overpayment requires explicit approval and preserves cents',()=>{
 const b=manualPaymentBreakdown(2519.75,2520);
 assert.equal(b.overpaidAmount,0.25);
 assert.match(formatPosPaymentAmount(b.overpaidAmount),/0\.25/);
 assert.match(formatPosPaymentAmount(b.total),/2,519\.75/);
 assert.doesNotThrow(()=>assertNeonManualPaymentAllowed(b,true));
 assert.throws(()=>assertNeonManualPaymentAllowed(b,"true"));
 assert.throws(()=>assertNeonManualPaymentAllowed(b,false),e=>e instanceof PosManualOverpaymentError && /0\.25/.test(e.message) && /2,519\.75/.test(e.message));
});
test('exact and partial payments retain the existing rules',()=>{
 const exact=manualPaymentBreakdown(2520,2520), partial=manualPaymentBreakdown(2520,2500);
 assert.doesNotThrow(()=>assertNeonManualPaymentAllowed(exact,false));
 assert.doesNotThrow(()=>assertNeonManualPaymentAllowed(partial,false));
 assert.equal(partial.balanceDue,20);
 assert.equal(partial.paymentStatus,'partially_paid');
});
test('overpayment gate and atomic ledger contract remain intact',()=>{
 const s=read('lib/pos/server.ts').split('export async function prepareDBK62ManualSale')[1].split('export function prepareDBK68Delivery')[0];
 assert.match(s,/assertNeonManualPaymentAllowed\(breakdown, input.manualOverpaymentConfirmed\)/);
 assert.match(s,/overpaymentApproved: breakdown.overpaidAmount > 0 && input.manualOverpaymentConfirmed === true/);
 assert.match(s,/manualPartialPaymentConfirmed !== true/);
 const r=read('app/api/backoffice/pos/sale/route.ts');
 assert.match(r,/cause instanceof PosManualOverpaymentError[\s\S]*?POS_OVERPAYMENT_REVIEW_REQUIRED[\s\S]*?status: 409/);
});
test('receipt readback and uncertain transport failures require reconciliation',()=>{
 const db=read('lib/db/dbk62-pos-cutover.ts');
 assert.match(db,/stockCommitted!==true[\s\S]*?try \{[\s\S]*?dbk62ReadRealOrder[\s\S]*?mapDBK62History\(persisted\)[\s\S]*?catch \(cause\)[\s\S]*?Neon sale committed but receipt readback failed/);
 const ui=read('components/backoffice/PointOfSalePage.tsx');
 assert.match(ui,/formatPosPaymentAmount\(manualExcess\)/);
 assert.match(ui,/response\.status >= 500 && payload\.retryable !== true/);
 assert.match(ui,/connection interrupted.*Check Sales History/);
});

// Exercise the actual production candidate builder with a fractional live catalogue price.
test('production manual sale builder requires approval and accepts confirmed excess, exact and partial payment',async()=>{
 const require=createRequire(import.meta.url), cache=new Map();
 const real=new Set(['lib/pos/server.ts','lib/pos/manual-payment.ts','lib/product-pricing.ts','lib/inventory/stock.ts']);
 const client={fetch:async(query)=>query.includes('paymentTransaction')?null:[{_id:'p1',name:'Fixture pillow',price:629.95,available:true,posEnabled:true}]};
 function load(file){if(cache.has(file))return cache.get(file).exports;const mod={exports:{}};cache.set(file,mod);
  const req=id=>id==='server-only'?{}:id.startsWith('node:')?require(id):id==='@/sanity/lib/serverClient'?{serverClient:client}:id==='@/lib/dbk205-promotion-server'?{getConfiguredBulkPromotion:async()=>undefined}:id.startsWith('@/')?(real.has(id.slice(2)+'.ts')?load(id.slice(2)+'.ts'):{}):require(id);
  const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function('require','module','exports',out.outputText)(req,mod,mod.exports);return mod.exports;
 }
 const server=load('lib/pos/server.ts');
 const input={requestId:'fixture-12345678',paymentMethod:'manual',customerName:'Fixture',customerPhone:'0700000000',cart:[{productId:'p1',quantity:4}],manualPaymentName:'Fixture',manualPaymentReference:'FIXTURE-12345',manualPaymentConfirmed:true,manualOverpaymentConfirmed:true};
 const seller={id:'staff1',name:'Cashier',role:'ADMIN',email:'',storeLocationId:'store1'};
 await assert.rejects(server.prepareDBK62ManualSale({...input,manualAmountReceived:2520,manualOverpaymentConfirmed:false},seller),e=>e.name==='PosManualOverpaymentError' && /0\.2/.test(e.message));
 const approved=await server.prepareDBK62ManualSale({...input,manualAmountReceived:2520},seller);
 assert.equal(approved.candidate.payment.amountMinor,252000);assert.equal(approved.candidate.overpaymentApproved,true);
 assert.equal(approved.candidate.order.items[0].unitPriceMinor,62995);
 const exact=await server.prepareDBK62ManualSale({...input,manualAmountReceived:2519.8},seller);
 assert.equal(exact.candidate.payment.amountMinor,251980);assert.equal(exact.candidate.overpaymentApproved,false);
 const partial=await server.prepareDBK62ManualSale({...input,manualAmountReceived:2500,manualPartialPaymentConfirmed:true},seller);
 assert.equal(partial.candidate.payment.amountMinor,250000);assert.equal(partial.candidate.overpaymentApproved,false);
 await assert.rejects(server.prepareDBK62ManualSale({...input,manualAmountReceived:2500},seller),/Confirm the outstanding balance/);
 await assert.rejects(server.prepareDBK62ManualSale({...input,manualAmountReceived:2520,manualPaymentConfirmed:false},seller),/Confirm the amount independently received/);
});

const k='1'.repeat(24);
const order={order_id:'dbk62.order.'+k,order_number:'DBK62-POS-'+k,store_id:'store1',seller_id:'staff1',subtotal_minor:251975,discount_minor:0,delivery_minor:0,total_minor:251975,collected_minor:252000,balance_due_minor:0,overpaid_minor:25,financial_status:'PAID',created_at:'2026-12-07T16:12:00Z',display_snapshot:{customerName:'Fixture',customerPhone:'',customerEmail:'',sellerName:'Fixture',sellerRole:'ADMIN',storeName:'Store',paymentName:'Payer',paymentReference:'FIXTURE-ABC',internalReference:'DBK-POS-abcdefgh',receiptNumber:'RCT-DBK62-POS-'+k,productNames:['Fixture'],lineDetails:[{}],deliveryLocation:'In-store purchase'},lines:[{product_id:'p1',variant_id:'',quantity:1,unit_price_minor:251975}],payments:[{provider:'manual',provider_reference:'FIXTURE-ABC',payment_purpose:'INITIAL',amount_minor:252000}]};
test('mapper credits sale price, exposes full received and excess without cash change',()=>{
 const h=mapDBK62History(order);assert.equal(h.amountPaid,2519.75);assert.equal(h.amountReceived,2520);assert.equal(h.overpaidAmount,.25);assert.equal(h.cashChangeDue,0);assert.equal(h.cashTendered,0);
 assert.equal(mapDBK62Receipt(order).overpaidAmount,.25);assert.equal(mapDBK62History({...order,refunded_minor:251975}).paymentStatus,'refunded');assert.throws(()=>mapDBK62History({...order,refunded_minor:252000}));assert.throws(()=>mapDBK62History({...order,overpaid_minor:0}));
});
test('report credits no more than sale and reconciliation retains original receipt amount',()=>{
 const h=mapDBK62History(order);assert.deepEqual(reportPaymentAmounts(h),{moneyIn:2520,delivery:0,revenue:2519.75});
 assert.deepEqual(reportPaymentAmounts({...h,deliveryFee:100,refundedAmount:20}),{moneyIn:2500,delivery:100,revenue:2399.75});
 assert.deepEqual(reportPaymentAmounts({...h,refundedAmount:2519.75}),{moneyIn:.25,delivery:0,revenue:0});
 const report=read('lib/pos/operations.ts');assert.match(report,/reportPaymentAmounts\(order\).revenue/);
 const recon=read('lib/db/dbk63-financial-neon.ts');assert.match(recon,/amount:minor\/100/);assert.match(recon,/overpaidAmount:p.payment_purpose==='INITIAL'\?history.overpaidAmount:0/);
});
test('migration is targeted and guarded, retains child approval and merchandise refund cap',()=>{
 const sql=read('migration/dbk193-manual-overpayment.sql');assert.match(sql,/DBK193_ABORT/);assert.match(sql,/EXECUTE replace\(sale,old_sale,new_sale\)/);assert.match(sql,/v_paid > v_total AND p_payload->'overpaymentApproved' IS DISTINCT FROM 'true'/);assert.match(sql,/least\(v_order.collected_minor,v_order.total_minor\)/);assert.doesNotMatch(sql,/(?:UPDATE|DELETE FROM|INSERT INTO) public\.dbk\d+_[^'\n]+ SET/i);assert.match(read('migration/dbk193-manual-overpayment-integration.sql'),/ROLLBACK;/);
});
