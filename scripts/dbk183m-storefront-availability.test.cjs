const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const jsx = (type, props) => ({type, props: props || {}});
function load(file, mocks = {}) {
  const module = {exports: {}};
  const {outputText, diagnostics} = ts.transpileModule(read(file), {fileName: file, reportDiagnostics: true, compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX}});
  assert.equal(diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  new Function('require', 'module', 'exports', outputText)(id => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    throw new Error('Unexpected import: ' + id);
  }, module, module.exports);
  return module.exports;
}
const catalogue = load('lib/catalogue.ts');
function render(product, quantity = 1, variantId) {
  let stateIndex = 0;
  const noop = () => {};
  const icons = new Proxy({}, {get: (_, name) => String(name)});
  const component = load('components/root/shop/ProductDetailClient.tsx', {
    'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'fragment'},
    'react': {useMemo: fn => fn(), useState: initial => {
      const index = stateIndex++;
      return [index === 0 ? quantity : index === 1 && variantId !== undefined ? variantId : initial, noop];
    }},
    'next/image': {default: 'image'}, 'next/link': {default: 'link'},
    'framer-motion': {motion: {div: 'motion.div'}}, 'lucide-react': icons,
    '@/lib/money': {formatMoney: value => 'KES ' + value}, '@/lib/catalogue': catalogue,
    '@/components/root/commerce/CommerceProvider': {useCommerce: () => ({addToCart: noop, toggleWishlist: noop, isWishlisted: () => false, catalogueReady: true, catalogueError: null})},
    '@/components/root/shop/ProductCard': {default: 'product-card'},
    '@/lib/product-rating': {getProductRating: () => ({rating: 4, reviewCount: 1})},
    '@/components/root/shop/ProductRatingStars': {default: 'rating-stars'},
    '@/lib/product-pricing': {getPriceComparison: () => ({}), getQuantityPricingMessage: () => '', getQuantityUnitPrice: p => p.price},
    '@/components/root/analytics/ProductViewTracker': {default: 'view-tracker'},
  });
  return component.default({product, relatedProducts: []});
}
const base = {id:'p1', slug:'placemats', name:'Jute Line Placemats', category:'Dining', price:250, stock:'600 in stock', stockQuantity:600, available:true, sku:'PRIVATE-SKU', colours:[], images:[], heroImage:'', materials:[], description:'Test product', story:'', dimensions:'', care:''};
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !tree.props) return [];
  return [tree, ...nodes(tree.props.children)];
}
function visibleText(tree) {
  if (Array.isArray(tree)) return tree.map(visibleText).join(' ');
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  if (tree && typeof tree === 'object' && tree.props) return visibleText(tree.props.children);
  return '';
}
function verify(tree, label) {
  for (const device of ['mobile', 'desktop']) {
    const badge = nodes(tree).find(n => n.props['data-testid'] === `${device}-product-availability`);
    assert.ok(badge, `Missing ${device} availability`);
    assert.equal(visibleText(badge).trim(), label);
  }
  assert.doesNotMatch(visibleText(tree), /PRIVATE-SKU|600 in stock|Only \d+ left in stock/i);
}
function quantityButtons(tree) {
  return nodes(tree).filter(n => n.props['aria-label'] === 'Increase quantity');
}
test('DBK183M public desktop and mobile render binary availability and never a stock count or SKU', () => {
  verify(render(base), 'In stock');
  verify(render({...base, stock:'Low stock', stockQuantity:3}), 'In stock');
  verify(render({...base, stock:'Out of stock', stockQuantity:0}), 'Out of stock');
  verify(render({...base, available:false}), 'Out of stock');
});
test('DBK183M selected variant availability and actual quantity limits remain effective', () => {
  const product = {...base, variants:[{id:'beige',colour:'Beige',stockQuantity:3},{id:'brown',colour:'Brown',stockQuantity:0}]};
  const available = render(product, 3, 'beige');
  verify(available, 'In stock');
  assert.equal(quantityButtons(available).length, 2);
  assert.ok(quantityButtons(available).every(n => n.props.disabled));
  const unavailable = render(product, 1, 'brown');
  verify(unavailable, 'Out of stock');
  assert.ok(quantityButtons(unavailable).every(n => n.props.disabled));
  assert.ok(quantityButtons(render(product, 2, 'beige')).every(n => !n.props.disabled));
});
test('DBK183M cart hides exact stock counts, but preserves the maximum quantity control', () => {
  const source = read('app/(shop)/cart/page.tsx');
  assert.doesNotMatch(source, /Only\s+\{maximumQuantity\}/);
  assert.match(source, /disabled=\{maximumQuantity !== null && line\.quantity >= maximumQuantity\}/);
});
test('DBK183M public product metadata omits SKU and retains standard availability', () => {
  const source = read('app/(shop)/shop/[slug]/page.tsx');
  assert.doesNotMatch(source, /sku:\s*product\.sku/);
  assert.match(source, /https:\/\/schema\.org\/OutOfStock/);
  assert.match(source, /https:\/\/schema\.org\/InStock/);
});
