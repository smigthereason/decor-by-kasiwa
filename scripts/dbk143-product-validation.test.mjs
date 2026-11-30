import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dbk143ProductCreatePreflight as validate } from '../lib/products/dbk143-product-create-validation.ts';

const request = (changes = {}) => ({retailPrice:1500, wholesalePrice:'1200', wholesaleMinQuantity:'2',requiresInventoryLocation:true,storeLocationId:'store.main',...changes});

test('1500 retail and 1200 wholesale with threshold 2 can proceed',()=>{
  assert.equal(validate(request()),null);
});
test('minimum wholesale quantity cannot be omitted silently',()=>{
  assert.deepEqual(validate(request({wholesaleMinQuantity:''})),{
    field:'wholesaleMinQuantity',message:'Enter the minimum wholesale quantity (2 or more) when you set a wholesale price.'
  });
});
test('wholesale fields can both be empty for retail-only products',()=>{
  assert.equal(validate(request({wholesalePrice:'',wholesaleMinQuantity:''})),null);
});
test('a leftover threshold does not block retail-only products',()=>{
  for (const wholesalePrice of ['', '0', '0.00', ' ']) {
    for (const wholesaleMinQuantity of ['', '1', '2', 'invalid']) {
      assert.equal(validate(request({wholesalePrice, wholesaleMinQuantity})),null);
    }
  }
});
test('invalid nonzero wholesale price is not silently treated as retail-only',()=>{
  for (const wholesalePrice of ['-1', 'foo', 'Infinity']) assert.equal(validate(request({wholesalePrice}))?.field,'wholesalePrice');
});
test('wholesale price must be below retail; minimum must be an integer >= 2',()=>{
  assert.equal(validate(request({wholesalePrice:'1600'}))?.field,'wholesalePrice');
  for(const wholesaleMinQuantity of ['1','1.5','foo']) {
    assert.equal(validate(request({wholesaleMinQuantity}))?.field,'wholesaleMinQuantity');
  }
});
test('an inventory-authoritative new product must choose a store',()=>{
  assert.equal(validate(request({storeLocationId:''}))?.field,'storeLocationId');
  assert.equal(validate(request({storeLocationId:'',requiresInventoryLocation:false})),null);
});
test('client provides actionable messages, while API logs validation codes',()=>{
  const client=readFileSync(new URL('../components/backoffice/ProductCreatePage.tsx',import.meta.url),'utf8');
  const server=readFileSync(new URL('../app/api/backoffice/products/route.ts',import.meta.url),'utf8');
  assert.match(client,/dbk143ProductCreatePreflight/);
  assert.match(client,/response\.status === 400/);
  assert.match(client,/console\.warn\('\[Product save rejected\]'/);
  assert.match(server,/DBK143_WHOLESALE_MINIMUM/);
  assert.match(server,/DBK143_LOCATION_REQUIRED/);
  assert.match(server,/\[DBK product create validation\]/);
});

test('DBK181 edit uses wholesale preflight without requiring a new stock location',()=>{
  assert.equal(validate(request({requiresInventoryLocation:false,storeLocationId:''})),null);
  assert.equal(validate(request({requiresInventoryLocation:false,storeLocationId:'',wholesaleMinQuantity:''}))?.field,'wholesaleMinQuantity');
  const client=readFileSync(new URL('../components/backoffice/ProductCreatePage.tsx',import.meta.url),'utf8');
  assert.match(client,/const createIssue = dbk143ProductCreatePreflight\(/);
  assert.match(client,/requiresInventoryLocation: !isEditing/);
  assert.match(client,/!Number\.isFinite\(date\.getTime\(\)\)/);
  assert.match(client,/Sale end must be after sale start/);
  assert.match(client,/Sale price must be lower than the retail price/);
});


test('DBK181 combined editor retains saved category and lists authoritative registered stock locations',()=>{
  const client=readFileSync(new URL('../components/backoffice/ProductCreatePage.tsx',import.meta.url),'utf8');
  const api=readFileSync(new URL('../app/api/backoffice/products/[id]/route.ts',import.meta.url),'utf8');
  assert.match(client,/setPrimaryCategory\(next.primaryCategory \|\| ""\)/);
  assert.match(client,/value=\{primaryCategory\} onChange=/);
  assert.match(client,/Existing category \(not in current options\)/);
  assert.match(client,/primaryCategory === product\?\.primaryCategory\) form.delete\("primaryCategory"\)/);
  assert.match(client,/Inventory locations \(read-only\)/);
  assert.match(client,/stockLocationIds.map\(locationName\)/);
  assert.match(api,/product.stockLocationIds = \[\.\.\.new Set\(stockRows.map/);
  assert.match(client,/disabled=\{!\(Number\(wholesalePriceInput\) > 0\)\} required=\{Number\(wholesalePriceInput\) > 0\}/);
  assert.match(client,/On sale \(promotional discount\)/);
});
