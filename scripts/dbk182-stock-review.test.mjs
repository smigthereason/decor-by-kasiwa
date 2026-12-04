import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
test('calendar keeps revenue and source failure protection but moves detailed stock warning to inventory',()=>{
 const s=read('components/backoffice/SalesCalendarReport.tsx');
 assert.match(s,/report\.stockReview\|\|0\)>0&&<Link href=\{inventoryHref\}/);
 assert.doesNotMatch(s,/awaiting stock posting/);
 assert.match(s,/formatMoney\(report.totalSales\)/);
 assert.match(s,/No financial totals were inferred/);
 const ops=read('components/backoffice/PosOperationsPage.tsx');
 assert.match(ops,/inventory#stock-posting-review/);
 assert.doesNotMatch(ops,/verified paid sale\(s\) awaiting stock posting/);
});
test('only P&L retains the provisional cost warning among independent reports',()=>{
 const s=read('components/backoffice/IndependentSalesReports.tsx');
 assert.match(s,/kind === "pnl" && current && \(current.stockReview\|\|0\)>0/);
 assert.match(s,/Cost of goods sold and profit remain provisional/);
});
test('inventory count is explicit on-demand and uses existing scoped read-only report endpoint',()=>{
 const s=read('components/backoffice/InventoryStockPostingReview.tsx');
 assert.match(s,/onClick=\{\(\)=>void check\(\)\}/);
 assert.match(s,/URLSearchParams\(\{ period: "month", from, to \}\)/);
 assert.match(s,/if \(storeId\) query.set\("store", storeId\)/);
 assert.match(s,/Number.isSafeInteger\(payload.stockReview\)/);
 assert.match(s,/No count has been inferred/);
 assert.match(s,/signal: controller.signal/);
 assert.doesNotMatch(s,/method:\s*["'](?:POST|PATCH|DELETE|PUT)/);
 const inventory=read('components/backoffice/InventoryManagementPage.tsx');
 assert.match(inventory,/canChangeStock && \(role !== "MANAGER" \|\| assignedStoreId\)/);
 assert.match(inventory,/storeId=\{role === "MANAGER" \? assignedStoreId/);
 const route=read('app/api/backoffice/inventory/stock-posting-review/route.ts');
 assert.match(s,/inventory\/stock-posting-review/);
 assert.match(route,/NextResponse.json\(\{ stockReview: count \}/);
 assert.match(route,/getApiStaff\(\["ADMIN", "STORE", "MANAGER"\]\)/);
 assert.match(route,/staff.role === "MANAGER" \? staff.storeLocationId/);
});
