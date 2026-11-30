import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readBrowserArray, writeBrowserArray } from '../lib/browser-storage.ts';
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('storage round-trip and empty array',()=>{
 const values=new Map();globalThis.window={localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}};
 assert.equal(writeBrowserArray('cart',[{id:'one'}]),true);assert.deepEqual(readBrowserArray('cart'),[{id:'one'}]);assert.equal(writeBrowserArray('cart',[]),true);assert.deepEqual(readBrowserArray('cart'),[]);
});
test('blocked storage does not crash or claim persistence',()=>{
 globalThis.window={get localStorage(){throw new DOMException('Blocked','SecurityError')}};
 assert.equal(readBrowserArray('cart'),undefined);assert.equal(writeBrowserArray('cart',[]),false);
});
test('quota failure and corrupt storage are contained per key',()=>{
 globalThis.window={localStorage:{getItem:k=>({cart:'{',wishlist:'["valid"]',orders:'{}'})[k]??null,setItem(){throw new DOMException('Full','QuotaExceededError')}}};
 assert.equal(readBrowserArray('cart'),undefined);assert.deepEqual(readBrowserArray('wishlist'),['valid']);assert.equal(readBrowserArray('orders'),undefined);assert.equal(writeBrowserArray('cart',[]),false);
});
test('commerce provider uses guarded read and write on each persisted collection',()=>{
 const src=read('components/root/commerce/CommerceProvider.tsx');for(const key of ['cart','wishlist','orders']){assert.match(src,new RegExp(`readBrowserArray<[^>]+>\\("kasiwa-${key}"\\)`));assert.ok(src.includes(`writeBrowserArray("kasiwa-${key}"`));}assert.ok(!src.includes('localStorage.setItem('));
});
test('mobile nav hooks precede checkout early return',()=>{
 const src=read('components/root/navigation/MobileBottomNav.tsx');const guard=src.indexOf('if (pathname.startsWith("/checkout"))');assert.ok(guard>src.indexOf('useEffect(()'));assert.ok(guard>src.indexOf('useState(false)'));assert.ok(guard>src.indexOf('useSession()'));
});
test('shared responsive styles are wired into both shells and POS',()=>{
 const css=read('app/globals.css');for(const s of ['-webkit-text-size-adjust: 100%','overflow-x: clip','min-inline-size: 0','10cqi','font-size: 16px','100dvh','safe-area-inset-bottom'])assert.ok(css.includes(s));assert.ok(read('app/(shop)/layout.tsx').includes('dbk-shop'));assert.ok(read('components/backoffice/BackOfficeShell.tsx').includes('dbk-workspace'));assert.ok(read('components/backoffice/PointOfSalePage.tsx').includes('dbk-pos-viewport'));assert.ok(read('components/backoffice/MetricCard.tsx').includes('dbk-metric-value'));
});
test('wide filters collapse before desktop sidebar leaves insufficient space',()=>{
 for(const name of ['InventoryManagementPage','PosOperationsPage']){const s=read(`components/backoffice/${name}.tsx`);assert.ok(s.includes('xl:grid-cols-3 2xl:grid-cols-['));}assert.ok(read('components/backoffice/PointOfSalePage.tsx').includes('flex-[1_1_140px]'));
});

// Cancellation is not an application failure when the catalogue provider unmounts.
test('DBK181 catalogue cancellation is scoped to the unmounted provider',()=>{
  const code=readFileSync(new URL('../components/root/commerce/CommerceProvider.tsx',import.meta.url),'utf8');
  assert.match(code,/signal: controller\.signal/);
  assert.match(code,/if \(cancelled \|\| controller\.signal\.aborted\) return;/);
  assert.match(code,/cancelled = true;\s*controller\.abort\(\)/);
  assert.match(code,/setCatalogueError\(/);
});
