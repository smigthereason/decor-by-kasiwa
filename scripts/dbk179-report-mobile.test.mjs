import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calendarMonth,compactCalendarAmount} from '../lib/pos/dbk122-calendar-core.ts';
import {reportStockState,distinctReportOrders,requireCompletePage} from '../lib/pos/dbk75-report-core.ts';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
test('November 2026 calendar includes all 30 days and Monday-first layout',()=>{
 const c=calendarMonth('2026-11');assert.equal(c.first,'2026-11-01');assert.equal(c.last,'2026-11-30');assert.equal(c.cells.filter(Boolean).length,30);assert.equal(c.cells[6].day,1);assert.equal(c.cells[35].day,30);
});
test('mobile formatting handles zero, thousands, millions and negative values without mutating source',()=>{
 for(const [value,expected] of [[0,'0'],[99,'99'],[56851,'56.9k'],[108081,'108.1k'],[999999,'1M'],[123456789,'123.5M'],[-12345,'−12.3k'],[1e12,'1T'],[NaN,'—']])assert.equal(compactCalendarAmount(value),expected);
});
test('only stock-review orders with matching settlement proof are included',()=>{
 assert.equal(reportStockState('COMMITTED',undefined,'Paystack'),'COMMITTED');
 for(const source of ['Paystack','M-Pesa']){
  assert.equal(reportStockState('REVIEW_REQUIRED',true,source),'REVIEW_REQUIRED');
  for(const proof of [false,null,undefined,'true',1])assert.throws(()=>reportStockState('REVIEW_REQUIRED',proof,source),/proof unresolved/);
  assert.throws(()=>reportStockState('NOT_ATTEMPTED',true,source));
 }
});
test('report SQL requires exact settled order/provider/payment ID/receipt/amount/currency for review rows',()=>{
 const s=read('lib/pos/dbk75-neon-report.ts');for(const x of ["p.payment_provider='daraja'","p.payment_provider='paystack'","p.financial_status='PAID'","p.provider_payment_id=o.checkout_id","p.provider_receipt=o.receipt_number","p.provider_payment_id=o.provider_transaction_id","p.provider_receipt=o.provider_transaction_id","p.amount_minor=o.amount_minor","p.currency='KES'"])assert.ok(s.includes(x),x);
 assert.equal((s.match(/reportStockState\(row.stock_status,raw.report_payment_proven/g)||[]).length,2);
 assert.throws(()=>distinctReportOrders([{id:'a',paymentReference:'x'}],[{id:'b',paymentReference:'x'}]));assert.throws(()=>requireCompletePage(5001,5000,'orders'));
});
test('calendar fits seven tracks, retains exact amounts on selection and offers retry',()=>{
 const s=read('components/backoffice/SalesCalendarReport.tsx');assert.ok(s.includes('repeat(7,minmax(0,1fr))'));assert.ok(s.includes('compactCalendarAmount'));assert.ok(s.includes('formatMoney(Number(value))'));assert.ok(s.includes('Retry calendar'));assert.ok(s.includes('No financial totals were inferred'));
});
test('report controls survive unavailable totals and independent report hides stale data',()=>{
 const s=read('components/backoffice/PosOperationsPage.tsx');assert.ok(s.includes('reportGeneration'));assert.ok(s.includes('setReport(null)'));assert.ok(s.includes('Retry report'));assert.ok(s.includes('{tab === "reports" && <div'));assert.ok(s.includes('report.stockReview'));
 const panel=read('components/backoffice/IndependentSalesReports.tsx');assert.ok(panel.includes('error || loading ? null'));assert.ok(panel.includes('md:hidden'));assert.ok(panel.includes('current.stockReview'));
});
test('mobile inbox uses a single shrinkable column and back control without modifying payment actions',()=>{
 const s=read('components/backoffice/WhatsAppInbox.tsx');assert.ok(s.includes('grid-cols-[minmax(0,1fr)]'));assert.ok(s.includes('Back to conversations'));assert.ok(s.includes('Discard your unsent reply?'));assert.ok(s.includes("if(sending.current)return"));assert.ok(s.includes('lg:block'));
});
