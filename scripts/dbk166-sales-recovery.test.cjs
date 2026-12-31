const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const root=path.resolve(__dirname,'..');const wa='254716000000';const product={id:'glue',name:'Big Hot Melt Glue Sticks',slug:'glue-sticks',price:20,stockQuantity:50,variants:false};
const products=[product,{id:'rose35',name:'3.5 Cm Rose Petals',slug:'rose-35',price:9,stockQuantity:72,variants:true,variantOptions:[{id:'white',label:'White',price:9,stockQuantity:40},{id:'pink',label:'Hot Pink',price:9,stockQuantity:32}]},{id:'rose55',name:'5.5 Cm Rose Petals',slug:'rose-55',price:15,stockQuantity:4,variants:false},{id:'pampas',name:'55 Cm Artificial Pampas Grass',slug:'pampas',price:50,stockQuantity:10,variants:false},{id:'vase',name:'Donut Vase',slug:'donut-vase',price:700,stockQuantity:3,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/donut.jpg'},{id:'pillow',name:'Knot Pillow',slug:'knot-pillow',price:800,stockQuantity:4,variants:false},{id:'natural',name:'Natural Pampas Grass',slug:'natural-pampas',price:50,stockQuantity:10,variants:false}];
function harness(extra=[],config={}){let catalogue=[...products,...extra];let syncedAt=config.stale?new Date(Date.now()-7200000).toISOString():new Date().toISOString();let order=null,abandoned=null,cartRows=[],shortlist=[],browseContext=null,viewed=null,pending=null,pendingVariant=null,deliveryContext=null,review=null,last='',lastAt=Date.now(),mode='bot',calls=0,quotes=0,modelCalls=0,reviewCalls=0;const cache=new Map();
  const db=async(parts,...v)=>{const q=parts.join('?');
    if(q.includes('FROM public.dbk64_online_orders o')){assert.match(q,/customerPhone/);assert.match(q,/LIMIT 2/);assert.equal(v[0],wa);return (config.onlineOrders||[]).filter(o=>o.owner===wa&&(!v[1]||o.order_number.toUpperCase()===v[1]||String(o.reference||'').toUpperCase()===v[1]));}
    if(q.includes('FROM public.dbk192a_learning_examples'))return config.learningRows||[];
    if(q.includes('SELECT mode'))return [{mode,delivery_context:deliveryContext,staff_review_reason:review}];
    if(q.includes('SET delivery_context=NULL')){deliveryContext=null;if(review==='Delivery quote')review=null;return [];}
    if(q.includes('SET delivery_context=')){deliveryContext=JSON.parse(v[0]);if(review!=='Wholesale enquiry')review=deliveryContext.method?'Delivery quote':review==='Delivery quote'?null:review;return [];}
    if(q.includes('SET staff_review_reason=NULL')){if(q.includes('NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders')){if(review==='Payment initiation'&&!abandoned&&!['starting','prompt_sent','review_required'].includes(order?.status))review=null;}else review=null;return [];}
    if(q.includes('SET staff_review_reason=')){if(review!=='Wholesale enquiry')review=v[0];return [];}
    if(q.includes('FROM public.dbk36_wa_messages')&&q.includes('SELECT message_text'))return [];
    if(q.includes('SELECT id FROM public.dbk36_wa_messages'))return [{id:'old-inbound'}];
    if(q.includes('SELECT image_url,message_text FROM public.dbk159_wa_outbound'))return config.sentPhotos||[];
    if(q.includes('FROM public.dbk159_wa_outbound'))return last&&Date.now()-lastAt<(q.includes("interval '15 minutes'")?900000:q.includes("interval '48 hours'")?172800000:86400000)?[{message_text:last,...(q.includes('SELECT actor_id,message_text')?{actor_id:config.lastActor||'AI'}:{})}]:[];
    if(q.includes('SELECT content'))return config.knowledgeMissing?[]:[{version:config.knowledgeVersion||28,created_at:config.knowledgePublishedAt,content:Object.fromEntries(['tone','business','delivery','returns','payments','products','examples','handover'].map(k=>[k,k==='delivery'?(config.deliveryKnowledge||'Tharaka-Nithi = 250 Shillings\nNairobi = 150 Shillings\nKiambu = 150 Shillings\nMachakos = 200 Shillings'):k==='products'&&config.productKnowledge?config.productKnowledge:k==='business'&&config.businessKnowledge?config.businessKnowledge:'test']))}];
    if(q.includes("SET mode='human'")){if(mode!=='bot')return [];mode='human';return [{wa_id:wa}];}
    if(q.includes('SELECT products_json'))return [{products_json:catalogue,synced_at:syncedAt}];
    if(q.includes('INSERT INTO public.dbk36_wa_catalogue_cache')){catalogue=JSON.parse(v[0]);syncedAt=new Date().toISOString();return [{synced_at:syncedAt}];}
    if(q.includes('SELECT product_id,quantity,variant_id'))return cartRows;
    if(q.includes('WITH dbk200_wanted AS')){const lines=JSON.parse(v[0]);if(config.multiConflict||JSON.stringify(browseContext)!==v[3]||['quoted','starting','prompt_sent','review_required'].includes(order?.status)||cartRows.length+lines.length>12||lines.some(l=>cartRows.some(r=>r.product_id===l.productId&&r.variant_id===l.variantId)))return [];cartRows.push(...lines.map(l=>({product_id:l.productId,variant_id:l.variantId,quantity:l.quantity})));shortlist=[];browseContext=null;pending=null;pendingVariant=null;return lines.map(l=>({product_id:l.productId}));}
    if(q.includes('SET browse_context=')&&q.includes('IS NOT DISTINCT FROM')){if(config.multiConflict||JSON.stringify(shortlist)!==v[2]||(browseContext===null?null:JSON.stringify(browseContext))!==v[3])return [];browseContext=JSON.parse(v[0]);pending=null;pendingVariant=null;return [{wa_id:wa}];}
    if(q.includes('SELECT pending_variant_product_id'))return pendingVariant?[pendingVariant]:[];
    if(q.includes('SELECT pending_purchase_product_id'))return pending?[pending]:[];
    if(q.includes('WITH dbk204f_wanted AS')){const lines=JSON.parse(v[0]),id=v[2];if(config.multiConflict||!pending||pending.pending_purchase_product_id!==id||pending.pending_purchase_stage!==v[3]||JSON.stringify(shortlist)!==v[4]||(browseContext===null?null:JSON.stringify(browseContext))!==v[5]||pendingVariant||['quoted','starting','prompt_sent','review_required'].includes(order?.status)||cartRows.some(r=>r.product_id===id)||cartRows.length+lines.length>12)return [];pending=null;cartRows.push(...lines.map(l=>({product_id:id,variant_id:l.variantId,quantity:l.quantity})));return lines.map(l=>({variant_id:l.variantId}));}
    if(q.includes('SET pending_purchase_product_id=NULL')){if(pending&&browseContext&&q.includes("browse_context-'visualSelection'"))delete browseContext.visualSelection;pending=null;return [];}
    if(q.includes('FROM pg_constraint'))return [{ready:!!config.variantAware}];
    if(q.includes('UPDATE public.dbk36_wa_cart_items c SET variant_id=')){const [vid,w,id,qty]=v;assert.equal(w,wa);const rows=cartRows.filter(r=>r.product_id===id);if(rows.length!==1||rows[0].variant_id||rows[0].quantity!==qty)return [];rows[0].variant_id=vid;return [{quantity:qty}];}
    if(q.includes('WITH expected AS')&&q.includes('removed AS (DELETE')){const expected=JSON.parse(v[0]),id=v[2],qty=v[3],target=v[6],actual=cartRows.filter(r=>r.product_id===id);if(config.correctionConflict||actual.length!==expected.length||!actual.every(r=>expected.some(e=>r.variant_id===e.variantId&&r.quantity===e.quantity))||!actual.some(r=>r.variant_id===target))return [];cartRows=cartRows.filter(r=>r.product_id!==id||r.variant_id===target);cartRows.find(r=>r.product_id===id&&r.variant_id===target).quantity=qty;return actual.map(r=>({variant_id:r.variant_id}));}
    if(q.includes('WITH wanted AS')){if(!pendingVariant)return [];const lines=JSON.parse(v[0]);const id=v[2];pendingVariant=null;cartRows.push(...lines.map(l=>({product_id:id,variant_id:l.variantId,quantity:l.quantity})));return lines.map(l=>({variant_id:l.variantId}));}
    if(q.includes('SET pending_variant_product_id=NULL')){pendingVariant=null;return q.includes('RETURNING wa_id')?[{wa_id:wa}]:[];}
    if(q.includes('SET pending_variant_product_id=')){pendingVariant={pending_variant_product_id:v[0],pending_variant_quantity:v[1],pending_variant_ids:JSON.parse(v[2])};return [];}
    if(q.includes("SET pending_purchase_stage='quantity'")){if(pending)pending.pending_purchase_stage='quantity';return [];}
    if(q.includes("SET pending_purchase_product_id=")&&q.includes("pending_purchase_stage='quantity'")){pending={pending_purchase_product_id:v[0],pending_purchase_stage:'quantity'};return [];}
    if(q.includes("SET pending_purchase_product_id=")&&q.includes("pending_purchase_stage='offer'")){if(q.includes('pending_purchase_stage IS NULL')&&(pending||pendingVariant))return [];pending={pending_purchase_product_id:v[0],pending_purchase_stage:'offer'};return [];}
    if(q.includes('INSERT INTO public.dbk155_wa_shortlists')){shortlist=JSON.parse(v[1]);browseContext=v[2]?JSON.parse(v[2]):null;return [];}
    if(q.includes('DELETE FROM public.dbk155_wa_shortlists')){if(q.includes('AND browse_context=')&&JSON.stringify(browseContext)!==v[1])return [];shortlist=[];browseContext=null;pending=null;pendingVariant=null;return [];}
    if(q.includes('SELECT product_ids'))return [{product_ids:shortlist,browse_context:browseContext}];
    if(q.includes('INSERT INTO public.dbk36_wa_carts')){viewed=v[1];return [];}
    if(q.includes('UPDATE public.dbk36_wa_carts')){viewed=q.includes("last_viewed_product_id=NULL")?null:v[0];return [];}
    if(q.includes('SELECT last_viewed_product_id'))return [{last_viewed_product_id:viewed}];
    if(q.includes('WITH removal AS (SELECT * FROM jsonb_to_recordset')){const removal=JSON.parse(v[0]);if(!removal.every(u=>cartRows.some(r=>r.product_id===u.productId&&r.variant_id===u.variantId&&r.quantity===u.quantity)))return [];cartRows=cartRows.filter(r=>!removal.some(u=>r.product_id===u.productId&&r.variant_id===u.variantId));return removal.map(u=>({product_id:u.productId}));}
    if(q.includes('DELETE FROM public.dbk36_wa_cart_items')){cartRows=q.includes('product_id<>')?cartRows.filter(r=>r.product_id===v[1]&&(!q.includes('variant_id<>')||r.variant_id===v[2])):q.includes('product_id=')?cartRows.filter(r=>r.product_id!==v[1]||(q.includes('variant_id=')&&r.variant_id!==v[2])):[];return [];}
    if(q.includes('WITH requested AS (SELECT * FROM jsonb_to_recordset')){const updates=JSON.parse(v[0]);if(!updates.every(u=>cartRows.some(r=>r.product_id===u.productId&&r.variant_id===u.variantId&&r.quantity===u.oldQuantity)))return [];for(const u of updates)cartRows.find(r=>r.product_id===u.productId&&r.variant_id===u.variantId).quantity=u.quantity;return updates.map(u=>({product_id:u.productId}));}
    if(q.includes('INSERT INTO public.dbk36_wa_cart_items')){const existing=cartRows.find(r=>r.product_id===v[1]&&(!config.variantAware||r.variant_id===v[3]));if(existing){if(existing.variant_id!==v[3])return [];existing.quantity=(q.includes("CASE WHEN excluded.quantity=1")||q.includes("CASE WHEN r.quantity=1"))?(v[2]===1?existing.quantity:v[2]):existing.quantity+v[2];return [{quantity:existing.quantity}];}cartRows.push({product_id:v[1],quantity:v[2],variant_id:v[3]});return [{quantity:v[2]}];}
    throw Error('Unexpected SQL: '+q);
  };
  const payments={reviewCustomerPayment:async()=>{reviewCalls++;if(config.declined){order.status='failed';return {state:'PROVIDER_DECLINED'};}return {state:config.unidentified?'REVIEW_REQUIRED':'CALLBACK_PENDING'};},abandonUnidentifiedCheckout:async(w,ref)=>{assert.equal(w,wa);assert.equal(ref,order.reference);if(!config.unidentified)return false;abandoned=order;order=null;return true;},abandonedCustomerPayment:async()=>abandoned,productionCustomerOrder:async()=>order,cancelProductionQuote:async()=>{if(order?.status==='quoted'){order.status='cancelled';return true;}return false;},createProductionCheckout:async input=>{if(config.authoritative){const core=load(path.join(root,'lib/whatsapp/dbk36-stock-check-core.ts')),pricing=load(path.join(root,'lib/product-pricing.ts'));const lines=input.cart.map(x=>({productId:x.productId,variantId:x.variantId,quantity:x.quantity,subtotal:x.subtotalMinor/100}));const issues=core.inspectAuthoritativeQuote({reference:input.reference,amountKes:input.amountKes-(input.delivery?.feeKes||0),lines},pricing.whatsappQuoteCatalogue(config.authoritative.catalogue,lines),config.authoritative.stock);if(issues.length)throw new core.CheckoutValidationError('LIVE_STORE_PRICE_OR_STOCK_NOT_VERIFIED',issues);}if(order&&['starting','prompt_sent','review_required'].includes(order.status))return {reference:order.reference,status:order.status,amountKes:order.amount_kes};if(order?.status==='quoted'&&Date.parse(order.expires_at)>Date.now()){if(order.amount_kes!==input.amountKes||JSON.stringify(order.cart_snapshot)!==JSON.stringify(input.cart))throw Error('ACTIVE_QUOTE_MISMATCH');return {reference:order.reference,status:'quoted',amountKes:order.amount_kes};}quotes++;order={reference:input.reference,amount_kes:input.amountKes,status:'quoted',expires_at:new Date(Date.now()+600000).toISOString(),pickup_confirmed_at:null,cart_snapshot:input.cart,fulfillment_mode:input.fulfillment||'pickup',...(input.delivery?{delivery_fee_kes:input.delivery.feeKes,delivery_location:input.delivery.location,delivery_county:input.delivery.county,delivery_confirmed_at:new Date().toISOString()}: {})};return {reference:order.reference,status:'quoted',amountKes:order.amount_kes};},selectProductionPayer:async(w,ref,payer)=>{assert.equal(w,wa);assert.equal(ref,order.reference);assert.equal(order.status,'quoted');order.payer_phone=payer;return order;},suspendProductionPickup:async(w,ref)=>{assert.equal(ref,order.reference);if(order.status!=='quoted')return false;order.pickup_confirmed_at=null;order.delivery_confirmed_at=null;order.payer_phone=null;return true;},confirmProductionPickup:async(w,ref)=>{assert.equal(w,wa);assert.equal(ref,order?.reference);if(order?.status!=='quoted'||config.pickupMismatch||Date.parse(order.expires_at)<=Date.now())return null;order.pickup_confirmed_at=new Date().toISOString();order.payer_phone=null;return order;},payProductionCheckout:async(w,expected)=>{assert.equal(w,wa);assert.equal(expected.reference,order.reference);assert.equal(expected.payer,order.payer_phone||wa);assert.equal(order.status,'quoted');assert.ok(order.pickup_confirmed_at||order.delivery_confirmed_at);calls++;order.status='prompt_sent';return {amountKes:order.amount_kes};}};
  function load(file){if(cache.has(file))return cache.get(file);const m={exports:{}};cache.set(file,m.exports);const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);const req=id=>{if(id==='server-only')return {};if(id==='@/sanity/lib/serverClient')return {serverClient:{fetch:async()=>config.managedCampaign??null}};if(id==='@neondatabase/serverless')return {neon:()=>db};if(id==='@/sanity/lib/catalog')return {getStoreProducts:async(channel)=>channel==='pos'&&config.authoritative?config.authoritative.stock:config.live||products};if(id==='@/lib/db/dbk36-production-payments')return payments;if(id==='@/lib/shipping-server')return {getActiveDeliveryZones:async()=>[{id:'within-cbd',label:'Within CBD',fee:100,active:true},{id:'outside-cbd-matatu',label:'Outside CBD via Matatu',fee:150,active:true},{id:'long-distance-matatu',label:'Long Distance Matatu',fee:350,active:true}]};if(id==='./dbk202-ai-budget'&&config.knowledgeReply){const actual=load(path.resolve(path.dirname(file),id+'.ts'));return {...actual,budgetedOpenAI:async(op,url,init)=>op==='knowledge'?config.knowledgeReply(JSON.parse(init.body)):actual.budgetedOpenAI(op,url,init)};}if(id==='./dbk202-ai-budget'&&config.aiBlocked)return {aiMessageBlocked:()=>true};if(id==='./dbk204-sales-agent'){const actual=load(path.resolve(path.dirname(file),id+'.ts'));return {...actual,planSalesAction:async(text,state)=>config.agentPlan?config.agentPlan(text,state):null};}if(id==='./dbk156-shopping-ai')return {planShopping:async(text)=>{modelCalls++;return config.modelPlan?config.modelPlan(text):{intent:'search',query:text,option:0,message:''};},suggestDeliveryCounty:async()=>{modelCalls++;return config.suggestedCounty||'Tharaka Nithi';}};if(id.endsWith('.mjs')&&id.startsWith('.'))return require(path.resolve(path.dirname(file),id));if(id.startsWith('.'))return load(path.resolve(path.dirname(file),id+'.ts'));return require(id);};new Function('require','module','exports',out.outputText)(req,m,m.exports);return m.exports;}
  const {handleProductionChat,refreshProductionCatalogue}=load(path.join(root,'lib/whatsapp/dbk36-production-chat.ts'));return {business:()=>load(path.join(root,'lib/whatsapp/dbk204o-business-information.ts')),knowledge:()=>load(path.join(root,'lib/whatsapp/dbk155-knowledge.ts')),refresh:refreshProductionCatalogue,cache:()=>catalogue,answer:async(text,visual,quoted)=>{const a=await handleProductionChat(wa,text,visual,quoted);last=a.reply;lastAt=Date.now();return a;},say:async (text,visual,quoted)=>{const a=await handleProductionChat(wa,text,visual,quoted);last=a.reply;lastAt=Date.now();return a.reply;},setPendingVariant:(id,qty,ids)=>{pendingVariant={pending_variant_product_id:id,pending_variant_quantity:qty,pending_variant_ids:ids};},setCart:(rows)=>{cartRows=rows||[{product_id:'glue',quantity:1,variant_id:''}];},stats:()=>({calls,quotes,modelCalls,mode}),review:()=>review,reviewCalls:()=>reviewCalls,setReview:v=>{review=v;},context:()=>deliveryContext,cart:()=>cartRows,setLast:v=>{last=v;lastAt=Date.now();},ageLast:ms=>{lastAt=Date.now()-ms;},expireOrder:ms=>{order.expires_at=new Date(Date.now()-ms).toISOString();},setContext:v=>{deliveryContext=v;},setOrder:v=>{order=v;},order:()=>order};
}
process.env.DBK36_WA_PRODUCTION_CHAT_ENABLED='YES';process.env.DBK100_WA_AI_ENABLED='YES';process.env.DBK164_PROMOTION_ENABLED='NO';

test('mixed language misspelling resolves named vase and actual price without model',async()=>{const h=harness();const r=await h.say('Donate vace ni how much');assert.match(r,/Donut Vase.*KES 700/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);});
test('multi-product request shows independent matches and excludes unrelated natural grass',async()=>{const h=harness();const r=await h.say('Need artificial pampas grass and the donuts vace');assert.match(r,/55 Cm Artificial Pampas Grass.*KES 50/);assert.match(r,/Donut Vase.*KES 700/);assert.doesNotMatch(r,/Natural Pampas/);assert.equal(h.stats().calls,0);});
test('partial results name the missing product instead of pretending both are found',async()=>{const h=harness();const r=await h.say('Artificial pampas grass and shell pillows');assert.match(r,/55 Cm Artificial Pampas Grass/);assert.match(r,/haven’t confirmed a match for: shell pillows/);assert.equal(h.stats().calls,0);});
test('wholesale review is flagged without an invented wholesale rate or payment',async()=>{const h=harness();await h.say('Donate vace ni how much');assert.match(await h.say('At wholesale because I want to resale'),/How many pieces/);assert.equal(h.stats().mode,'bot');assert.equal(h.review(),'Wholesale enquiry');assert.equal(h.stats().calls,0);});
test('future tense and Kiswahili human requests are real takeovers',async()=>{for(const phrase of ['Tomorrow will talk to a human being','Naomba kuongea na mtu']){const h=harness();assert.match(await h.say(phrase),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.stats().modelCalls,0);}});
test('no exact match offers clearly labelled alternatives and website before staff',async()=>{const h=harness();assert.match(await h.say('Shell pillows'),/Here are a few alternatives that come close:/);assert.match(await h.say('Other pillows'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);});
test('deictic message alone uses known shortlist without silently adding a product',async()=>{const h=harness();await h.say('SEARCH glue sticks');assert.match(await h.say('This'),/Do you mean Big Hot Melt/);assert.equal(h.stats().calls,0);});
test('knotted and knot terminology matches actual catalogue',async()=>{const h=harness();assert.match(await h.say('Knotted pillows'),/Knot Pillow/);assert.equal(h.stats().calls,0);});
test('delivery typo shows delivery options and no invented payment amount',async()=>{const h=harness();assert.match(await h.say('Delivary to Bungoma'),/Delivery options for Bungoma/);assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);});

test('frustration about automation acknowledges it truthfully and keeps helping',async()=>{const h=harness();assert.match(await h.say('It seems am talking to Ai'),/automated shopping assistant.*different approach/);assert.equal(h.stats().mode,'bot');assert.equal(h.review(),null);assert.equal(h.stats().calls,0);});

test('image-derived query is read-only even when caption is an explicit payment command',async()=>{const h=harness();h.setCart();await h.say('Place order');await h.say('I will collect');const r=await h.say('Send the M-PESA prompt now',{query:'cream ceramic donut vase'});assert.match(r,/may match the photo/);assert.match(r,/Donut Vase.*KES 700/);assert.equal(h.stats().calls,0);});
test('unmatched image asks one description before website and explicit human takeover',async()=>{const h=harness();const r=await h.say('Nataka hizi',{query:'unicorn statue'});assert.match(r,/describe its colour/);assert.equal(h.review(),null);assert.match(await h.say('white ceramic'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),'Product search');assert.match(await h.say('Waulize wenye duka basi'),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.stats().calls,0);});
test('photo shortlist supports natural pointer follow-up without adding a product',async()=>{const h=harness();await h.say('Nataka hizi',{query:'donut vase'});assert.match(await h.say('Hizi ziko?'),/Do you mean Donut Vase/);assert.equal(h.stats().calls,0);});

test('DBK167 exact customer named order keeps decimal dimension, quantity and option',async()=>{
 const h=harness();await h.say('SEARCH rose petals');
 const r=await h.say('Place an order for the 3.5 rose petals\nJust 1 please');
 assert.match(r,/1 × 3\.5 Cm Rose Petals/);assert.match(r,/available options:/);assert.match(r,/White.*KES 9/);assert.doesNotMatch(r,/5.5 Cm Rose/);assert.equal(h.cart().length,0);
 const added=await h.say('White');assert.match(added,/added 1 × 3.5 Cm Rose Petals \(White\)/);assert.match(added,/Cart total: KES 9/);assert.equal(h.cart()[0].quantity,1);assert.equal(h.cart()[0].variant_id,'white');
 assert.match(await h.say('Yes'),/Your order total is KES 9/);assert.equal(h.stats().calls,0);
});
test('DBK167 cart shows retained items rather than silently charging unexpected amount',async()=>{
 const h=harness();h.setCart();const r=await h.say('Place an order for the 3.5 rose petals\nJust 1 please');assert.match(r,/Which would you like/);
 const added=await h.say('White');assert.match(added,/Big Hot Melt Glue Sticks/);assert.match(added,/Cart total: KES 29/);assert.equal(h.stats().calls,0);
});
test('DBK167 Nairobi quote, rider review and continuing product enquiries before staff assignment',async()=>{
 const h=harness();h.setCart();await h.say('Place order');const rates=await h.say('Nairobi please');assert.match(rates,/Standard delivery — KES 150/);assert.doesNotMatch(rates,/KES 100|KES 350/);assert.match(rates,/rider quote/);assert.equal(h.stats().mode,'bot');
 assert.match(await h.say('Rider'),/flagged.*Nairobi/);assert.equal(h.review(),'Delivery quote');assert.equal(h.stats().mode,'bot');assert.match(await h.say('SEARCH glue sticks'),/Big Hot Melt/);
 assert.match(await h.say('Hey\nI want to pay for my order'),/delivery cost and final total/);assert.equal(h.stats().calls,0);
 assert.match(await h.say('Will collect from the store'),/Collection confirmed/);assert.equal(h.context(),null);assert.equal(h.review(),null);assert.match(await h.say('Yes'),/requested.*KES 20/);assert.equal(h.stats().calls,1);
});
test('DBK167 wholesale review can browse but cannot initiate retail charge without explicit choice',async()=>{
 const h=harness();h.setCart();await h.say('At wholesale because I want to resale');assert.match(await h.say('SEARCH glue sticks'),/Big Hot Melt/);assert.match(await h.say('Place order'),/wholesale rate/);assert.equal(h.stats().calls,0);assert.equal(h.stats().mode,'bot');assert.match(await h.say('retail please'),/Retail pricing confirmed/);assert.match(await h.say('Place order'),/Your order total/);
});

test('DBK167 existing shortlist purchase wording is preserved',async()=>{const h=harness();await h.say('SEARCH glue sticks');const r=await h.say('I want to buy this one');assert.match(r,/added 1|How many/);assert.equal(h.stats().calls,0);});
test('DBK167 explicit human request still stops automation',async()=>{const h=harness();await h.say('I want to talk to a real person');assert.equal(h.stats().mode,'human');assert.match(await h.say('SEARCH glue sticks'),/staff member will assist/);assert.equal(h.stats().calls,0);});

test('DBK168 size-specific glue lookup handles spelling and does not substitute other sizes',async()=>{const fixture=[{id:'glue7',name:'7 Mm Gluestick',slug:'7mm-gluestick',price:12,stockQuantity:50,variants:false},{id:'glue11',name:'11 Mm Glue Stick',slug:'11mm-glue-stick',price:18,stockQuantity:50,variants:false}];for(const q of ['7 mm glue stick','7mm gluestick','Do you have 7 mm glue sticks?','SEARCH 7 mm glue stick']){const h=harness(fixture);const r=await h.say(q);assert.match(r,/7 Mm Gluestick/);assert.doesNotMatch(r,/11 Mm|Big Hot Melt/);assert.equal(h.stats().calls,0);}const h=harness(fixture);assert.match(await h.say('8 mm glue stick'),/couldn’t find/i);});

test('DBK172 exact A3 search never falls back to A1 or A2',async()=>{const h=harness(['A1','A2','A3'].map(size=>({id:size,name:`${size} Picture Frame`,slug:size.toLowerCase(),price:100,stockQuantity:5,variants:false})));const result=await h.say('Do you have A3?');assert.match(result,/A3 Picture Frame/);assert.doesNotMatch(result,/A1 Picture Frame|A2 Picture Frame/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);});
test('DBK172 photo delivery request keeps Kitengela context and requires product confirmation',async()=>{const h=harness();const result=await h.say('I want these kindly delivered to kitengela');assert.match(result,/confirm the products and quantity/);assert.match(result,/kitengela/);assert.equal(h.context().county,'Kajiado');assert.equal(h.review(),'Photo and delivery request');assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);});

// DBK176: reproduce the customer's live cart and payment-status transcripts.
const dbk176Battery={id:'battery',name:'Tocebal Batteries',slug:'tocebal-batteries',price:27,stockQuantity:20,variants:false};
const dbk176Rows=()=>[{product_id:'glue',quantity:4,variant_id:''},{product_id:'rose35',quantity:1,variant_id:'white'},{product_id:'battery',quantity:2,variant_id:''}];
test('DBK176 display and named remove execute without model or repeated confirmation',async()=>{
 const h=harness([dbk176Battery]);h.setCart(dbk176Rows());
 assert.match(await h.say('Display my cart'),/Rose Petals \(White\).*× 1/);
 const removed=await h.say('Remove from cart the 3.5 cm rose petal');assert.match(removed,/removed 3.5 Cm Rose Petals/);assert.equal(h.cart().length,2);
 assert.doesNotMatch(await h.say('Display my cart'),/Rose Petals/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);
});
test('DBK176 keep only batteries preserves quantity and ambiguous target cannot delete',async()=>{
 const h=harness([dbk176Battery]);h.setCart(dbk176Rows());
 assert.match(await h.say('Remove from cart a missing item'),/couldn’t identify/);assert.equal(h.cart().length,3);
 assert.match(await h.say('Remove all products from my cart and leave only the batteries'),/kept only Tocebal Batteries/);
 assert.deepEqual(h.cart(),[{product_id:'battery',quantity:2,variant_id:''}]);assert.equal(h.stats().modelCalls,0);
});
test('DBK176 clear-all followup never resets an uncertain payment; status is factual and flags review',async()=>{
 const h=harness([dbk176Battery]);h.setCart(dbk176Rows());const order={reference:'DBKWA1234567',amount_kes:63,status:'review_required'};h.setOrder(order);
 assert.match(await h.say('Cancel my items in cart'),/clear the entire cart/);
 const cleared=await h.say('All');assert.match(cleared,/cart.*empty/);assert.match(cleared,/DBKWA1234567/);assert.equal(h.cart().length,0);assert.equal(h.order().status,'review_required');
 for(const phrase of ['What is the status of my payment?','Refresh payment status'])assert.match(await h.say(phrase),/DBKWA1234567.*awaiting confirmation/);
 for(const phrase of ['Reset my payment','Clear past payments'])assert.match(await h.say(phrase),/DBKWA1234567.*not yet confirmed as cancelled/);
 assert.equal(h.review(),'Payment initiation');assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);
});
test('DBK176 clear all items keeps paid history and can proceed with a verified failed old payment',async()=>{
 const h=harness([dbk176Battery]);h.setCart(dbk176Rows());h.setOrder({reference:'DBKWA1234567',amount_kes:63,status:'failed'});
 assert.match(await h.say('Cancel all items'),/cart.*empty/);assert.equal(h.order().status,'failed');assert.match(await h.say('Payment status'),/did not go through.*new order/);
 await h.say('SEARCH glue sticks');await h.say('Add to cart');await h.say('One');assert.match(await h.say('Place order'),/Your order total/);assert.equal(h.stats().calls,0);
});
test('DBK176 broad glue stick search returns all in-stock matching sizes, not unrelated glue or out-of-stock items',async()=>{
 const h=harness([{...product,id:'7mm',name:'7 mm Glue Stick'},{...product,id:'11mm',name:'11 mm Gluestick'},{...product,id:'5mm',name:'5 mm Glue Stick'},{...product,id:'sold',name:'9 mm Glue Sticks',stockQuantity:0},{...product,id:'gun',name:'Glue Gun'}]);
 const r=await h.say('Glue sticks');for(const name of ['Big Hot Melt','7 mm Glue Stick','11 mm Gluestick','5 mm Glue Stick'])assert.ok(r.includes(name),name);assert.doesNotMatch(r,/9 mm|Glue Gun/);assert.equal(h.stats().modelCalls,0);
 assert.match(await h.say('7 mm glue stick'),/7 mm Glue Stick/);assert.equal(h.stats().calls,0);
});
test('DBK176 named add and quantity typo advance the pending product only',async()=>{
 const h=harness([dbk176Battery]);await h.say('SEARCH batteries');assert.match(await h.say('Add the batteries to my cart'),/How many/);assert.match(await h.say('Ome'),/added 1 × Tocebal Batteries/);assert.equal(h.cart()[0].quantity,1);assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);
});

test('DBK177 natural checkout synonyms quote the cart and never charge until explicit confirmation',async()=>{
 for(const phrase of ['I want to pay for this','I want to pay','Nataka kulipia','Lipa','Lipia','Buy','Checkout','I want to buy','I want to get this']){
  const h=harness();h.setCart();const quote=await h.say(phrase);assert.match(quote,/Your order total is KES 20/,phrase);assert.equal(h.stats().calls,0);
  await h.say('Collect from store');assert.equal(h.stats().calls,0);assert.match(await h.say('I want to pay for this'),/Collection confirmed/);assert.equal(h.stats().calls,0);
  assert.match(await h.say('Send M-PESA prompt'),/requested/);assert.equal(h.stats().calls,1);
 }
});
test('DBK177 natural purchase after one photo asks quantity, not another photo or payment',async()=>{
 for(const phrase of ['I want to buy this','I want to get this','Nataka kununua hii']){const h=harness();await h.say('SEARCH donut vase');assert.match(await h.say(phrase),/How many Donut Vase/);assert.match(await h.say('One'),/added 1/);assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);}
});
test('DBK177 complete customer glue search phrases enumerate both matches',async()=>{
 const h=harness([{...product,id:'small',name:'7 mm Gluestick',price:10,stockQuantity:18648},{...product,id:'gun',name:'Glue Gun'}]);
 for(const phrase of ["I'm looking for Glue Sticks",'Are there any other glue sticks?','Show me all available glue sticks','What other glue sticks do you have?']){const r=await h.say(phrase);assert.match(r,/7 mm Gluestick/,phrase);assert.match(r,/Big Hot Melt/,phrase);assert.doesNotMatch(r,/Glue Gun/);}
 assert.equal(h.stats().modelCalls,0);
});
test('DBK177 customer delivery area and county retained, mismatched county not quoted, no STK',async()=>{
 const h=harness();h.setCart();await h.say('Place order');assert.match(await h.say('I want delivery'),/town or area and county/);assert.match(await h.say('Kikuyu, Kiambu'),/Kikuyu \(Kiambu County\)/);assert.deepEqual(h.context(),{location:'Kikuyu',county:'Kiambu'});assert.match(await h.say('I want to pay'),/Estimated total: KES 170/);assert.equal(h.stats().calls,0);
 const other=harness();assert.match(await other.say('Deliver to Kikuyu, Mombasa'),/correct county/);assert.deepEqual(other.context(),{location:'Kikuyu',county:''});assert.equal(other.stats().calls,0);
});
test('DBK177 fresh cart after removing batteries and old paid history opens a new quote, not a repeat charge',async()=>{
 const h=harness([dbk176Battery]);h.setCart([{product_id:'glue',quantity:1,variant_id:''},{product_id:'battery',quantity:1,variant_id:''}]);h.setOrder({reference:'DBKWAOLDPAID',status:'paid',amount_kes:27});
 assert.match(await h.say('Remove the batteries'),/removed Tocebal Batteries/);assert.match(await h.say('I want to pay for this'),/Your order total is KES 20/);assert.equal(h.stats().calls,0);
 await h.say('Collect from store');assert.match(await h.say('Send M-PESA prompt'),/requested/);assert.equal(h.stats().calls,1);
});
test('DBK177 generic payment words preserve an uncertain historical payment lock',async()=>{
 const h=harness();h.setCart();h.setOrder({reference:'DBKWA1234567',status:'review_required',amount_kes:63});assert.match(await h.say('Nataka kulipia'),/DBKWA1234567.*awaiting confirmation/);assert.equal(h.stats().calls,0);assert.equal(h.order().status,'review_required');
});

// DBK183 customer transcript replays, using mocked catalogue and Neon only.
test('DBK183 dummy books alias handles mixed language without AI or payment',async()=>{const h=harness([{...product,id:'books',name:'Decorative Display Books',price:1200},{...product,id:'real',name:'Notebook'}]);const r=await h.say('Nitumie hizo dummy books');assert.match(r,/Decorative Display Books.*KES 1,200/);assert.doesNotMatch(r,/Notebook/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);});
test('DBK183 absent dummy books requests description once then offers website',async()=>{const h=harness();assert.match(await h.say('Nitumie hizo dummy books'),/send it here/);assert.match(await h.say('Dummy books'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),'Product search');assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);});
test('DBK183 actual wholesale transcript retains group intent and returns website without model',async()=>{const h=harness();for(const text of ['Kindly add me Kwa group ya wholesalers','Requesting to join a wholesalers whatapp group.','Give me infor','Yesterday I was at your shop and purchased several wholesale items','Waiting','Okay']){const r=await h.say(text);assert.doesNotMatch(r,/Black Friday|confirm if|How many|registered wholesaler/);assert.equal(h.review(),'Wholesale group');}assert.match(await h.say('Just share the link to your website'),/https:\/\/www.decorbykasiwa.co.ke/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);});
test('DBK183 website lookup does not override a genuine wholesale price review',async()=>{const h=harness();await h.say('At wholesale because I want to resale');await h.say('Kindly add me Kwa group ya wholesalers');assert.equal(h.review(),'Wholesale enquiry');await h.say('Just share the link to your website');assert.equal(h.review(),'Wholesale enquiry');assert.equal(h.stats().calls,0);});

const vaseFixtures=Array.from({length:12},(_,i)=>({id:'vase-'+i,name:`Ceramic Vase ${String(i+1).padStart(2,'0')}`,slug:'ceramic-vase-'+i,category:'Vases',price:1000+i,stockQuantity:3,variants:false,imageUrl:`https://cdn.sanity.io/images/project/production/vase-${i}.jpg`}));
const pageIds=answer=>(answer.images||[]).map(i=>i.url);
test('DBK183 v2 category pagination returns five then five new catalogue photos, then remainder and exhaustion',async()=>{
 const h=harness([...vaseFixtures,{...vaseFixtures[0],id:'sold',name:'Sold Vase',stockQuantity:0},{...vaseFixtures[0],id:'notvase',name:'Ceramic Clock',category:'Clocks'}]);
 const a=await h.answer('Vases');assert.equal(pageIds(a).length,5);assert.match(a.reply,/Other vases/);assert.doesNotMatch(a.reply,/Sold Vase|Ceramic Clock/);
 const b=await h.answer('Other vases');assert.equal(pageIds(b).length,5);assert.equal(new Set([...pageIds(a),...pageIds(b)]).size,10);assert.match(b.reply,/www.decorbykasiwa.co.ke\/shop/);
 const c=await h.answer('Show more');assert.equal(new Set([...pageIds(a),...pageIds(b),...pageIds(c)]).size,13);assert.match(c.reply,/www.decorbykasiwa.co.ke\/shop/);
 assert.match(await h.say('Other vases'),/everything I can find/);assert.equal(h.review(),null);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK183 v2 photo comparison failure falls back to five similar items without claiming exact match or escalating',async()=>{
 const h=harness(vaseFixtures);const a=await h.answer('Hii iko?',{query:'white ceramic donut vase',image:{mime:'image/png',data:'AAAA'}});
 assert.equal(pageIds(a).length,5);assert.match(a.reply,/Here are a few alternatives that come close:/);assert.match(a.reply,/describe its colour/);assert.match(a.reply,/Other vases/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
 const b=await h.answer('Other vases');assert.equal(pageIds(b).length,5);assert.equal(new Set([...pageIds(a),...pageIds(b)]).size,10);assert.equal(h.cart().length,0);
});
test('DBK183 v2 retains knot pillow availability across short followups and recognizes explicit shop staff request',async()=>{
 const h=harness();assert.match(await h.say('Knot pillows'),/Knot Pillow/);assert.match(await h.say('Are they available'),/Knot Pillow/);assert.match(await h.say('Yes availability'),/Knot Pillow/);assert.equal(h.stats().modelCalls,0);assert.match(await h.say('Waulize wenye duka basi'),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.cart().length,0);
});
test('DBK183 v2 throw pillow synonyms, available variant colours and continued order intent',async()=>{
 const cushion={id:'cushion',name:'Linen Cushion',category:'Cushions',slug:'linen-cushion',price:1200,stockQuantity:5,variants:true,variantOptions:[{id:'green',label:'Green',price:1200,stockQuantity:4},{id:'gold',label:'Gold',price:1300,stockQuantity:1},{id:'red',label:'Red',price:1200,stockQuantity:0}]};
 const h=harness([cushion]);assert.match(await h.say('The throw pillows'),/Linen Cushion/);assert.match(await h.say('I am inguireing about throw pillows'),/Linen Cushion/);assert.match(await h.say('I want to order'),/Linen Cushion/);
 const a=await h.say('I want throw pillows , to order , share the colours you have I order');assert.match(a,/Green.*Gold/);assert.doesNotMatch(a,/Red/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK183 v2 unknown stock is labelled rather than claimed available',async()=>{const h=harness([{id:'unknown-pillow',name:'Velvet Knot Pillow',slug:'velvet-knot-pillow',price:1500,stockQuantity:null,variants:false}]);assert.match(await h.say('Velvet Knot Pillow'),/availability not confirmed/);assert.equal(h.stats().calls,0);});
test('DBK183 v2 quoted catalogue image keeps the referenced product rather than restarting the page',async()=>{
 const h=harness(vaseFixtures);await h.say('Vases');const a=await h.answer('Hii',{query:null,imageUrl:vaseFixtures[9].imageUrl});assert.equal(pageIds(a).length,1);assert.equal(pageIds(a)[0],vaseFixtures[9].imageUrl);assert.equal(h.cart().length,0);
});
test('DBK183 v2 unknown image asks for the product type and then shows category results',async()=>{
 const h=harness(vaseFixtures);assert.match(await h.say('',{query:null}),/What type of product is it/);const a=await h.answer('It is a vase');assert.equal(pageIds(a).length,5);assert.match(a.reply,/Other vases/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
});
test('DBK183 v2 broad category fills the first page with matching catalogue category metadata even if the name does not contain vase',async()=>{
 const fixtures=Array.from({length:6},(_,i)=>({...vaseFixtures[i],name:'Nordic Collection '+i}));const h=harness(fixtures);const a=await h.answer('Vases');assert.equal(pageIds(a).length,5);assert.match(a.reply,/Nordic Collection/);assert.equal(h.cart().length,0);
});
test('DBK183 v2 explicit inch dimension cannot substitute a different size',async()=>{const h=harness([{...vaseFixtures[0],name:'7 Inch Vase'},{...vaseFixtures[1],name:'5 Inch Vase'}]);const a=await h.say('5 Inch Vase');assert.match(a,/5 Inch Vase/);assert.doesNotMatch(a,/7 Inch Vase/);assert.equal(h.stats().calls,0);});

test('DBK183F exact out-of-stock vase and common typo are acknowledged before alternatives',async()=>{
 const p={id:'corn',name:'Long Corn Vase',slug:'long-corn-vase',price:350,stockQuantity:0,variants:true,variantOptions:[{id:'pink',label:'Pink',price:350,stockQuantity:0}]};
 for(const text of ['Long corn vase','Long cone vase','The long cone vase will do as an alternative']){const h=harness([p]);const r=await h.say(text);assert.match(r,/Long Corn Vase at KES 350.*out of stock/);assert.doesNotMatch(r,/Donut Vase/);assert.equal(h.cart().length,0);assert.match(await h.say('Other vases'),/Donut Vase/);assert.equal(h.stats().calls,0);}
});
test('DBK183F quoted catalogue confirmation retains product and asks quantity, not a new search',async()=>{
 const h=harness();await h.say('donut vase');const r=await h.say('Yes this',{query:null,imageUrl:'https://cdn.sanity.io/images/project/production/donut.jpg'});assert.match(r,/Donut Vase.*How many/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);assert.match(await h.say('2'),/added 2 × Donut Vase/);
});
test('DBK183F payment typo opens quote only, generic buy with existing cart uses cart',async()=>{
 const h=harness();h.setCart();await h.say('donut vase');assert.match(await h.say('I want pay'),/Your order total is KES 20/);assert.equal(h.stats().calls,0);
 const h2=harness();h2.setCart();await h2.say('donut vase');assert.match(await h2.say('I want to buy'),/Your order total is KES 20/);assert.equal(h2.stats().calls,0);
});
test('DBK183F screenshot advertised bundle is not accepted as live price; new A2 quantity is retained',async()=>{
 const h=harness([{id:'a3',name:'A3 Board Portrait',slug:'a3',price:300,stockQuantity:12,variants:false},{id:'a2',name:'A2 Board Portrait',slug:'a2',price:1200,stockQuantity:10,variants:false}]);
 const r=await h.say('Is the 5 pcs offer still available?',{query:'A3 portraits',offerText:'A3 portraits 1pc@300 5pcs@1000'});assert.match(r,/5pcs@1000/);assert.match(r,/can’t verify/);assert.equal(h.review(),'Advertised offer verification');assert.match(await h.say('I send my inspo'),/when you’re ready/);assert.match(await h.say('I need 4 A2 portraits'),/added 4 × A2 Board Portrait/);assert.equal(h.cart()[0].quantity,4);assert.equal(h.stats().calls,0);
});
test('DBK183F missing image analysis still browses product category from caption',async()=>{
 const h=harness();assert.match(await h.say('This vase this size',{query:null}),/Donut Vase/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
});
test('DBK183F repeat customer with verified paid order can start new cart checkout',async()=>{
 const h=harness();h.setOrder({reference:'old-paid',status:'paid',amount_kes:18});await h.say('Hello');await h.say('clear cart');h.setCart();assert.match(await h.say('I want pay'),/Your order total is KES 20/);assert.equal(h.stats().calls,0);
});

test('DBK183F pending payment cancellation does not discard cart or unlock uncertainty',async()=>{const h=harness();h.setCart();h.setOrder({reference:'old-pending',amount_kes:63,status:'review_required'});assert.match(await h.say('cancel old pending payment'),/not yet confirmed as cancelled/);assert.equal(h.order().status,'review_required');assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);assert.match(await h.say('the one on my cart'),/awaiting confirmation/);});
test('DBK183F vase with pampas request keeps both product categories visible',async()=>{const h=harness();await h.say('this vase this size',{query:null});const r=await h.say('I need the vase had shared earlier with the pampas grass');assert.match(r,/Donut Vase/);assert.match(r,/Pampas Grass/);assert.match(r,/combined price/);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);});

test('DBK183G artificial plant screenshot finds real catalogue alternatives and preserves browse pagination',async()=>{
 const plants=Array.from({length:7},(_,i)=>({id:`plant-${i}`,name:i===0?'Banana Plant':i===1?'Artificial Palm Tree':`Foliage Design ${i}`,category:'Artificial plants and trees',slug:`plant-${i}`,price:1500,stockQuantity:2,variants:false,imageUrl:`https://cdn.sanity.io/images/project/production/plant-${i}.jpg`}));
 const h=harness(plants);const first=await h.answer('Can I get this?',{query:'artificial indoor plant pink green leaves',searchTerms:['artificial plant','artificial palm tree','decorative foliage']});
 assert.match(first.reply,/Banana Plant|Artificial Palm Tree/);assert.match(first.reply,/alternatives/);assert.equal(first.images.length,5);assert.doesNotMatch(first.reply,/Donut Vase|Knot Pillow/);
 const second=await h.answer('Other plants');assert.equal(second.images.length,2);assert.ok(second.images.every(x=>!first.images.some(y=>y.url===x.url)));assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);
});
test('DBK183G category introduced without code changes is searchable and pageable',async()=>{
 const items=Array.from({length:6},(_,i)=>({id:`organiser-${i}`,name:`Studio Collection ${i}`,category:'Desk organisers',description:'Bamboo organiser',slug:`organiser-${i}`,price:300,stockQuantity:2,variants:false,imageUrl:`https://cdn.sanity.io/images/project/production/organiser-${i}.jpg`}));
 const h=harness(items);const first=await h.answer('Desk organisers');assert.equal(first.images.length,5);assert.match(first.reply,/Other desk organisers/);const second=await h.answer('Other desk organisers');assert.equal(second.images.length,1);assert.ok(!first.images.some(x=>x.url===second.images[0].url));assert.equal(h.stats().calls,0);
});
test('DBK183G exact out of stock product or SKU flags sales team and does not create a selectable purchase',async()=>{
 const item={id:'sold',name:'Long Corn Vase',sku:'DBK-LCV-HMLAS9',slug:'long-corn-vase',price:350,stockQuantity:0,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/corn.jpg'};
 for(const q of ['Long cone vase','DBK-LCV-HMLAS9']){const h=harness([item]);const r=await h.answer(q);assert.match(r.reply,/out of stock.*sales team/);assert.equal(h.review(),'Stock verification');assert.equal(r.images.length,1);await h.say('1');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}
});

test('DBK183G stale cache recovers the current storefront/Sanity catalogue and preserves selection across turns',async()=>{
 const live={id:'new-plant',name:'Caladium Plant',category:'Artificial plants',slug:'caladium-plant',price:1500,stockQuantity:3,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/caladium.jpg'};
 const old=process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED='YES';
 try{const h=harness([],{live:[...products,live],stale:true});const r=await h.answer('Caladium plant');assert.match(r.reply,/Caladium Plant.*KES 1,500/);await h.say('1');assert.equal(h.cart()[0].product_id,live.id);assert.equal(h.stats().calls,0);}finally{if(old===undefined)delete process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;else process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED=old;}
});
test('DBK183G website-only matches offer self-service links and cannot be selected or charged',async()=>{
 const old=process.env.DBK183G_PUBLIC_SEARCH_ENABLED,original=global.fetch;process.env.DBK183G_PUBLIC_SEARCH_ENABLED='YES';
 const plant={id:'website-plant',name:'Caladium Plant',category:'Artificial plants',slug:'caladium-plant',price:1500,stockQuantity:3,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/caladium.jpg'};
 try{global.fetch=async(url)=>{assert.equal(url,'https://www.decorbykasiwa.co.ke/api/catalog?channel=ecommerce');return Response.json({products:[plant]});};const h=harness();const r=await h.answer('Caladium plant');assert.match(r.reply,/found a few options on our website/);assert.match(r.reply,/Caladium Plant/);assert.doesNotMatch(r.reply,/KES 1,500/);assert.equal(r.images.length,1);assert.equal(h.review(),null);await h.say('1');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}finally{global.fetch=original;if(old===undefined)delete process.env.DBK183G_PUBLIC_SEARCH_ENABLED;else process.env.DBK183G_PUBLIC_SEARCH_ENABLED=old;}
});

test('DBK183G visually identified out-of-stock item is reviewed without cart mutation',async()=>{
 const item={id:'caladium-sold',name:'Caladium Plant',category:'Artificial plants',slug:'caladium',price:1500,stockQuantity:0,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/caladium-sold.jpg'};
 const old=process.env.OPENAI_API_KEY,original=global.fetch;process.env.OPENAI_API_KEY='mock';
 try{global.fetch=async(url,opts)=>{assert.match(url,/api.openai.com/);const body=JSON.parse(opts.body);const choices=body.input[0].content.filter(x=>x.type==='input_image').slice(1);const i=choices.findIndex(x=>x.image_url.includes('caladium-sold'));assert.ok(i>=0);return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({matches:[i+1]})}]}]});};const h=harness([item]);const r=await h.answer('Can I get this?',{query:'artificial plant',searchTerms:['caladium plant'],image:{mime:'image/png',data:'fixture'}});assert.match(r.reply,/Caladium Plant.*availability is not confirmed.*sales team/);assert.equal(h.review(),'Stock verification');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}finally{global.fetch=original;if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;}
});
test('DBK183G mixed enquiry preserves available product and flags named unavailable product for staff',async()=>{const h=harness([{id:'sold-vase',name:'Long Corn Vase',slug:'long-corn',price:350,stockQuantity:0,variants:false}]);const r=await h.say('Long corn vase and artificial pampas grass');assert.match(r,/Artificial Pampas Grass/);assert.match(r,/Long Corn Vase.*availability not confirmed/);assert.equal(h.review(),'Stock verification');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);});


test('DBK183H cart menu actions are contextual and never silently duplicate an item or send an STK',async()=>{
 const h=harness();await h.say('SEARCH glue sticks');await h.say('Add to cart');const added=await h.say('One');
 assert.match(added,/1\. Place my order/);assert.match(added,/2\. Change quantities/);assert.match(added,/3\. Remove an item/);assert.match(added,/4\. Keep shopping/);assert.doesNotMatch(added,/5\. Checkout|Show my cart/);
 assert.match(await h.say('2'),/Which cart item would you like to change/);assert.equal(h.cart()[0].quantity,1);
 await h.say('show my cart');assert.match(await h.say('3'),/Which cart item/);assert.equal(h.cart().length,1);
 await h.say('show my cart');assert.match(await h.say('4'),/Your cart is unchanged/);assert.equal(h.cart()[0].quantity,1);
 await h.say('show my cart');assert.match(await h.say('1'),/Your order total/);assert.equal(h.stats().calls,0);
});
test('DBK183H add to cart preserves old purchase phrase outside the cart menu',async()=>{
 const h=harness();await h.say('SEARCH glue sticks');await h.say('Add to cart');await h.say('One');assert.equal(h.cart()[0].quantity,1);
 assert.match(await h.say('Add to cart'),/Your cart is unchanged/);assert.equal(h.cart()[0].quantity,1);
});
test('DBK183H Sheng and typo checkout aliases still require separate payment consent',async()=>{
 for(const phrase of ['wacha nilipie hii','chekout','i wanna pay','nataka kupay','weka order']){const h=harness();h.setCart();assert.match(await h.say(phrase),/Your order total/);assert.equal(h.stats().calls,0);}
 const h=harness();h.setCart();assert.match(await h.say('nionyeshe kikapu'),/Current cart/);assert.match(await h.say('toa item 1'),/removed/);assert.equal(h.cart().length,0);
});
test('DBK183H website order support is scoped to sender and does not route receipts to product search',async()=>{
 const a=process.env.DBK64_ONLINE_READS,b=process.env.DBK65_ONLINE_OPERATIONS_READS;process.env.DBK64_ONLINE_READS='YES';process.env.DBK65_ONLINE_OPERATIONS_READS='YES';
 try{const own={owner:wa,order_number:'DBK-COM-9001-2026',reference:'DBK64-1234567890123-abcdef0123',amount_minor:10000,payment_status:'PAID',stock_status:'COMMITTED',fulfilment_status:'packed'};
 const h=harness([],{onlineOrders:[own,{...own,owner:'254700000000',order_number:'DBK-COM-9002-2026',amount_minor:999999}]});
 assert.match(await h.say('I made an order via the website.'),/DBK-COM-9001-2026.*KES 100.*packed/);
 const r=await h.answer('',{query:'pampas grass',documentType:'order_confirmation',orderReference:own.order_number});assert.match(r.reply,/packed/);assert.equal(r.images,undefined);assert.equal(h.cart().length,0);
 assert.match(await h.say('Good morning'),/DBK-COM-9001-2026/);
 assert.match(await h.say('DBK-COM-9002-2026'),/couldn’t verify/);assert.doesNotMatch(await h.say('DBK-COM-9002-2026'),/9,999/);
 assert.match(await h.say('Kindly can I get a personalized response?'),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.stats().calls,0);
 }finally{if(a===undefined)delete process.env.DBK64_ONLINE_READS;else process.env.DBK64_ONLINE_READS=a;if(b===undefined)delete process.env.DBK65_ONLINE_OPERATIONS_READS;else process.env.DBK65_ONLINE_OPERATIONS_READS=b;}
});
test('DBK183H payment screenshot is never proof of payment and lookup failure goes to staff',async()=>{const h=harness();const r=await h.answer('',{query:'pampas grass',documentType:'payment_receipt'});assert.match(r.reply,/existing order enquiry/);assert.equal(r.images,undefined);assert.equal(h.review(),'Existing order support');assert.equal(h.stats().calls,0);});
test('DBK183H existing order followup does not trap a customer in support after choosing to shop again',async()=>{
 const h=harness();await h.say('I made an order via the website');assert.equal(h.review(),'Existing order support');
 assert.match(await h.say('continue shopping'),/cart is unchanged/);const r=await h.say('Can I get this?',{query:'donut vase'});assert.match(r,/Donut Vase/);assert.doesNotMatch(r,/existing order enquiry/);assert.equal(h.stats().calls,0);
});
test('DBK183H menu choice one opens checkout, not a product addition, and quoted Sheng can select a product',async()=>{
 const h=harness();await h.say('donut vase');assert.match(await h.say('hio ndio',{query:null,imageUrl:'https://cdn.sanity.io/images/project/production/donut.jpg'}),/How many/);assert.match(await h.say('nipee mbili'),/added 2/);assert.match(await h.say('1'),/Your order total/);assert.equal(h.cart()[0].quantity,2);assert.equal(h.stats().calls,0);
});


test('DBK183I explicit cancellation routes before payment status; old unidentified checkout is abandoned without changing financial state',async()=>{
 const h=harness([],{unidentified:true});h.setOrder({reference:'DBKWA1234567',status:'review_required',amount_kes:63});h.setCart();
 assert.match(await h.say('CANCEL PAYMENT'),/old checkout.*has been abandoned/);assert.equal(h.order(),null);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,1);
 assert.match(await h.say('PAYMENT STATUS'),/payment is still under review/);
 await h.say('clear cart');h.setCart([{product_id:'vase',quantity:1,variant_id:''}]);
 assert.match(await h.say('checkout'),/KES 700/);assert.equal(h.stats().quotes,1);assert.equal(h.stats().calls,0);
});
test('DBK183I identifiable uncertain transaction is not falsely cancelled',async()=>{const h=harness();h.setOrder({reference:'DBKWA1234567',status:'review_required',amount_kes:63});assert.match(await h.say('cancel payment'),/not yet confirmed as cancelled/);assert.equal(h.order().status,'review_required');assert.equal(h.stats().calls,0);});
test('DBK183I personal photo routes to portrait assistance, not catalogue or payment',async()=>{const h=harness();h.setCart();const a=await h.answer('Send the M-PESA prompt',{query:null,documentType:'personal_photo'});assert.match(a.reply,/portrait made from this image/);assert.equal(a.images,undefined);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,1);});

test('DBK183I portrait photo followed by a bare paper size searches for portraits rather than unrelated products',async()=>{const h=harness([{id:'a3portrait',name:'A3 Board Portrait',slug:'a3-board-portrait',price:300,stockQuantity:10,variants:false},{id:'a3frame',name:'A3 Picture Frame',slug:'a3-picture-frame',price:400,stockQuantity:10,variants:false}]);await h.say('',{query:null,documentType:'personal_photo'});const r=await h.say('A3');assert.match(r,/A3 Board Portrait/);assert.doesNotMatch(r,/A3 Picture Frame/);assert.equal(h.stats().calls,0);});

// DBK183I V2: terminal attempts must not be rechecked or block the same basket.
for(const status of ['failed','cancelled'])test(`DBK183I V2 ${status} attempt is immediately removed from active checkout and can be retried`,async()=>{
 const h=harness();h.setCart();h.setOrder({reference:'DBKWA1234567',status,amount_kes:20});h.setReview('Payment initiation');
 assert.match(await h.say('cancel payment'),/unpaid checkout is cancelled/);assert.equal(h.reviewCalls(),0);assert.equal(h.review(),null);assert.equal(h.order().status,status);assert.equal(h.cart().length,1);
 assert.match(await h.say('cancel payment'),/unpaid checkout is cancelled/);assert.equal(h.reviewCalls(),0);
 assert.match(await h.say('Payment status'),/no outstanding payment/);assert.doesNotMatch(await h.say('show my cart'),/awaiting confirmation|still being checked/);
 assert.match(await h.say('checkout'),/Your order total is KES 20/);assert.equal(h.stats().quotes,1);assert.equal(h.stats().calls,0);
 assert.match(await h.say('pickup'),/Collection confirmed/);assert.match(await h.say('send M-PESA prompt'),/requested an M-PESA prompt/);assert.equal(h.stats().calls,1);
});
test('DBK183I V2 cancelling an unsubmitted quote or an empty checkout never invokes provider review',async()=>{
 const h=harness();h.setCart();assert.match(await h.say('cancel payment'),/no active checkout/);assert.equal(h.reviewCalls(),0);
 await h.say('checkout');assert.match(await h.say('cancel checkout'),/unpaid checkout is cancelled/);assert.equal(h.reviewCalls(),0);assert.equal(h.order().status,'cancelled');assert.equal(h.cart().length,1);
});
test('DBK183I V2 a provider-declined payment clears only payment review and allows a different basket immediately',async()=>{
 const h=harness([],{declined:true});h.setCart();h.setReview('Payment initiation');h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:20});
 assert.match(await h.say('cancel payment'),/unpaid checkout is cancelled/);assert.equal(h.reviewCalls(),1);assert.equal(h.review(),null);assert.equal(h.order().status,'failed');
 await h.say('clear cart');h.setCart([{product_id:'vase',quantity:1,variant_id:''}]);assert.match(await h.say('checkout'),/KES 700/);assert.equal(h.stats().calls,0);
});
test('DBK183I V2 cancellation never discards verified payment or unrelated staff support',async()=>{
 const h=harness();h.setCart();h.setOrder({reference:'DBKWA1234567',status:'paid',amount_kes:20});assert.match(await h.say('cancel payment'),/already been verified/);assert.equal(h.reviewCalls(),0);assert.equal(h.order().status,'paid');
 h.setOrder({reference:'DBKWA1234568',status:'failed',amount_kes:20});h.setReview('Wholesale enquiry');assert.match(await h.say('cancel payment'),/unpaid checkout is cancelled/);assert.equal(h.review(),'Wholesale enquiry');assert.equal(h.stats().calls,0);
});


// DBK183K language and self-service: keep the backend in control of every mutation.
test('DBK183K ordinary portrait conversation never creates a staff task or reuses a stale shortlist',async()=>{
 const h=harness([{id:'a3portrait',name:'A3 Board Portrait',slug:'a3-board-portrait',price:300,stockQuantity:10,variants:false}]);
 h.setCart();await h.say('donut vase');const photo=await h.say('',{query:null,documentType:'personal_photo'});assert.match(photo,/portrait made from this image/);assert.doesNotMatch(photo,/sales team|staff/);assert.equal(h.review(),null);
 assert.match(await h.say('ndio'),/What size portrait/);assert.match(await h.say('nataka A3'),/A3 Board Portrait/);assert.equal(h.review(),null);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
});
test('DBK183K English and Sheng browsing aliases paginate without adding or charging',async()=>{
 const h=harness(vaseFixtures);const a=await h.answer('Vases');const b=await h.answer('Mna zingine?');assert.equal(pageIds(a).length,5);assert.equal(pageIds(b).length,5);assert.equal(new Set([...pageIds(a),...pageIds(b)]).size,10);assert.match(b.reply,/options that might work|alternatives|options zinazoweza kukufaa|Hizi zinafanana/);assert.equal(h.review(),null);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK183K rejecting displayed alternatives tries the next page automatically',async()=>{
 const h=harness(vaseFixtures);const a=await h.answer('Vases');const b=await h.answer('None of them');assert.equal(pageIds(b).length,5);assert.equal(new Set([...pageIds(a),...pageIds(b)]).size,10);assert.equal(h.review(),null);assert.equal(h.cart().length,0);
});
test('DBK183K Kiswahili product nouns and read-only queries work without a model',async()=>{
 const h=harness([{id:'mirror',name:'Round Mirror',slug:'round-mirror',price:500,stockQuantity:5,variants:false}]);assert.match(await h.say('Mna vioo?'),/Round Mirror/);assert.match(await h.say('Hii ni ngapi?'),/KES 500/);h.setCart();assert.match(await h.say('Niko na nini kwa cart?'),/Current cart/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);
});
test('DBK183K new checkout phrases open a quote but never authorize a charge',async()=>{
 for(const phrase of ['ready to check out','nataka kumaliza order','weka oda']){const h=harness();h.setCart();assert.match(await h.say(phrase),/Your order total/);assert.equal(h.stats().calls,0);}
 const h=harness();h.setCart();await h.say('Nataka kucheckout?');assert.equal(h.stats().quotes,0);assert.equal(h.stats().calls,0);
});
test('DBK183K a verified existing order does not create an unnecessary staff review',async()=>{
 const a=process.env.DBK64_ONLINE_READS,b=process.env.DBK65_ONLINE_OPERATIONS_READS;process.env.DBK64_ONLINE_READS='YES';process.env.DBK65_ONLINE_OPERATIONS_READS='YES';
 try{const h=harness([],{onlineOrders:[{owner:wa,order_number:'DBK-COM-9001-2026',amount_minor:10000,payment_status:'PAID',stock_status:'COMMITTED',fulfilment_status:'packed'}]});const r=await h.say('Order status');assert.match(r,/packed/);assert.doesNotMatch(r,/flagged|sales team/);assert.equal(h.review(),null);assert.match(await h.say('Any update?'),/packed/);assert.equal(h.stats().calls,0);}finally{if(a===undefined)delete process.env.DBK64_ONLINE_READS;else process.env.DBK64_ONLINE_READS=a;if(b===undefined)delete process.env.DBK65_ONLINE_OPERATIONS_READS;else process.env.DBK65_ONLINE_OPERATIONS_READS=b;}
});


test('DBK183K V2 portrait purchase keeps quantity, applies wholesale, and routes delivery payment without STK',async()=>{
 const h=harness([{id:'portrait',name:'A4 personal Portraits',slug:'a4-portraits',price:250,stockQuantity:30,variants:true,variantOptions:[{id:'arts',label:'a4 arts',price:200,stockQuantity:10},{id:'personal',label:'a4 personal',price:250,stockQuantity:20}]},{id:'art',name:'A4 Art Portraits',slug:'a4-art-portraits',price:200,stockQuantity:20,variants:false}],{suggestedCounty:'Kiambu'});
 h.setCart();
 await h.say('',{query:null,documentType:'personal_photo'});
 assert.match(await h.say('A4 portrait'),/A4 personal Portraits/);
 assert.match(await h.say('Personal portrait'),/A4 personal Portraits/);
 assert.match(await h.say('Yes\nI want to order it'),/How many/i);
 assert.match(await h.say('I want 6 of them'),/Which would you like/);
 const added=await h.say('2');assert.match(added,/added 6 × A4 personal Portraits/);assert.match(added,/wholesale price of KES 200 each/);
 assert.match(added,/Cart total: KES 1,220/);assert.equal(h.cart().find(r=>r.product_id==='portrait').quantity,6);
 await h.say('Remove 1');assert.match(await h.say('Place my order'),/KES 1,200/);
 assert.match(await h.say('Uthiru'),/is in Kiambu County\. Is this the delivery area/i);
 assert.match(await h.say('Yes'),/Standard delivery — KES 150/);
 assert.deepEqual(h.context(),{location:'Uthiru',county:'Kiambu'});
 const delivery=await h.say('I want to pay for delivery and my order');assert.match(delivery,/Estimated total: KES 1,350/);assert.match(delivery,/WhatsApp cart does not transfer automatically/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
 assert.match(await h.say('Nataka kulipia order na delivery'),/KES 1,350/);assert.equal(h.stats().calls,0);
});
test('DBK183K V2 confirmed rate can select standard delivery and unknown county requests clarification',async()=>{
 const h=harness();h.setCart();await h.say('Place my order');await h.say('Deliver to Kikuyu, Kiambu');
 assert.match(await h.say('Standard delivery'),/Estimated total: KES 170/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
 const another=harness();another.setCart();assert.match(await another.say('I want to pay for delivery and my order'),/town or area and county/);assert.equal(another.stats().calls,0);
});


test('DBK183K V2 verified wholesale tier answers without staff review',async()=>{
 const h=harness([{id:'portrait',name:'A4 Personal Portraits',slug:'a4-portraits',price:250,stockQuantity:20,variants:false}]);
 await h.say('A4 personal portraits');
 assert.match(await h.say('At wholesale because I want to resale'),/KES 200 each for 5 or more pieces/);
 assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
});

test('DBK183K stage2 multi-line quantity edits keep selected variants and do not restart catalogue discovery',async()=>{
 const h=harness();h.setCart([{product_id:'rose35',quantity:1,variant_id:'pink'},{product_id:'vase',quantity:1,variant_id:''}]);
 const r=await h.say('I want 10 petals and 3 vases');assert.match(r,/Updated your quantities/);assert.match(r,/Rose Petals \(Hot Pink\) × 10/);assert.match(r,/Donut Vase × 3/);assert.equal(h.stats().modelCalls,0);
 assert.deepEqual(h.cart(),[{product_id:'rose35',quantity:10,variant_id:'pink'},{product_id:'vase',quantity:3,variant_id:''}]);
 assert.match(await h.say('remove 2 petals'),/Rose Petals \(Hot Pink\) × 8/);
 assert.match(await h.say('change item 1 to 4'),/Rose Petals \(Hot Pink\) × 4/);
 assert.match(await h.say('add 2 more petals'),/Rose Petals \(Hot Pink\) × 6/);
 assert.match(await h.say('I want 10 petals and 4 vases'),/Nothing has changed/);assert.equal(h.cart()[0].quantity,6);assert.equal(h.cart()[1].quantity,3);
 assert.equal(h.stats().calls,0);
});
test('DBK183K stage2 repeated selection does not inflate quantity, wholesale tier changes reprice and quote is replaced',async()=>{
 const h=harness([{id:'portrait',name:'A4 personal Portraits',slug:'a4-portraits',price:250,stockQuantity:20,variants:false}]);
 h.setCart([{product_id:'portrait',quantity:6,variant_id:''}]);
 assert.match(await h.say('A4 personal portraits'),/5\+ at KES 200/);
 assert.match(await h.say('1'),/already have 6/);assert.equal(h.cart()[0].quantity,6);
 assert.match(await h.say('Place my order'),/KES 1,200/);
 assert.match(await h.say('make it 4'),/Cart total: KES 1,000/);assert.equal(h.order().status,'cancelled');
 assert.match(await h.say('add 2 more'),/Cart total: KES 1,200/);assert.equal(h.cart()[0].quantity,6);
 assert.match(await h.say('Place my order'),/KES 1,200/);assert.equal(h.order().cart_snapshot[0].quantity,6);assert.equal(h.stats().calls,0);
});
test('DBK183K stage2 rejects edits during unresolved payment and never mutates its snapshot',async()=>{
 const h=harness();h.setCart();h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:20,cart_snapshot:[{productId:'glue',variantId:'',quantity:1,subtotalMinor:2000}]});
 assert.match(await h.say('change item 1 to 2'),/awaiting confirmation/);assert.equal(h.cart()[0].quantity,1);assert.equal(h.order().cart_snapshot[0].quantity,1);assert.equal(h.stats().calls,0);
});
test('DBK183K stage2 rider is Nairobi-only and repeated delivery destination selects standard delivery',async()=>{
 const h=harness();h.setCart();await h.say('Place order');const options=await h.say('Deliver to Kikuyu, Kiambu');assert.doesNotMatch(options,/rider/i);
 assert.match(await h.say('Rider'),/within Nairobi only/);assert.equal(h.review(),null);
 assert.match(await h.say('I prefer delivery to Kikuyu'),/Estimated total: KES 170/);assert.equal(h.stats().calls,0);
});
test('DBK183K stage2 shows verified wholesale offer on variant options and optional in-stock pairing',async()=>{
 const h=harness([{id:'portrait',name:'A4 personal Portraits',slug:'a4-portraits',price:250,stockQuantity:20,variants:true,variantOptions:[{id:'personal',label:'a4 personal',price:250,stockQuantity:20}]}]);
 await h.say('A4 personal portraits');assert.match(await h.say('1'),/Buy 5\+ at KES 200 each/);
 const pair=harness();await pair.say('SEARCH donut vase');const r=await pair.say('1');assert.match(r,/Artificial Pampas Grass.*could pair nicely/);assert.equal(pair.cart().length,1);assert.equal(pair.stats().calls,0);
});

test('DBK183K stage2 enabled delivery confirms six portraits plus fee before exactly one mocked payment request',async()=>{
 const flags={DBK183K_STANDARD_DELIVERY_PAYMENTS:'YES',DBK_INVENTORY_BACKEND:'neon',DBK62_POS_BACKEND:'neon',DBK103_WA_NEON_STOCK_ENABLED:'YES',DBK36_WA_AUTO_STOCK_ENABLED:'YES',DBK136_WA_UNIFIED_WORKFLOW:'YES'};const old=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));Object.assign(process.env,flags);
 try{const h=harness([{id:'portrait',name:'A4 personal Portraits',slug:'a4-portraits',price:250,stockQuantity:20,variants:false}]);h.setCart([{product_id:'portrait',quantity:6,variant_id:''}]);await h.say('Place order');await h.say('Deliver to Kikuyu, Kiambu');const r=await h.say('Standard delivery');assert.match(r,/Products: KES 1,200. Delivery: KES 150. Total: KES 1,350/);assert.equal(h.order().cart_snapshot[0].quantity,6);assert.equal(h.stats().calls,0);assert.match(await h.say('send M-PESA prompt'),/KES 1,350/);assert.equal(h.stats().calls,1);await h.say('send M-PESA prompt');assert.equal(h.stats().calls,1);assert.equal(h.cart()[0].quantity,6);}finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});

test('DBK183L wrappers synonyms do not return portraits or tape; equivalent messages avoid duplicate images',async()=>{
 const h=harness([{id:'wrap1',name:'Pearl Wrappers',slug:'pearl-wrappers',price:350,stockQuantity:10,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/wrap.jpg'},{id:'art3',name:'A3 Art Portraits',slug:'art3',price:300,stockQuantity:5,variants:false,searchTags:['gift wrap']},{id:'tape',name:'Green Floral Tape',slug:'tape',price:100,stockQuantity:10,variants:false},{id:'shred',name:'Shredded Gift Box Paper',slug:'shred',price:100,stockQuantity:10,variants:false}]);
 const a=await h.answer('Wrapping Paper');assert.match(a.reply,/Pearl Wrappers/);assert.doesNotMatch(a.reply,/Art Portraits|Floral Tape|Shredded/);const b=await h.answer('Gift wrap');assert.equal((b.images||[]).length,0);assert.equal(h.stats().calls,0);
});
test('DBK183L shared link asks for screenshot without searching or claiming to view video',async()=>{const h=harness();assert.match(await h.say('https://vt.tiktok.com/example/'),/screenshot.*describe/);assert.match(await h.say('Are this available'),/screenshot|product name/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);});
test('DBK183L quoted laminated product keeps product options, size and purchase context',async()=>{
 const p={id:'lam',name:'A3 printed and laminated',slug:'a3-printed-and-laminated',price:70,stockQuantity:10,variants:true,dimensions:'297 × 420 mm',variantOptions:[{id:'blue',label:'Blue design',price:70,stockQuantity:8},{id:'red',label:'Red design',price:70,stockQuantity:0}]};const h=harness([p,{id:'shelf',name:'Wall hanging shelves',slug:'shelf',price:1500,stockQuantity:5,variants:false,category:'Wall decor'}]);
 assert.match(await h.say('laminated wall decors'),/A3 printed and laminated/);const v={query:null,productSlug:p.slug};const opts=await h.say('For this what are the options',v);assert.match(opts,/Blue design/);assert.doesNotMatch(opts,/Red design|shelves/);assert.match(await h.say('Inatoshana aje?'),/297 × 420 mm/);assert.match(await h.say('yes i want to order',v),/How many/);assert.match(await h.say('2 pieces'),/Blue design/);assert.match(await h.say('Blue design'),/added 2/);assert.equal(h.stats().calls,0);
});
test('DBK183L personal photographs use personal portrait price and never empty frames or art alternatives',async()=>{const h=harness([{id:'personal',name:'A3 Personal Portraits',slug:'a3-personal',price:400,stockQuantity:10,variants:false},{id:'art',name:'A3 Art Portraits',slug:'a3-art',price:300,stockQuantity:10,variants:false},{id:'frame',name:'A3 Imported Frames',slug:'a3-frame',price:200,stockQuantity:10,variants:false}]);const photo={query:null,documentType:'personal_photo'};await h.say('',photo);assert.match(await h.say('',photo),/Which size would you like/);const a=await h.say('Yes A3',photo);assert.match(a,/A3 Personal Portraits.*KES 400/);assert.doesNotMatch(a,/Art Portraits|Imported Frames/);assert.match(await h.say('I will change this,,,am sending another to replace this',photo),/replacement photo/);assert.match(await h.say('And this one',photo),/additional personal portrait|replacement/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);});
test('DBK183L photo availability followup retains previous candidates instead of generic no match',async()=>{const h=harness();await h.say('',{query:'donut vase'});assert.match(await h.say('Do you have this'),/Donut Vase|catalogue matches above/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);});
test('DBK183L explicit agent request is a real handover',async()=>{const h=harness();assert.match(await h.say('please refer me to the agent for further enquiry'),/handed this chat/);assert.equal(h.stats().mode,'human');});

test('DBK183L v2 reusable approved search alias for any product and no payment mutation',async()=>{const h=harness([{id:'hook',name:'Small Invisible Hooks',slug:'small-invisible-hooks',price:30,stockQuantity:20,variants:false}],{productKnowledge:'Search alias: thing to mount a photo => Small Invisible Hooks'});const a=await h.say('thing to mount a photo');assert.match(a,/Small Invisible Hooks/);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);});
test('DBK183L v2 general repeated category enquiry does not resend images',async()=>{const h=harness();const first=await h.answer('vases');assert.match(first.reply,/Donut Vase/);const second=await h.answer('vases');assert.equal((second.images||[]).length,0);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);});


test('DBK184C full collection sentence confirms the same active quote despite stale catalogue, without charging',async()=>{
 const h=harness([], {stale:true});h.setCart();h.setOrder({reference:'DBKWA7423C2B',status:'quoted',amount_kes:20,fulfillment_mode:'pickup',expires_at:new Date(Date.now()+600000).toISOString(),cart_snapshot:[{productId:'glue',variantId:'',quantity:1,subtotalMinor:2000}]});
 assert.match(await h.say('I would like to collect from store'),/Collection confirmed for DBKWA7423C2B.*Shall I send an M-PESA payment prompt for KES 20/);assert.equal(h.stats().quotes,0);assert.equal(h.stats().calls,0);assert.match(await h.say('send M-PESA prompt'),/requested.*KES 20/);assert.equal(h.stats().calls,1);
});
test('DBK184C changed basket cannot confirm pickup or trigger payment',async()=>{
 const h=harness([], {pickupMismatch:true});h.setCart();await h.say('I want to pay');assert.match(await h.say('I would like to collect from store'),/cart or quote has changed.*No payment/);assert.equal(h.stats().calls,0);assert.equal(h.order().pickup_confirmed_at,null);
});
test('DBK184C confirmed delivery location in checkout goes directly to the combined payment question',async()=>{
 const flags={DBK183K_STANDARD_DELIVERY_PAYMENTS:'YES',DBK_INVENTORY_BACKEND:'neon',DBK62_POS_BACKEND:'neon',DBK103_WA_NEON_STOCK_ENABLED:'YES',DBK36_WA_AUTO_STOCK_ENABLED:'YES',DBK136_WA_UNIFIED_WORKFLOW:'YES'};const old=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));Object.assign(process.env,flags);
 try{for(const destination of ['Kikuyu, Kiambu','I would like to have it delivered to Kikuyu, Kiambu']){const h=harness();h.setCart();await h.say('I want to pay');const r=await h.say(destination);assert.match(r,/Delivery confirmed.*Products: KES 20. Delivery: KES 150. Total: KES 170.*Shall I send an M-PESA payment prompt/);assert.equal(h.stats().calls,0);assert.match(await h.say('Send M-PESA prompt'),/KES 170/);assert.equal(h.stats().calls,1);}
 const h=harness();h.setCart();await h.say('I want to pay');assert.match(await h.say('How much is delivery to Kikuyu, Kiambu?'),/Delivery options/);assert.equal(h.stats().calls,0);assert.notEqual(h.order().fulfillment_mode,'delivery');
 const enquiry=harness();assert.match(await enquiry.say('Deliver to Kikuyu, Kiambu'),/Delivery options/);assert.equal(enquiry.stats().quotes,0);
 }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
test('DBK184C yes or no after verified payment is shopping navigation, never payment consent',async()=>{
 for(const [input,expected] of [['Yes please',/What else would you like to shop for/],['No thanks',/Thank you for shopping/]]){const h=harness([], {lastActor:'SYSTEM_PAYMENT'});h.setLast('Payment verified. Would you like to continue shopping?');assert.match(await h.say(input),expected);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,0);}
});

// DBK184D: the initial checkout prompt uses configured delivery pricing.
test('DBK184D checkout offers automatic delivery pricing without promising staff confirmation',async()=>{
 const h=harness();h.setCart();const quote=await h.say('I want to pay');
 assert.match(quote,/tell me your town or area and county/);
 assert.match(quote,/I’ll calculate the delivery fee and confirm your total before payment/);
 assert.doesNotMatch(quote,/our team can confirm the cost first/i);
 assert.equal(h.stats().calls,0);
});

// DBK184E: reproduce the live conversation without losing checkout or cart context.
test('DBK184E remove multiple lines together, then handle numeric removal follow-up',async()=>{
 const rows=()=>[{product_id:'vase',quantity:1,variant_id:''},{product_id:'rose35',quantity:1,variant_id:'pink'},{product_id:'glue',quantity:2,variant_id:''}];
 const h=harness();h.setCart(rows());assert.match(await h.say('Remove item 1 and 2'),/removed Donut Vase and 3.5 Cm Rose Petals/);assert.deepEqual(h.cart(),[rows()[2]]);assert.equal(h.stats().calls,0);
 const b=harness();b.setCart(rows());assert.match(await b.say('Remove item 1 and 9'),/Nothing has changed/);assert.equal(b.cart().length,3);assert.match(await b.say('1'),/removed Donut Vase/);assert.equal(b.cart().length,2);
 const c=harness();c.setCart(rows());await c.say('Show my cart');assert.match(await c.say('3'),/Which cart item/);assert.match(await c.say('1 and 2'),/removed Donut Vase and 3.5 Cm Rose Petals/);assert.deepEqual(c.cart(),[rows()[2]]);
 const d=harness();d.setCart(rows());d.setOrder({reference:'DBKWA1234567',status:'review_required',amount_kes:50});assert.match(await d.say('Remove item 1 and 2'),/awaiting confirmation/);assert.equal(d.cart().length,3);assert.equal(d.stats().calls,0);
});
test('DBK184E Kabete split county confirmation goes directly to payment question when enabled',async()=>{
 const flags={DBK183K_STANDARD_DELIVERY_PAYMENTS:'YES',DBK_INVENTORY_BACKEND:'neon',DBK62_POS_BACKEND:'neon',DBK103_WA_NEON_STOCK_ENABLED:'YES',DBK36_WA_AUTO_STOCK_ENABLED:'YES',DBK136_WA_UNIFIED_WORKFLOW:'YES'};const old=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));Object.assign(process.env,flags);
 try{for(const answer of ['Yes\nKiambu county','Yes, Kiambu County','Kabete, Kiambu county','Yes']){const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Check out');assert.match(await h.say('Delivery kabete'),/is in Kiambu County\. Is this the delivery area/i);assert.equal(h.context().location,'kabete');assert.equal(h.context().county,'');assert.equal(h.context().countyConfirmation.county,'Kiambu');const r=await h.say(answer);assert.match(r,/Delivery confirmed.*kabete, Kiambu County.*Products: KES 20. Delivery: KES 150. Total: KES 170.*Shall I send an M-PESA payment prompt/i);assert.equal(h.stats().calls,0);assert.match(await h.say('Send M-PESA prompt'),/KES 170/);assert.equal(h.stats().calls,1);}
 const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Check out');await h.say('Delivery kabete');process.env.DBK183K_STANDARD_DELIVERY_PAYMENTS='NO';assert.match(await h.say('Yes\nKiambu county'),/Standard delivery payment is not yet available/);assert.equal(h.stats().calls,0);assert.deepEqual(h.context(),{location:'kabete',county:'Kiambu'});
 }finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});

// DBK187: exact customer transcript, retain quantity through quoted product and variant.
const dbk187Cherry={id:'cherry',name:'LED Cherry Blossom Lights',slug:'led-cherry-blossom-lights',price:300,stockQuantity:20,variants:true,variantOptions:[{id:'pink',label:'pink',price:300,stockQuantity:10},{id:'white',label:'white',price:300,stockQuantity:10}],imageUrl:'https://cdn.sanity.io/images/project/production/cherry.jpg'};
const dbk187Candles={id:'candles',name:'4 pcs Led Candles',slug:'4-pcs-led-candles',price:1500,stockQuantity:10,variants:false};
test('DBK187 quoted cherry blossom, 5 PCs, pink retains all five and does not search candles',async()=>{
 const h=harness([dbk187Cherry,dbk187Candles]);
 assert.match(await h.say('I want pink cherry blossom lights'),/LED Cherry Blossom Lights/);
 assert.match(await h.say('I want this one',{query:null,productSlug:dbk187Cherry.slug}),/How many/);
 const options=await h.answer('5 PCs');assert.match(options.reply,/pink/);assert.doesNotMatch(options.reply,/Candles/);assert.equal(h.cart().length,0);
 assert.match(await h.say('pink'),/added 5 × LED Cherry Blossom Lights \(pink\)/);assert.deepEqual(h.cart(),[{product_id:'cherry',quantity:5,variant_id:'pink'}]);assert.equal(h.stats().calls,0);
});
test('DBK187 equivalent quantities and Kenyan phrasing are scoped to selected product',async()=>{
 for(const phrase of ['5pcs','5 pc','5 pieces','five pcs','nipee 5 pcs','Nataka tano','tano tafadhali']){
  const h=harness([dbk187Cherry,dbk187Candles]);await h.say('I want pink cherry blossom lights');await h.say('I want this one',{query:null,productSlug:dbk187Cherry.slug});
  const options=await h.say(phrase);assert.match(options,/5 × LED Cherry Blossom Lights/ ,phrase);assert.match(options,/pink/);assert.doesNotMatch(options,/Candles/);assert.equal(h.cart().length,0);assert.match(await h.say('pink please'),/added 5 ×/);assert.equal(h.cart()[0].quantity,5);assert.equal(h.stats().calls,0);
 }
});
test('DBK187 quantity with no selected product or unavailable stock never searches pcs or charges',async()=>{
 const no=harness([dbk187Cherry,dbk187Candles]);assert.match(await no.say('5 PCs'),/Which product/);assert.equal(no.cart().length,0);assert.equal(no.stats().calls,0);
 const h=harness([dbk187Cherry,dbk187Candles]);await h.say('I want pink cherry blossom lights');await h.say('I want this one',{query:null,productSlug:dbk187Cherry.slug});assert.match(await h.say('21 pcs'),/between 1 and 20/);assert.match(await h.say('11 pcs'),/can’t verify stock/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK187 actual checkout preserves quantity and delivery total, and only explicit assent initiates payment',async()=>{
 const flags={DBK183K_STANDARD_DELIVERY_PAYMENTS:'YES',DBK_INVENTORY_BACKEND:'neon',DBK62_POS_BACKEND:'neon',DBK103_WA_NEON_STOCK_ENABLED:'YES',DBK36_WA_AUTO_STOCK_ENABLED:'YES',DBK136_WA_UNIFIED_WORKFLOW:'YES'};const old=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));Object.assign(process.env,flags);
 try{const h=harness([dbk187Cherry,dbk187Candles]);await h.say('I want pink cherry blossom lights');await h.say('I want this one',{query:null,productSlug:dbk187Cherry.slug});await h.say('5 PCs');const added=await h.say('pink');assert.match(added,/Cart total: KES 1,500/);assert.match(added,/Just tell me what you’d like to do/);assert.match(await h.say('I want to pay'),/KES 1,500/);assert.match(await h.say('Kathiani, Machakos'),/Products: KES 1,500. Delivery: KES 200. Total: KES 1,700/);assert.equal(h.stats().calls,0);assert.match(await h.say('Yes'),/KES 1,700/);assert.equal(h.stats().calls,1);assert.equal(h.order().cart_snapshot[0].quantity,5);}finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});

const dbk195Flowers=[
 {id:'cherry',name:'Cherry Blossom Flowers Bunches',slug:'cherry',price:350,stockQuantity:10,variants:true,variantOptions:[{id:'pink',label:'Pink',price:350,stockQuantity:6},{id:'white',label:'White',price:350,stockQuantity:4}]},
 {id:'flower-vase',name:'Long Flower Vase',slug:'flower-vase',price:500,stockQuantity:8,variants:false},
 {id:'flower-wrap',name:'Ombre Flower Wrappers',slug:'flower-wrap',price:100,stockQuantity:8,variants:false},
 {id:'delphinium',name:'Delphinium Flower Bunch',slug:'delphinium',price:600,stockQuantity:8,variants:false}
];
test('DBK195 explicit pink cherry blossom and tano override old flower shortlist without payment',async()=>{
 const h=harness(dbk195Flowers);await h.say('Mko na flowers');
 const result=await h.say('Nataka pink cherry blossom. Nipee tano');
 assert.match(result,/added 5 × Cherry Blossom Flowers Bunches \(Pink\)/);assert.match(result,/Cart total: KES 1,750/);assert.doesNotMatch(result,/1\. Place my order/);
 assert.deepEqual(h.cart(),[{product_id:'cherry',quantity:5,variant_id:'pink'}]);assert.equal(h.stats().calls,0);
 const quote=await h.say('Sawa, nataka kulipia hizo');assert.match(quote,/Your order total is KES 1,750/);assert.equal(h.stats().calls,0);
});
test('DBK195 flower discovery excludes accessories and unknown colour never changes basket',async()=>{
 const h=harness(dbk195Flowers);const flowers=await h.say('Mko na flowers');assert.match(flowers,/Delphinium/);assert.doesNotMatch(flowers,/Long Flower Vase|Ombre Flower Wrappers/);
 const result=await h.say('Nataka purple cherry blossom. Nipee tano');assert.match(result,/purple cherry blossom/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK195 insufficient requested colour stock cannot silently switch colour or quantity',async()=>{
 const h=harness(dbk195Flowers);const result=await h.say('Nataka white cherry blossom. Nipee tano');assert.match(result,/stock/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK195 observed clarification cue actually changes a pilot shopping reply, not just a dashboard count',async()=>{
 const keys=['DBK195_LEARNED_STYLE_ENABLED','DBK192A_SILENT_LEARNING_ENABLED','DBK186_PASSIVE_LEARNING_ENABLED'];const old=keys.map(k=>process.env[k]);
 try{for(const key of keys)process.env[key]='YES';
 const h=harness(dbk195Flowers,{learningRows:[{cue:'clarify',groups:5}]});assert.match(await h.say('Mko na flowers'),/Kuna aina fulani/);assert.match(await h.say('Show me options'),/Delphinium/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
 const h2=harness(dbk195Flowers,{learningRows:[{cue:'clarify',groups:2}]});assert.match(await h2.say('Mko na flowers'),/Delphinium/);
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});

const dbk196Cherry=[
 {id:'bunches',name:'Cherry Blossom Flowers Bunches',slug:'cherry-blossom-flowers',price:450,wholesalePrice:350,wholesaleMinQuantity:5,stockQuantity:20,variants:true,variantOptions:[{id:'pink55',label:'pink / 55cm',price:450,stockQuantity:10},{id:'white55',label:'white / 55cm',price:450,stockQuantity:10}]},
 {id:'led',name:'LED Cherry Blossom Lights',slug:'cherry-blossom-lights',price:600,stockQuantity:10,variants:true,variantOptions:[{id:'pinkled',label:'Pink',price:600,stockQuantity:10}]},
 {id:'rattan',name:'1.6M Cherry Blossom LED Rattan',slug:'cherry-blossom-led-rattan',price:1100,stockQuantity:10,variants:true,variantOptions:[{id:'pinkrattan',label:'Pink',price:1100,stockQuantity:10}]},
 {id:'vines',name:'2.1M Cherry Blossom Vines – Artificial Hanging Décor',slug:'cherry-blossom-vines',price:800,stockQuantity:12,variants:true,variantOptions:[{id:'pinkvine',label:'Pink',price:800,stockQuantity:10}]},
 {id:'diffuser',name:'Dried Flowers Reed Diffuser',slug:'reed-diffuser',price:800,stockQuantity:12,variants:false},
 {id:'delphinium2',name:'Delphinium Flower Bunch',slug:'delphinium-flower-bunch',price:600,stockQuantity:12,variants:false}
];
test('DBK196 live flower context excludes lights and diffusers; ambiguous request retains pink and five for pricing and explicit selection',async()=>{
 const h=harness(dbk196Cherry);const list=await h.say('Mko na flowers?');assert.doesNotMatch(list,/LED Cherry Blossom Lights|LED Rattan|Reed Diffuser/);
 const clarification=await h.say('Nataka pink cherry blossom. Nipee tano');assert.match(clarification,/pink cherry blossom 5/);assert.match(clarification,/Flowers Bunches/);assert.match(clarification,/Vines/);assert.doesNotMatch(clarification,/LED|Rattan/);assert.equal(h.cart().length,0);
 const quote=await h.say('Hizo tano ni how much?');assert.match(quote,/pink \/ 55cm.*5 × KES 350 = KES 1,750 \(wholesale\)/);assert.match(quote,/Vines.*5 × KES 800 = KES 4,000/);assert.doesNotMatch(quote,/white \/ 55cm|LED/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
 const added=await h.say('Flower Bunches');assert.match(added,/added 5 × Cherry Blossom Flowers Bunches \(pink \/ 55cm\)/);assert.match(added,/Cart total: KES 1,750/);assert.deepEqual(h.cart(),[{product_id:'bunches',quantity:5,variant_id:'pink55'}]);
 assert.match(await h.say('Hizo tano ni how much?'),/5 × KES 350 = KES 1,750/);assert.equal(h.stats().calls,0);
});
test('DBK196 Instagram unknown product uses eligible photo guidance ahead of generic search',async()=>{
 const keys=['DBK195_LEARNED_STYLE_ENABLED','DBK192A_SILENT_LEARNING_ENABLED','DBK186_PASSIVE_LEARNING_ENABLED'];const old=keys.map(k=>process.env[k]);try{for(const k of keys)process.env[k]='YES';
 const h=harness(dbk196Cherry,{learningRows:[{cue:'photo',groups:9}]});h.setCart();const a=await h.answer('Niliona flowers kwa Instagram lakini sijui jina');assert.match(a.reply,/nitumia screenshot/);assert.doesNotMatch(a.reply,/alternatives|describe|KES/);assert.equal(a.images,undefined);assert.equal(h.stats().modelCalls,0);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
 const h2=harness(dbk196Cherry,{learningRows:[{cue:'photo',groups:1}]});assert.match(await h2.say('Niliona flowers kwa Instagram lakini sijui jina'),/nidescribe.*screenshot/);
 }finally{keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
test('DBK196 explicit light request overrides flower context; mismatched pricing quantity never silently changes cart',async()=>{
 const h=harness(dbk196Cherry);await h.say('Mko na flowers?');const light=await h.say('Nataka pink cherry blossom lights. Nipee tano');assert.match(light,/added 5 × LED Cherry Blossom Lights/);assert.equal(h.cart()[0].product_id,'led');assert.equal(h.stats().calls,0);
 const h2=harness(dbk196Cherry);await h2.say('Mko na flowers?');await h2.say('Nataka pink cherry blossom. Nipee tano');assert.match(await h2.say('Hizo tatu ni how much?'),/confirm the design and new quantity/);assert.equal(h2.cart().length,0);assert.equal(h2.stats().calls,0);
});
test('DBK196 an ambiguous named request cannot be converted to a legacy quantity-one cart mutation',async()=>{
 for(const phrase of ['1','yes','5','add to cart']){const h=harness(dbk196Cherry);await h.say('Mko na flowers?');await h.say('Nataka pink cherry blossom. Nipee tano');const r=await h.say(phrase);assert.match(r,/Which design|confirm the product|Which product/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}
});

// DBK197 actual customer transcript and semantic proposal boundary.
async function withContextPilot(fn){const keys=['DBK197_CONTEXT_LEARNING_ENABLED','DBK192A_SILENT_LEARNING_ENABLED','DBK186_PASSIVE_LEARNING_ENABLED','DBK184_EC_ENABLED','DBK184_EC_QUEUE_MODE','DBK184_EC_TEST_NUMBERS'];const old=keys.map(k=>process.env[k]);try{keys.slice(0,4).forEach(k=>process.env[k]='YES');process.env.DBK184_EC_QUEUE_MODE='pilot';process.env.DBK184_EC_TEST_NUMBERS=wa;await fn();}finally{keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}}
test('DBK197 semantic selection proposes verified option then requires fresh assent before adding',async()=>withContextPilot(async()=>{
 const h=harness(dbk196Cherry,{modelPlan:text=>text==='zile za kuweka kwa vase'?{intent:'details',query:'',option:1,message:''}:{intent:'search',query:text,option:0,message:''}});
 await h.say('Mko na flowers?');await h.say('Nataka pink cherry blossom. Nipee tano');await h.say('Hizo tano ni how much?');
 const proposal=await h.say('zile za kuweka kwa vase');assert.match(proposal,/Would you like me to add 5 × Cherry Blossom Flowers Bunches \(pink\) to your cart/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
 assert.match(await h.say('Yes'),/added 5 × Cherry Blossom Flowers Bunches/);assert.deepEqual(h.cart(),[{product_id:'bunches',quantity:5,variant_id:'pink55'}]);assert.equal(h.stats().calls,0);
}));
test('DBK197 natural model purchase proposal is read-only until a separate explicit confirmation',async()=>withContextPilot(async()=>{
 const h=harness(dbk196Cherry,{modelPlan:()=>({intent:'details',query:'Cherry Blossom Flowers Bunches',option:0,message:'',proposal:{quantity:5,colour:'pink'}})});
 const proposal=await h.say('ninaomba yale maua ya cherry blossom tano tafadhali');assert.match(proposal,/Would you like me to add 5 × Cherry Blossom Flowers Bunches \(pink\) to your cart/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
 assert.match(await h.say('Yes'),/added 5 × Cherry Blossom Flowers Bunches/);assert.equal(h.cart()[0].quantity,5);assert.equal(h.stats().calls,0);
}));
test('DBK197 model clarification before generic browse, no cart or payment mutation',async()=>withContextPilot(async()=>{
 const h=harness(dbk196Cherry,{modelPlan:()=>({intent:'clarify',query:'',option:0,message:'Which design are you looking for?'})});
 assert.equal(await h.say('Mko na flowers?'),'Which design are you looking for?');assert.equal(h.cart().length,0);assert.equal(h.stats().modelCalls,1);assert.equal(h.stats().calls,0);
}));

const dbk198Mat={id:'mat',name:'Bathroom Dot Mats',slug:'bathroom-dot-mats',price:700,stockQuantity:20,variants:true,variantOptions:[{id:'pink',label:'Pink',price:700,stockQuantity:10},{id:'black',label:'Black',price:700,stockQuantity:10}]};
test('DBK198 active mat colour selection resolves both variants before generic search',async()=>{const h=harness([dbk198Mat],{variantAware:true});h.setPendingVariant('mat',2,['pink','black']);h.setLast('Sure, 2 × Bathroom Dot Mats. Here are the available options: Pink and Black. Which would you like?');const result=await h.say('Pink and black');assert.match(result,/added 2 × Bathroom Dot Mats/);assert.deepEqual(h.cart(),[{product_id:'mat',variant_id:'pink',quantity:1},{product_id:'mat',variant_id:'black',quantity:1}]);assert.match(result,/1,400/);assert.equal(h.stats().calls,0);});
test('DBK198 old schema clarifies both variants without pretending cart succeeded',async()=>{const h=harness([dbk198Mat]);h.setPendingVariant('mat',2,['pink','black']);assert.match(await h.say('Meant bathroom dot mat Pink and black Both options'),/Nothing has been added or charged/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);});

const dbk198bMat={...dbk198Mat,imageUrl:'https://cdn.sanity.io/images/project/production/mat.jpg',variantOptions:dbk198Mat.variantOptions.map(v=>({...v,imageUrl:`https://cdn.sanity.io/images/project/production/mat-${v.id}.jpg`}))};
test('DBK198B visible shopping list, exact variant photographs, quantity and two-colour purchase',async()=>{
 const h=harness([dbk198bMat],{variantAware:true});
 const first=await h.answer('Mats');assert.ok(first.images.some(x=>x.url===dbk198bMat.imageUrl));
 const details=await h.answer('1');assert.match(details.reply,/Bathroom Dot Mats/);assert.ok(details.images.some(x=>x.url===dbk198bMat.variantOptions[0].imageUrl));assert.ok(details.images.some(x=>x.url===dbk198bMat.variantOptions[1].imageUrl));assert.equal(h.cart().length,0);
 await h.say('Yes');const qty=await h.answer('2 pieces');assert.match(qty.reply,/Pink/);assert.match(qty.reply,/Black/);assert.equal(h.cart().length,0);
 const added=await h.say('Pink and black');assert.match(added,/1,400/);assert.deepEqual(h.cart(),[{product_id:'mat',variant_id:'pink',quantity:1},{product_id:'mat',variant_id:'black',quantity:1}]);assert.equal(h.stats().calls,0);
});
test('DBK198B quoted exact variant photograph preserves identity through quantity',async()=>{
 const h=harness([dbk198bMat],{variantAware:true});const pink=dbk198bMat.variantOptions[0];
 const ref={query:null,imageUrl:pink.imageUrl,productSlug:dbk198bMat.slug};
 const r=await h.say('I want this one',ref);assert.match(r,/Bathroom Dot Mats \(Pink\).*How many/);assert.equal(h.cart().length,0);
 const added=await h.say('2 pieces');assert.match(added,/Pink/);assert.deepEqual(h.cart(),[{product_id:'mat',variant_id:'pink',quantity:2}]);assert.equal(h.stats().calls,0);
});
test('DBK198B quoted variant price does not add or repeat images',async()=>{
 const h=harness([dbk198bMat]);const a=await h.answer('How much?',{query:null,imageUrl:dbk198bMat.variantOptions[1].imageUrl,productSlug:dbk198bMat.slug});assert.match(a.reply,/Black.*KES 700/);assert.equal(a.images,undefined);assert.equal(h.cart().length,0);
});
test('DBK198B inconsistent photo and link do not select either product',async()=>{
 const h=harness([dbk198bMat]);const a=await h.answer('I want this one',{query:null,imageUrl:dbk198bMat.variantOptions[0].imageUrl,productSlug:'donut-vase'});assert.match(a.reply,/can’t identify that exact product/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK198B automatic detail photos suppress already accepted URLs, explicit photo request resends',async()=>{
 const h=harness([dbk198bMat],{sentPhotos:dbk198bMat.variantOptions.map(v=>({image_url:v.imageUrl}))});await h.say('Mats');const r=await h.answer('1');assert.equal((r.images||[]).length,0);const a=await h.answer('Can I see a picture?');assert.ok(a.images.some(x=>x.url===dbk198bMat.variantOptions[0].imageUrl));assert.equal(h.cart().length,0);
});
test('DBK198B photo request while choosing colours keeps the original quantity',async()=>{
 const h=harness([dbk198bMat],{variantAware:true});await h.say('Mats');await h.say('1');await h.say('2 pieces');const a=await h.answer('Can I see a picture?');assert.equal(a.images.length,2);assert.match(a.reply,/2 pieces/);assert.equal(h.cart().length,0);assert.match(await h.say('Pink and black'),/1,400/);assert.equal(h.cart().length,2);assert.equal(h.stats().calls,0);
});
test('DBK198B shared variant picture is not sold as a particular colour',async()=>{
 const p={...dbk198bMat,variantOptions:dbk198bMat.variantOptions.map(v=>({...v,imageUrl:dbk198bMat.imageUrl}))};const h=harness([p]);await h.say('Mats');const a=await h.answer('1');assert.equal(a.images.length,1);assert.doesNotMatch(a.images[0].caption,/Pink|Black/);const ref={query:null,imageUrl:p.imageUrl,productSlug:p.slug};await h.say('I want this one',ref);const r=await h.say('2 pieces');assert.match(r,/Which would you like/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});

// DBK198C: reproduce the actual post-deployment transcript, including an older cart item.
test('DBK198C referenced price and colour correction preserve other basket items',async()=>{
 const h=harness([dbk198bMat],{variantAware:true});h.setCart();
 await h.say('mko na mats');await h.say('nataka Bathroom dot mats');const options=await h.answer('Nionyeshe colours ziko');assert.equal(options.images.length,2);
 await h.say('Nipee mbili');assert.match(await h.say('Pink and black'),/added 2 × Bathroom Dot Mats/);
 const price=await h.say('Hizo mbili ni how much?');assert.match(price,/Item total: KES 1,400/);assert.match(price,/cart including other items: KES 1,420/);assert.doesNotMatch(price,/Which product/);
 const correction=await h.say('Actually nataka zote black');assert.match(correction,/Updated your Bathroom Dot Mats to 2 × Black — KES 1,400/);assert.deepEqual(h.cart().filter(r=>r.product_id==='mat'),[{product_id:'mat',variant_id:'black',quantity:2}]);assert.ok(h.cart().some(r=>r.product_id==='glue'));assert.equal(h.stats().calls,0);
});
test('DBK198C correction cannot touch active payments or unrelated products',async()=>{
 const h=harness([dbk198bMat],{variantAware:true});await h.say('mko na mats');await h.say('nataka Bathroom dot mats');await h.say('Nionyeshe colours ziko');await h.say('Nipee mbili');await h.say('Pink and black');const before=JSON.stringify(h.cart());h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:1400});assert.match(await h.say('Actually nataka zote black'),/awaiting confirmation|being checked/);assert.equal(JSON.stringify(h.cart()),before);assert.equal(h.stats().calls,0);
 const other=harness([dbk198bMat],{variantAware:true});other.setCart([{product_id:'mat',variant_id:'black',quantity:1}]);assert.match(await other.say('Actually nataka zote black'),/Which product/);assert.equal(other.cart()[0].quantity,1);
});
test('DBK198C lighting discovery excludes bulb humidifiers even with lighting tags',async()=>{
 const h=harness([{id:'humid',name:'Bulb Humidifier',slug:'bulb-humidifier',price:800,stockQuantity:4,category:'Lighting',variants:false},{id:'light',name:'Curtain Light',slug:'curtain-light',price:1000,stockQuantity:5,variants:false}]);const r=await h.say('Mko na mataa ya keja?');assert.match(r,/Curtain Light/);assert.doesNotMatch(r,/Humidifier/);assert.equal(h.stats().calls,0);
});
test('DBK198C pending natural purchase cannot check out an unrelated basket',async()=>{
 const h=harness(dbk196Cherry);h.setCart();await h.say('Mko na flowers?');await h.say('Nataka pink cherry blossom, nipee tano');const r=await h.say('Nataka kuorder, mnafanya delivery?');assert.match(r,/Which design did you mean/);assert.match(r,/5 pink pieces/);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,0);assert.match(await h.say('Flower Bunches'),/added 5 × Cherry Blossom Flowers Bunches/);
});

test('DBK199 grounded model details execute verified read-only product response before generic browsing; cart and payment unchanged',async()=>withContextPilot(async()=>{
 const flags=['DBK199_DYNAMIC_LEARNING_ENABLED','DBK199_LEARNING_POLICY_APPROVED','DBK192A_HUMAN_INBOX_ENABLED'],before=flags.map(k=>process.env[k]);flags.forEach(k=>process.env[k]='YES');try{
  const h=harness([dbk198bMat],{modelPlan:()=>({intent:'details',query:'Bathroom Dot Mats',option:0,message:'Unverified model claim KES 1'})});h.setCart([{product_id:'glue',variant_id:'',quantity:1}]);
  const r=await h.answer('zile za bathroom zenye dots');assert.match(r.reply,/Bathroom Dot Mats/);assert.match(r.reply,/KES 700/);assert.doesNotMatch(r.reply,/Unverified model claim/);assert.equal(h.stats().modelCalls,1);assert.deepEqual(h.cart(),[{product_id:'glue',variant_id:'',quantity:1}]);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,0);
 }finally{flags.forEach((k,i)=>before[i]===undefined?delete process.env[k]:process.env[k]=before[i]);}
}));

// DBK200: actual production chat, synthetic catalogue and mocked persistence.
const dbk200Vines=[
 {id:'vine-a',name:'Coloured Vines',slug:'vine-a',price:150,stockQuantity:12,variants:false},
 {id:'vine-b',name:'Sunflower Vine',slug:'vine-b',price:200,stockQuantity:12,variants:false},
 {id:'vine-c',name:'Whisteria Vines',slug:'vine-c',price:250,stockQuantity:12,variants:false},
 {id:'vine-d',name:'Artificial Green Vines',slug:'vine-d',price:100,stockQuantity:12,variants:false},
 {id:'vine-e',name:'Sunflower String Vine',slug:'vine-e',price:200,stockQuantity:12,variants:false},
 {id:'a3',name:'A3 printed and laminated',slug:'a3',price:70,stockQuantity:12,variants:false}];
async function dbk200List(h){const r=await h.say('SEARCH vines');assert.match(r,/choose by name or number/);const lines=[...r.matchAll(/(?:^|\n)(\d+)\. ([^\n]+?) — KES/g)];assert.ok(lines.length>=3,r);return lines.map(x=>({number:Number(x[1]),name:x[2]}));}
test('DBK200 numeric multi-product selection retains actual list and quantities, then adds atomically after consent',async()=>{const h=harness(dbk200Vines);h.setCart([{product_id:'glue',quantity:1,variant_id:''}]);const list=await dbk200List(h);const first=list[2],last=list[4];const select=await h.say(`3 and 5`);assert.ok(select.includes(first.name)&&select.includes(last.name),select);assert.doesNotMatch(select,/A3 printed/);assert.equal(h.cart().length,1);assert.equal(h.stats().modelCalls,0);const draft=await h.say('Nipee mbili za kila moja');assert.match(draft,/Would you like me to add these items/);assert.equal(h.cart().length,1);assert.match(await h.say('Place order'),/Would you like me to add these items/);assert.equal(h.stats().quotes,0);assert.match(await h.say('Yes'),/I've added your selected products/);assert.equal(h.cart().length,3);assert.ok(h.cart().filter(x=>x.product_id!=='glue').every(x=>x.quantity===2));assert.equal(h.stats().calls,0);});
test('DBK200 invalid numeric choice does not fall into unrelated search; valid relative selection remains read-only',async()=>{const h=harness(dbk200Vines);const list=await dbk200List(h);assert.match(await h.say('2 and 99'),/valid numbers/);assert.equal(h.cart().length,0);const r=await h.say('The first and last one');assert.ok(r.includes(list[0].name)&&r.includes(list.at(-1).name),r);assert.equal(h.stats().calls,0);});
test('DBK200 quantities remain distinct and cancel selection leaves pre-existing cart untouched',async()=>{const h=harness(dbk200Vines);h.setCart([{product_id:'glue',quantity:1,variant_id:''}]);const list=await dbk200List(h);await h.say('1 and 2');assert.match(await h.say('2 pcs'),/How many/);assert.match(await h.say('3 pcs'),/Selected items total/);assert.match(await h.say('Never mind'),/discarded that selection/);assert.deepEqual(h.cart(),[{product_id:'glue',quantity:1,variant_id:''}]);assert.equal(h.stats().calls,0);});
test('DBK200 code-switched clear uses existing payment safeguards, not physical basket search',async()=>{const h=harness(dbk200Vines);h.setCart();h.setOrder({reference:'DBKWA1234567',status:'review_required',amount_kes:50});const r=await h.say('Futa basket yangu');assert.match(r,/cleared your cart/);assert.match(r,/still being checked/);assert.equal(h.cart().length,0);assert.equal(h.order().status,'review_required');assert.equal(h.stats().calls,0);});
test('DBK200 mixed products retain variant-specific quantities and existing cart',async()=>{const lamp={id:'lamp-variant',name:'Desk Lamp',slug:'desk-lamp',price:500,stockQuantity:12,variants:true,variantOptions:[{id:'pink',label:'Pink',price:500,stockQuantity:6},{id:'purple',label:'Purple',price:500,stockQuantity:6}]};const other={id:'lamp-other',name:'Floor Lamp',slug:'floor-lamp',price:700,stockQuantity:12,variants:false};const h=harness([lamp,other],{variantAware:true});await h.say('SEARCH lamp');assert.match(await h.say('Desk Lamp and Floor Lamp'),/Desk Lamp and Floor Lamp/);const variants=await h.say('2 each');assert.match(variants,/Pink/);assert.match(variants,/Purple/);assert.match(await h.say('Waridi na zambarau'),/Selected items total/);assert.equal(h.cart().length,0);assert.match(await h.say('Yes'),/I've added your selected products/);assert.equal(h.cart().length,3);assert.deepEqual(h.cart().filter(x=>x.product_id==='lamp-variant').map(x=>x.variant_id),['pink','purple']);assert.equal(h.stats().calls,0);});
test('DBK200 existing single-product colour flow recognises translated offered variants',async()=>{const lamp={id:'lamp',name:'Desk Lamp',slug:'desk-lamp',price:500,stockQuantity:12,variants:true,variantOptions:[{id:'pink',label:'Pink',price:500,stockQuantity:6},{id:'purple',label:'Purple',price:500,stockQuantity:6}]};const h=harness([lamp],{variantAware:true});h.setPendingVariant('lamp',3,['pink','purple']);assert.match(await h.say('Waridi na zambarau'),/How many of each|how many of each/);assert.equal(h.cart().length,0);assert.match(await h.say('2 waridi na 1 zambarau'),/added 3 × Desk Lamp/);assert.equal(h.cart().length,2);assert.equal(h.stats().calls,0);});
test('DBK200 payment typo re-shows verified quote but does not authorize payment',async()=>{const h=harness();h.setCart();await h.say('Place order');await h.say('I will collect');const before=h.stats().quotes;assert.match(await h.say('Send Mpesa propt'),/Collection confirmed/);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,before);assert.match(await h.say('Send mpesa prompt'),/requested an M-PESA prompt/);assert.equal(h.stats().calls,1);});
test('DBK200 stale numeric list never searches unrelated catalogue',async()=>{const h=harness(dbk200Vines);const r=await h.say('3 and 5');assert.match(r,/Which products did you mean/);assert.equal(h.stats().modelCalls,0);assert.equal(h.cart().length,0);});
test('DBK200 ambiguous removal while selecting does not delete unrelated cart lines',async()=>{const h=harness(dbk200Vines);h.setCart([{product_id:'glue',quantity:1,variant_id:''}]);await dbk200List(h);await h.say('3 and 5');assert.match(await h.say('Remove item 1'),/currently selecting|already in your cart/);assert.equal(h.cart().length,1);assert.equal(h.cart()[0].product_id,'glue');assert.equal(h.stats().calls,0);});
test('DBK200 draft claim conflict preserves all existing lines and no payment is initiated',async()=>{const config={};const h=harness(dbk200Vines,config);h.setCart([{product_id:'glue',quantity:1,variant_id:''}]);await dbk200List(h);await h.say('3 and 5');await h.say('1 each');config.multiConflict=true;assert.match(await h.say('Yes'),/couldn’t confirm the cart update/);assert.deepEqual(h.cart(),[{product_id:'glue',quantity:1,variant_id:''}]);assert.equal(h.stats().calls,0);});
test('DBK200 submitted payment blocks multi-item purchase without modifying cart or payment',async()=>{const h=harness(dbk200Vines);h.setCart();await dbk200List(h);h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:20});assert.match(await h.say('3 and 5'),/awaiting confirmation/);assert.equal(h.cart().length,1);assert.equal(h.order().status,'prompt_sent');assert.equal(h.stats().calls,0);});

// DBK201: time-aware outbound reads, real production handler and mocked payments.
const dbk201Flags={DBK183K_STANDARD_DELIVERY_PAYMENTS:'YES',DBK_INVENTORY_BACKEND:'neon',DBK62_POS_BACKEND:'neon',DBK103_WA_NEON_STOCK_ENABLED:'YES',DBK36_WA_AUTO_STOCK_ENABLED:'YES',DBK136_WA_UNIFIED_WORKFLOW:'YES'};
async function dbk201Delivery(fn){const old=Object.fromEntries(Object.keys(dbk201Flags).map(k=>[k,process.env[k]]));Object.assign(process.env,dbk201Flags);try{await fn();}finally{for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}}
test('DBK201 delayed checkout (16 minutes) retains mixed cart, confirms county and re-quotes without STK',async()=>dbk201Delivery(async()=>{
 const h=harness([{id:'curtain',name:'Curtain Light',slug:'curtain',price:1000,stockQuantity:15,variants:false},{id:'butterfly',name:'Butterfly Neon Lights',slug:'butterfly',price:850,stockQuantity:30,variants:true,variantOptions:['yellow','blue','multicolour'].map(id=>({id,label:id,price:850,stockQuantity:10}))}],{suggestedCounty:'Kiambu',variantAware:true});
 const items=[{product_id:'curtain',quantity:2,variant_id:''},...['yellow','blue','multicolour'].map(variant_id=>({product_id:'butterfly',quantity:1,variant_id}))];h.setCart(items);
 assert.match(await h.say('Place order'),/KES 4,550/);h.ageLast(16*60000);h.expireOrder(6*60000);
 assert.match(await h.say('Ruaka'),/Ruaka is in Kiambu County/);assert.equal(h.context().county,'');assert.equal(h.context().countyConfirmation.county,'Kiambu');
 assert.match(await h.say('Yes'),/Delivery confirmed.*Ruaka, Kiambu County.*Products: KES 4,550. Delivery: KES 150. Total: KES 4,700/);assert.equal(h.stats().calls,0);assert.deepEqual(h.cart(),items);assert.equal(h.order().amount_kes,4700);
 assert.match(await h.say('Send M-PESA prompt'),/requested.*KES 4,700/);assert.equal(h.stats().calls,1);
}));
test('DBK201 23-hour location response and natural confirmation after alternate question wording',async()=>dbk201Delivery(async()=>{
 const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Place order');h.ageLast(23*3600000);h.expireOrder(23*3600000-600000);await h.say('Ruaka');h.setLast('Ruaka is in Kiambu County. Is that the correct delivery location?');
 assert.match(await h.say("That's right"),/Delivery confirmed.*KES 170/);assert.equal(h.stats().calls,0);
}));
test('DBK201 legacy natural delivery question recovers existing conversation without stored suggestion',async()=>dbk201Delivery(async()=>{
 const h=harness();h.setCart();await h.say('Place order');h.expireOrder(6*60000);h.setContext({location:'Ruaka',county:''});h.setLast('Ruaka is in Kiambu County. Is this the delivery area for your order?');assert.match(await h.say('Yes'),/Delivery confirmed.*Ruaka, Kiambu County.*KES 170/);assert.equal(h.stats().calls,0);
}));
test('DBK201 unrelated or expired confirmation cannot advance checkout or payment',async()=>dbk201Delivery(async()=>{
 const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Place order');await h.say('Ruaka');h.setLast('Would you like to see more lamps?');assert.match(await h.say('Yes'),/Ruaka is in Kiambu County/);assert.equal(h.context().county,'');assert.equal(h.stats().calls,0);
 const ctx=h.context();ctx.countyConfirmation.expiresAt=Date.now()-1;h.setContext(ctx);h.ageLast(49*3600000);assert.match(await h.say('Yes'),/Which county is Ruaka in/);assert.equal(h.context().county,'');assert.equal(h.stats().calls,0);
}));
test('DBK201 reject inferred county and supply correct county; never charge on assent',async()=>dbk201Delivery(async()=>{
 const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Place order');await h.say('Exampletown');assert.match(await h.say('Hapana'),/Which county is Exampletown/);assert.equal(h.context().countyConfirmation,undefined);assert.match(await h.say('Machakos'),/Delivery confirmed.*Machakos County.*KES 220/);assert.equal(h.stats().calls,0);
}));
test('DBK201 expired payment consent is not reused; current basket and destination retained',async()=>dbk201Delivery(async()=>{
 const h=harness();h.setCart();await h.say('Place order');await h.say('Kikuyu, Kiambu');h.ageLast(16*60000);h.expireOrder(6*60000);assert.match(await h.say('Yes'),/Delivery confirmed.*KES 170/);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,3);assert.match(await h.say('Yes'),/requested.*KES 170/);assert.equal(h.stats().calls,1);
}));
test('DBK201 ambiguous acceptance with a retained cart uses actual cart context and does not restart shopping',async()=>{const h=harness();h.setCart();h.setLast('Can I help you with anything else?');assert.match(await h.say('Yes'),/Current cart:.*Big Hot Melt Glue Sticks[\s\S]*Would you like to continue shopping|Current cart:[\s\S]*Big Hot Melt Glue Sticks[\s\S]*confirm your order/);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,1);});
test('DBK201 active payment is protected during location confirmation',async()=>dbk201Delivery(async()=>{const h=harness([],{suggestedCounty:'Kiambu'});h.setCart();await h.say('Place order');await h.say('Ruaka');h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:20});assert.match(await h.say('Yes'),/payment is still being checked/i);assert.equal(h.stats().calls,0);assert.equal(h.context().county,'');}));

test('DBK202 budget failure flags unresolved enquiry and preserves existing cart without payment',async()=>{const h=harness([],{aiBlocked:true,modelPlan:()=>null});h.setCart();const before=JSON.stringify(h.cart());const r=await h.say('zqxv unfamiliar mystery');assert.match(r,/flagged your enquiry for our team/);assert.equal(h.review(),'Customer needs assistance');assert.equal(JSON.stringify(h.cart()),before);assert.equal(h.stats().calls,0);});

// DBK203: reproduce the incident without spending credits or making real payments.
const dbk203Humidifiers=[{id:'bulb-hum',name:'Bulb Humidifier',slug:'bulb-humidifier',price:800,stockQuantity:10,variants:false},{id:'h2o-hum',name:'H2o Humidifier',slug:'h2o-humidifier',price:350,stockQuantity:10,variants:false},{id:'curtain-lights',name:'Curtain Light',slug:'curtain-light',price:1000,stockQuantity:10,variants:false}];
test('DBK203 pre-checkout delivery enquiry saves stage, resolves both town orders, retains selection after 23 hours',async()=>{
 for(const town of ['Machakos Tala','Tala Machakos','Tala, Machakos']){const h=harness(dbk203Humidifiers);await h.say('SEARCH humidifiers');assert.match(await h.say('Mnafanya delivery?'),/delivery.*town/i);assert.ok(h.context().awaitingLocationUntil>Date.now()+23*3600000);h.ageLast(23*3600000);const r=await h.say(town);assert.match(r,/KES 200/);assert.match(r,/Bulb Humidifier/);assert.match(r,/H2o Humidifier/);assert.equal(h.context().county,'Machakos');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}
});
test('DBK203 named quantity outranks bulb lighting, retains delivery and quotes verified total',async()=>dbk201Delivery(async()=>{
 const h=harness(dbk203Humidifiers);await h.say('SEARCH humidifiers');await h.say('Mnafanya delivery?');await h.say('Machakos tala');h.ageLast(23*3600000);const r=await h.say('I want 4 bulb humidifiers');assert.match(r,/Bulb Humidifier/);assert.doesNotMatch(r,/Curtain Light/);assert.deepEqual(h.cart(),[{product_id:'bulb-hum',quantity:4,variant_id:''}]);assert.match(await h.say('Place my order'),/KES 3,400/);assert.equal(h.stats().calls,0);
}));
test('DBK203 reference to actual customer text remains read-only and never opens a random photo',async()=>{
 const h=harness(dbk203Humidifiers);await h.say('SEARCH humidifiers');assert.match(await h.say('This',undefined,{role:'customer',text:'Machakos Tala'}),/KES 200/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
});
test('DBK203 quoted old acknowledgement cannot approve current payment',async()=>{
 const h=harness();h.setCart();await h.say('Place order');await h.say('I will collect');const r=await h.say('Yes',undefined,{role:'customer',text:'Do you have glue sticks?'});assert.match(r,/Shall I send an M-PESA/);assert.equal(h.stats().calls,0);
});
test('DBK203 user asking which payment phone gets verified destination rather than product options',async()=>{
 const h=harness();h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:550,payer_phone:'254711000009'});assert.match(await h.say('Phone gani umetuma kwa number gani?'),/0711000009/);assert.equal(h.stats().calls,0);
});
test('DBK203 pending multi-selection lives 48 hours and still expires safely',()=>{const m=require('typescript').transpileModule(fs.readFileSync(path.join(root,'lib/whatsapp/dbk200-multi-selection.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});const mod={exports:{}};new Function('require','module','exports',m.outputText)(()=>({}),mod,mod.exports);const {ttl,makeMultiDraft,readMultiDraft}=mod.exports;assert.equal(ttl,172800000);const d=makeMultiDraft(['one','two']);assert.ok(readMultiDraft({multiSelection:d},Date.now()+47*3600000));assert.equal(readMultiDraft({multiSelection:d},Date.now()+49*3600000),null);});
test('DBK203 confirmed human request sets takeover and enables one acknowledgement',async()=>{const h=harness();const a=await h.answer('Human being?');assert.equal(a.handover,true);assert.equal(h.stats().mode,'human');assert.equal(h.stats().calls,0);});

test('DBK203A contextual quantity references preserve selected product and never search or charge',async()=>{
 for(const phrase of ['I want 6 of them','I need six of these','Give me 6 of those','I want 6 pieces','I want 6 units please']){
  const h=harness();await h.say('SEARCH glue sticks');assert.match(await h.say('Yes'),/How many/i);
  const result=await h.say(phrase);assert.match(result,/added 6 × Big Hot Melt Glue Sticks/i,phrase);
  assert.deepEqual(h.cart(),[{product_id:'glue',quantity:6,variant_id:''}],phrase);assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);
 }
});

// DBK204 pilot mode: real handler and helpers; model proposals and external systems mocked.
async function withAgent(fn){const old=process.env.DBK204_AGENT_ENABLED;try{process.env.DBK204_AGENT_ENABLED='YES';await withContextPilot(fn);}finally{old===undefined?delete process.env.DBK204_AGENT_ENABLED:process.env.DBK204_AGENT_ENABLED=old;}}
const sky204={id:'sky204',name:'Sky Lamp Humidifier',slug:'sky-lamp-humidifier',price:1200,stockQuantity:12,wholesalePrice:900,wholesaleMinQuantity:5,variants:true,variantOptions:[{id:'black',label:'Black',price:1200,stockQuantity:6},{id:'white',label:'White',price:1200,stockQuantity:6}]};
const action204=(action,query='',productId='',location='')=>({action,query,productId,location});
test('DBK204 stale wholesale flag does not reset selection; quoted product and colour before quantity',async()=>withAgent(async()=>{const h=harness([sky204]);h.setReview('Wholesale enquiry');await h.say('SEARCH Sky Lamp Humidifier');assert.doesNotMatch(await h.say('Yes please'),/team needs to confirm/);assert.match(await h.say('Retail please'),/Sky Lamp Humidifier.*[\s\S]*How many/);const quote={role:'assistant',text:'Sky Lamp Humidifier — KES 1,200. Available options: Black, White. Would you like to order it?'};assert.match(await h.say('This',undefined,quote),/Sky Lamp Humidifier/);assert.match(await h.say('White'),/White.*How many/);assert.match(await h.say('One'),/added 1 × Sky Lamp Humidifier \(White\)/);assert.equal(h.cart()[0].variant_id,'white');assert.equal(h.stats().calls,0);}));
test('DBK204 wholesale lookup uses catalogue and does not set blanket review',async()=>withAgent(async()=>{const h=harness([sky204],{agentPlan:()=>action204('wholesale','Sky Lamp Humidifier')});assert.match(await h.say('Wholesale ni ngapi'),/KES 900.*5 or more/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);}));
test('DBK204 natural short payment confirmation is bound to the current accepted quote, no duplicate',async()=>withAgent(async()=>{const h=harness();h.setCart();await h.say('Place order');await h.say('Collect from store');const q=h.order();assert.equal(q.status,'quoted');await h.say('Send?');assert.equal(h.stats().calls,0);h.setLast('irrelevant older message');assert.match(await h.say('send'),/M-Pesa payment prompt/i);assert.equal(h.stats().calls,0);assert.match(await h.say('send'),/requested/);assert.equal(h.stats().calls,1);assert.match(await h.say('nimepata prompt finally'),/payment.*phone|payment.*verified/i);await h.say('send');assert.equal(h.stats().calls,1);}));
test('DBK204 older quoted assent cannot send money and planner cannot create consent',async()=>withAgent(async()=>{const h=harness([],{agentPlan:()=>action204('checkout')});h.setCart();await h.say('Place order');await h.say('Collect from store');await h.say('send',undefined,{role:'assistant',text:'Different old payment prompt'});assert.equal(h.stats().calls,0);await h.say('I am ready for the next step');assert.equal(h.stats().calls,0);}));
test('DBK204 delivery change suspends old quote and retains pending new location',async()=>withAgent(async()=>dbk201Delivery(async()=>{const h=harness([],{agentPlan:(t)=>t.includes('Kangundo')?action204('delivery','','','Kangundo Road'):null,suggestedCounty:'UNKNOWN'});h.setCart();await h.say('Deliver to Tala Machakos');await h.say('Checkout');assert.equal(h.order().delivery_county,'Machakos');await h.say('Nko hapa Kangundo Road');assert.equal(h.context().location,'Kangundo Road');assert.equal(h.context().county,'');assert.notEqual(h.order().status,'quoted');await h.say('Nataka kulipa mfanye delivery');assert.equal(h.stats().calls,0);assert.equal(h.context().location,'Kangundo Road');})));
test('DBK204 planner location must be observed in current customer message',async()=>withAgent(async()=>{const h=harness([],{agentPlan:()=>action204('delivery','','','Tala')});h.setContext({location:'Kikuyu',county:'Kiambu'});await h.say('I have another question');assert.deepEqual(h.context(),{location:'Kikuyu',county:'Kiambu'});assert.equal(h.stats().calls,0);}));
test('DBK204 active payment remains locked if customer changes address',async()=>withAgent(async()=>{const h=harness();h.setCart();h.setOrder({status:'prompt_sent',reference:'DBKWA1234567',amount_kes:220,delivery_location:'Tala',delivery_county:'Machakos'});await h.say('Nko hapa Kangundo Road');assert.equal(h.order().status,'prompt_sent');assert.equal(h.order().delivery_location,'Tala');assert.equal(h.stats().calls,0);assert.equal(h.context().location,'Kangundo Road');}));

test('DBK204 trusted storefront link resolves a verified product, no cart or payment mutation',async()=>withAgent(async()=>{const h=harness([sky204]);assert.match(await h.say('https://decorbykasiwa.co.ke/shop/sky-lamp-humidifier'),/Sky Lamp Humidifier.*KES 1,200/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);assert.match(await h.say('https://decorbykasiwa.co.ke.evil.example/shop/sky-lamp-humidifier'),/screenshot|describe/);}));
test('DBK204 alternate payer request reconciles only an explicit attempt, preserves cart and never charges',async()=>withAgent(async()=>{const h=harness([],{declined:true});h.setCart();h.setOrder({status:'prompt_sent',reference:'DBKWA1234567',amount_kes:20});assert.match(await h.say('use another number'),/earlier payment did not complete/);assert.equal(h.order().status,'failed');assert.equal(h.reviewCalls(),1);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);assert.match(await h.say('Yes'),/Your order total/);assert.equal(h.stats().calls,0);}));

// DBK204A: live acceptance incidents, with real routing and mocked external services.
const lamps204A={id:'table-lamp-204a',name:'Touch Bedside Decorative LED Table Lamp',slug:'table-lamp-204a',price:2500,stockQuantity:40,variants:true,variantOptions:['Red Wine','Yellow','Grey','Pink'].map((label,i)=>({id:`lamp-${i+1}`,label,price:2500+(i===2?1:0),stockQuantity:10}))};
for(const [label,selection] of [['multiline colour quantities','2 red wine\n2 yellow\n2 pink\n1 grey'],['multiline numbered quantities','2 of 1\n2 of 2\n1 of 3\n2 of 4'],['mixed punctuation','2 red wine, 2 yellow; 1 grey and 2 pink']])test('DBK204A '+label+' commits all seven variants atomically',async()=>withAgent(async()=>{const h=harness([lamps204A],{variantAware:true});h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));h.setLast('Which would you like?');assert.match(await h.say(selection),/added 7 × Touch Bedside/);assert.deepEqual(h.cart().map(r=>[r.variant_id,r.quantity]).sort(),[['lamp-1',2],['lamp-2',2],['lamp-3',1],['lamp-4',2]]);assert.equal(h.stats().calls,0);}));
test('DBK204A mismatched total and unavailable variant never mutate cart',async()=>withAgent(async()=>{const h=harness([lamps204A],{variantAware:true});h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));await h.say('2 red wine\n2 yellow');assert.equal(h.cart().length,0);await h.say('2 of 1\n5 of 9');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));
test('DBK204A portrait sizes survive quoted questions and resolve plain catalogue identity without AI',async()=>withAgent(async()=>{const h=harness([{id:'a1',name:'A1 Portrait',slug:'a1-portrait',price:2500,stockQuantity:10,variants:false},{id:'a3',name:'A3 Board Portrait',slug:'a3-board-portrait',price:400,stockQuantity:10,variants:false},{id:'art',name:'A2 Art Portraits',slug:'a2-art',price:100,stockQuantity:10,variants:false},{id:'frame',name:'A4 Picture Frame',slug:'a4-frame',price:100,stockQuantity:10,variants:false}],{aiBlocked:true});const first=await h.say('',{query:null,documentType:'personal_photo'});const quoted={role:'assistant',text:first};const sizes=await h.say('Which sizes do you have',undefined,quoted);assert.match(sizes,/A1 Portrait.*KES 2,500/);assert.match(sizes,/A3 Board Portrait/);assert.doesNotMatch(sizes,/A2 Art|A4 Picture Frame|team/);assert.match(await h.say('A1',undefined,quoted),/A1 Portrait.*KES 2,500/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);}));
test('DBK204A same WhatsApp payer in local format acknowledges identity then charges exactly once on fresh consent',async()=>withAgent(async()=>dbk201Delivery(async()=>{const h=harness();const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';try{h.setCart();await h.say('Deliver to Tala Machakos');await h.say('Checkout');assert.match(await h.say('I am using a different number'),/Enter the M-PESA number/);assert.match(await h.say('0716000000'),/That is your WhatsApp number/);assert.equal(h.order().payer_phone,wa);assert.equal(h.stats().calls,0);assert.match(await h.say('Yes please'),/requested/);assert.equal(h.stats().calls,1);await h.say('send');assert.equal(h.stats().calls,1);}finally{old===undefined?delete process.env.DBK178_ALTERNATE_PAYER_ENABLED:process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}})));
test('DBK204A different payer remains bound to quote; quoted older consent and raw number cannot charge',async()=>withAgent(async()=>dbk201Delivery(async()=>{const h=harness();const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';try{h.setCart();await h.say('Deliver to Tala Machakos');const previous=await h.say('Checkout');await h.say('I am using a different number');const q=await h.say('+254711000009');assert.match(q,/0711000009/);assert.equal(h.order().payer_phone,'254711000009');assert.equal(h.stats().calls,0);await h.say('Yes',undefined,{role:'assistant',text:previous});assert.equal(h.stats().calls,0);await h.say('Yes');assert.equal(h.stats().calls,1);}finally{old===undefined?delete process.env.DBK178_ALTERNATE_PAYER_ENABLED:process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}})));

// DBK204B: prove semantic planner execution against unseen expressions, not
// merely the old literal parser. The external model and provider remain mocked.
const action204B=(action,productId='',query='',quantity=0,selections=[])=>({action,productId,query,location:'',quantity,selections});
const lampAllocation204B=[{variantId:'lamp-1',quantity:2},{variantId:'lamp-2',quantity:2},{variantId:'lamp-3',quantity:1},{variantId:'lamp-4',quantity:2}];
test('DBK204B model interprets an unseen multi-variant allocation and the verified atomic handler executes it',async()=>withAgent(async()=>{
 let calls=0;const h=harness([lamps204A],{variantAware:true,agentPlan:(text,state)=>{calls++;assert.equal(state.pendingVariant.quantity,7);assert.deepEqual(state.pendingVariant.options.map(v=>v.id),lamps204A.variantOptions.map(v=>v.id));assert.equal(state.options[0].id,lamps204A.id);return action204B('variant_selection',lamps204A.id,'',0,lampAllocation204B);}});
 h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));h.setLast('Which would you like?');
 assert.match(await h.say('A pair each in wine, sunshine and rose, plus a single ash one'),/added 7 × Touch Bedside/);assert.equal(calls,1);assert.deepEqual(h.cart().map(r=>[r.variant_id,r.quantity]).sort(),[['lamp-1',2],['lamp-2',2],['lamp-3',1],['lamp-4',2]]);assert.equal(h.stats().calls,0);
}));
test('DBK204B invalid or contradictory model allocation cannot override the pending quantity or offered IDs',async()=>withAgent(async()=>{
 for(const selection of [[{variantId:'unknown',quantity:7}],[{variantId:'lamp-1',quantity:8}],[{variantId:'lamp-1',quantity:3},{variantId:'lamp-1',quantity:4}],[{variantId:'lamp-1',quantity:7}]]){
  const h=harness([lamps204A],{variantAware:true,agentPlan:()=>action204B('variant_selection',lamps204A.id,'',0,selection)});h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));await h.say('Could you tell me the price of wine?');assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
 }
 const h=harness([lamps204A],{variantAware:true,agentPlan:()=>action204B('variant_selection',lamps204A.id,'',0,[{variantId:'unknown',quantity:7}])});h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));assert.match(await h.say('A full set in those shades please'),/Nothing has changed/);assert.equal(h.cart().length,0);
}));
test('DBK204B exact allocation wins against contradictory model output',async()=>withAgent(async()=>{
 const h=harness([lamps204A],{variantAware:true,agentPlan:()=>action204B('variant_selection',lamps204A.id,'',0,[{variantId:'lamp-1',quantity:7}])});h.setPendingVariant(lamps204A.id,7,lamps204A.variantOptions.map(v=>v.id));await h.say('2 red wine\n2 yellow\n1 grey\n2 pink');assert.deepEqual(h.cart().map(r=>[r.variant_id,r.quantity]).sort(),[['lamp-1',2],['lamp-2',2],['lamp-3',1],['lamp-4',2]]);
}));
test('DBK204B AI interprets a natural quantity that the old parser does not recognise',async()=>withAgent(async()=>{
 let seen=false;const h=harness([],{agentPlan:(text,state)=>{if(text==='A half dozen of those will do'){seen=true;assert.equal(state.pendingPurchase.productId,'glue');return action204B('purchase_quantity','glue','',6);}return null;}});
 await h.say('SEARCH glue sticks');await h.say('Yes');assert.match(await h.say('A half dozen of those will do'),/added 6 × Big Hot Melt Glue Sticks/i);assert.ok(seen);assert.equal(h.cart()[0].quantity,6);assert.equal(h.stats().calls,0);
}));
test('DBK204B model supplies semantic portrait size intent before restricted text routing',async()=>withAgent(async()=>{
 const h=harness([{id:'a1',name:'A1 Portrait',slug:'a1-portrait',price:2500,stockQuantity:10,variants:false},{id:'a3',name:'A3 Board Portrait',slug:'a3-board-portrait',price:400,stockQuantity:10,variants:false},{id:'frame',name:'A4 Picture Frame',slug:'a4-frame',price:100,stockQuantity:10,variants:false}],{agentPlan:(text,state)=>{assert.equal(state.shoppingContext.category,'personal portraits');return action204B('portrait_sizes');}});
 const first=await h.say('',{query:null,documentType:'personal_photo'});const response=await h.say('What formats can you print my picture in',undefined,{role:'assistant',text:first});assert.match(response,/A1 Portrait.*KES 2,500/);assert.match(response,/A3 Board Portrait/);assert.doesNotMatch(response,/A4 Picture Frame|team/);assert.equal(h.stats().calls,0);
}));
test('DBK204B contextual recovery uses pending product and does not restart shopping',async()=>withAgent(async()=>{
 const h=harness([sky204],{agentPlan:(text)=>text.includes('forgot')?action204B('resume'):null});await h.say('SEARCH Sky Lamp Humidifier');await h.say('Yes');const response=await h.say('You forgot what we were discussing');assert.match(response,/Sky Lamp Humidifier[\s\S]*How many/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204B model payment consent never authorizes STK, even with a confirmed current quote',async()=>withAgent(async()=>{
 const h=harness([],{agentPlan:(text)=>text==='Everything is looking good to me'?action204B('payment_consent'):null});h.setCart();await h.say('Place order');await h.say('Collect from store');await h.say('Everything is looking good to me');assert.equal(h.stats().calls,0);assert.equal(h.order().status,'quoted');
}));

// DBK204C: reproduce the production alternative-payer confirmation loop.
test('DBK204C explicit natural send instructions complete the current alternative-payer quote exactly once',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';try{
 for(const phrase of ['Yes send.','Send kindly','Okay, please send it','Kindly send','Sawa tuma']){
  const h=harness([{id:'incident',name:'Incident item',slug:'incident-item',price:2150,stockQuantity:10,variants:false}],{agentPlan:()=>action204B('payment_consent')});h.setCart([{product_id:'incident',quantity:1,variant_id:''}]);await h.say('Deliver to Tala Machakos');await h.say('Checkout');await h.say('I am using a different number');const q=await h.say('0711000009');assert.match(q,/KES 2,350.*0711000009/);const reference=h.order().reference;
  assert.match(await h.say(phrase),/requested.*KES 2,350/i,phrase);assert.equal(h.stats().calls,1,phrase);assert.equal(h.order().reference,reference);assert.equal(h.order().payer_phone,'254711000009');await h.say(phrase);assert.equal(h.stats().calls,1);
 }
 }finally{old===undefined?delete process.env.DBK178_ALTERNATE_PAYER_ENABLED:process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}
})));
test('DBK204C phone possession and ambiguous model assent request a concise bound confirmation, not a new checkout',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';try{
 const h=harness([],{agentPlan:text=>text.includes('looking good')?action204B('payment_consent'):null});h.setCart();await h.say('Deliver to Tala Machakos');await h.say('Checkout');await h.say('I am using a different number');await h.say('0711000009');const ref=h.order().reference,quotes=h.stats().quotes;
 for(const phrase of ['Okay','Okay I’m with the phone','Everything is looking good to me']){const r=await h.say(phrase);assert.match(r,/shall I send the M-Pesa prompt.*0711000009/i);assert.doesNotMatch(r,/Delivery confirmed/);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,quotes);assert.equal(h.order().reference,ref);}
 assert.match(await h.say('Send kindly'),/requested/);assert.equal(h.stats().calls,1);
 }finally{old===undefined?delete process.env.DBK178_ALTERNATE_PAYER_ENABLED:process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}
})));
test('DBK204C natural consent cannot charge an older, unrelated, expired, changed-payer or ambiguous quote',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';try{
 for(const scenario of ['unrelated','old','expired','changed','quoted','negative','question','conditional','visual']){
 const h=harness();h.setCart();await h.say('Deliver to Tala Machakos');const before=await h.say('Checkout');await h.say('I am using a different number');await h.say('0711000009');
 if(scenario==='unrelated')h.setLast('Which product would you like?');if(scenario==='old')h.ageLast(16*60000);if(scenario==='expired')h.expireOrder(1000);if(scenario==='changed')h.order().payer_phone='254711000008';
 const phrase=scenario==='negative'?'Yes, do not send':scenario==='question'?'Send kindly?':scenario==='conditional'?'Send kindly if the price is correct':'Yes send.';
 await h.say(phrase,scenario==='visual'?{query:'glue'}:undefined,scenario==='quoted'?{role:'assistant',text:before}:undefined);assert.equal(h.stats().calls,0,scenario);
 }
 }finally{old===undefined?delete process.env.DBK178_ALTERNATE_PAYER_ENABLED:process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}
})));

// DBK204D: a quoted catalogue recommendation is an identity, not a new photo search.
test('DBK204D compound stock and design question stays on quoted catalogue product, preserves cart and payer quote',async()=>withAgent(async()=>{
 const hanging={id:'hanging',name:'Hanging plants',slug:'hanging-plants',price:500,stockQuantity:9,variants:true,imageUrl:'https://cdn.sanity.io/images/project/production/hanging.jpg',variantOptions:[{id:'green',label:'Green',price:500,stockQuantity:5},{id:'yellow',label:'Yellow',price:550,stockQuantity:4},{id:'red',label:'Red',price:500,stockQuantity:0}]};
 const peony={id:'peony',name:'Peony Artificial Flowers',slug:'10-head-flowers',price:350,stockQuantity:10,variants:false};
 const h=harness([hanging,peony]);h.setCart();await h.say('Place order');await h.say('Collect from store');const quote={...h.order()};await h.say('SEARCH Peony Artificial Flowers');
 const before=JSON.stringify(h.cart());const result=await h.say('Do you have this in stock? And maybe different colors available na designs',{query:null,imageUrl:hanging.imageUrl,productSlug:hanging.slug});
 assert.match(result,/Hanging plants is in stock/);assert.match(result,/Green — KES 500/);assert.match(result,/Yellow — KES 550/);assert.doesNotMatch(result,/Peony|Red —|team|match the photo/);assert.equal(JSON.stringify(h.cart()),before);assert.deepEqual(h.order(),quote);assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);
 const follow=await h.say('Yellow');assert.match(follow,/Hanging plants.*Yellow.*How many/);assert.equal(JSON.stringify(h.cart()),before);assert.equal(h.stats().calls,0);
}));
test('DBK204D quoted text catalogue link resolves stock even when latest shortlist is unrelated',async()=>withAgent(async()=>{
 const h=harness([dbk198bMat]);await h.say('SEARCH glue sticks');const result=await h.say('Is it in stock? Any different designs?',undefined,{role:'assistant',text:'1. Bathroom Dot Mats — KES 700\nhttps://decorbykasiwa.co.ke/shop/bathroom-dot-mats'});assert.match(result,/Bathroom Dot Mats is in stock/);assert.match(result,/Pink/);assert.match(result,/Black/);assert.doesNotMatch(result,/Glue|team/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204D unavailable referenced product is not replaced by another recommendation',async()=>withAgent(async()=>{
 const p={...dbk198bMat,stockQuantity:0,variantOptions:dbk198bMat.variantOptions.map(v=>({...v,stockQuantity:0}))};const h=harness([p]);const r=await h.say('Is this available?',{query:null,productSlug:p.slug});assert.match(r,/Bathroom Dot Mats.*out of stock/);assert.doesNotMatch(r,/team|alternatives/);assert.equal(h.review(),null);assert.equal(h.stats().mode,'bot');assert.equal(h.cart().length,0);
}));
test('DBK204D customer sending pictures pauses shopping progression without pausing the bot or changing payment',async()=>withAgent(async()=>{
 const h=harness([],{agentPlan:()=>action204B('resume')});h.setCart();await h.say('Place order');await h.say('Collect from store');const before={...h.order()};const r=await h.say('Okay before that let me send you some pictures uniambie Kama mkonazo');assert.match(r,/send the photos/);assert.doesNotMatch(r,/Current cart|payment prompt|team/);assert.deepEqual(h.order(),before);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);assert.equal(h.stats().mode,'bot');
 const photo=await h.say('',{query:'donut vase'});assert.match(photo,/Donut Vase/);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
}));
test('DBK204D model may interpret an unseen request to wait for customer media but cannot initiate payment',async()=>withAgent(async()=>{
 const h=harness([],{agentPlan:()=>action204B('await_photo')});h.setCart();const r=await h.say('I have some reference snaps coming your way first');assert.match(r,/send the photos/);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);assert.equal(h.stats().mode,'bot');
}));

test('DBK204D staff mention is not an offer of human takeover; genuine offer still transfers',async()=>withAgent(async()=>{
 const h=harness();h.setLast('Would you like to see the products our sales team recommends?');await h.say('Yes');assert.equal(h.stats().mode,'bot');
 h.setLast('Would you like me to connect you to our sales team?');const a=await h.answer('Yes');assert.equal(a.handover,true);assert.equal(h.stats().mode,'human');assert.equal(h.stats().calls,0);
}));

const dbk204eFern={id:'fern204e',name:'Fern Bonsai',slug:'fern-bonsai',price:1000,stockQuantity:8,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/fern.jpg',category:'Artificial plants'};
const dbk204eSnake={id:'snake204e',name:'Snake Artificial Bonsai',slug:'snake-bonsai',price:450,stockQuantity:5,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/snake.jpg',category:'Artificial plants'};
const dbk204eVase={id:'corn204e',name:'Long Corn Vase',slug:'long-corn-vase',price:350,stockQuantity:8,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/corn.jpg',category:'Vases'};
const dbk204ePhoto={mime:'image/png',data:'fixture-visual-204e'};
test('DBK204E readable label and context override generic or wrong inferred product; preserve existing quote',async()=>withAgent(async()=>{
 const h=harness([dbk204eFern,dbk204eSnake]);h.setCart();await h.say('Place order');await h.say('Collect from store');const before={...h.order()},cart=JSON.stringify(h.cart());const a=await h.answer('Can I get this?',{query:'Snake Artificial Bonsai',visibleProductNames:['Fern Bonsai'],contextProductNames:['Fern Bonsai'],offerText:'Fern bonsai @1200',searchTerms:['artificial plants'],image:dbk204ePhoto});assert.match(a.reply,/Fern Bonsai.*KES 1,000/);assert.doesNotMatch(a.reply,/Snake Artificial|KES 1,200/);assert.equal(a.images[0].url,dbk204eFern.imageUrl);assert.deepEqual(h.order(),before);assert.equal(JSON.stringify(h.cart()),cart);assert.equal(h.stats().calls,0);assert.equal(h.stats().mode,'bot');
}));
test('DBK204E context-only evidence uses literal product identity across colourways',async()=>withAgent(async()=>{
 for(const colour of ['red','brown','green']){const h=harness([dbk204eFern,dbk204eSnake]);const a=await h.answer('',{query:colour+' artificial plant',contextProductNames:['Fern Bonsai'],image:dbk204ePhoto});assert.match(a.reply,/Fern Bonsai.*KES 1,000/);assert.doesNotMatch(a.reply,/Snake Artificial/);assert.equal(h.stats().calls,0);}
}));
test('DBK204E secondary exact visual search phrase reaches comparison before generic category candidates',async()=>{
 const extras=Array.from({length:15},(_,i)=>({id:'generic204e'+i,name:'A Decorative Vase '+i,slug:'generic-'+i,price:500,stockQuantity:3,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/generic-'+i+'.jpg',category:'Vases'}));const old=process.env.OPENAI_API_KEY,original=global.fetch;process.env.OPENAI_API_KEY='mock';let calls=0;try{global.fetch=async(_url,o)=>{calls++;const b=JSON.parse(o.body);const imgs=b.input[0].content.filter(x=>x.type==='input_image').slice(1);assert.ok(imgs.length<=12);const i=imgs.findIndex(x=>x.image_url.includes('corn.jpg'));assert.equal(i,0);return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({matches:[i+1]})}]}]});};const h=harness([...extras,dbk204eVase]);const a=await h.answer('',{query:'decorative vase',searchTerms:['long corn vase','ribbed tall vase'],image:dbk204ePhoto});assert.match(a.reply,/Long Corn Vase.*KES 350/);assert.doesNotMatch(a.reply,/A Decorative Vase/);assert.equal(a.images[0].url,dbk204eVase.imageUrl);assert.equal(calls,1);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}finally{global.fetch=original;if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;}
});
test('DBK204E conflicting named evidence never silently chooses a product',async()=>withAgent(async()=>{
 const h=harness([dbk204eFern,dbk204eSnake]);const a=await h.answer('',{query:'fern bonsai',visibleProductNames:['Fern Bonsai'],contextProductNames:['Snake Artificial Bonsai'],image:dbk204ePhoto});assert.match(a.reply,/more than one possible product name/);assert.match(a.reply,/Fern Bonsai/);assert.match(a.reply,/Snake Artificial Bonsai/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204E named product absent or out of stock is not represented as another product or charged',async()=>withAgent(async()=>{
 const h=harness([dbk204eSnake]);const a=await h.say('',{query:'snake artificial bonsai',visibleProductNames:['Fern Bonsai'],image:dbk204ePhoto});assert.match(a,/couldn’t confirm the product name/);assert.match(a,/alternatives, not a confirmed match/);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,0);const h2=harness([{...dbk204eFern,stockQuantity:0},dbk204eSnake]);const b=await h2.say('',{query:'snake artificial bonsai',visibleProductNames:['Fern Bonsai'],image:dbk204ePhoto});assert.match(b,/Fern Bonsai.*availability is not confirmed/);assert.doesNotMatch(b,/Snake Artificial/);assert.equal(h2.stats().calls,0);assert.equal(h2.cart().length,0);
}));

// DBK204F: an allocation can supply the total; the offered product stays scoped.
const vase204F={id:'vase-204f',name:'Plastic clear Vase',slug:'plastic-clear-vase',price:1000,stockQuantity:30,variants:true,wholesalePrice:800,wholesaleMinQuantity:5,variantOptions:[{id:'white-204f',label:'White',price:1000,stockQuantity:15},{id:'black-204f',label:'Black',price:1000,stockQuantity:15}]};
const stock204F=async(h,p=vase204F)=>h.say('Do you have these in stock?',undefined,{role:'assistant',text:`2. ${p.name} — KES ${p.price} (options available)\nhttps://decorbykasiwa.co.ke/shop/${p.slug}`});
for(const message of ['3 black\n2 white','3 black, 2 white','Nataka 3 black na 2 white'])test('DBK204F direct allocation '+message.replace(/\n/g,' / ')+' infers the total without a prior quantity',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});assert.match(await stock204F(h),/Plastic clear Vase is in stock/);assert.match(await h.say(message),/added 5 × Plastic clear Vase/);assert.deepEqual(h.cart().map(r=>[r.variant_id,r.quantity]).sort(),[['black-204f',3],['white-204f',2]]);assert.equal(h.stats().calls,0);
}));
test('DBK204F model receives unknown total and verified options and routes semantic allocation',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true,agentPlan:(text,state)=>{if(text!=='A trio in ebony and a pair in ivory')return null;assert.equal(state.pendingVariant.quantity,null);assert.equal(state.pendingVariant.productId,vase204F.id);assert.deepEqual(state.pendingVariant.options.map(v=>v.id),['white-204f','black-204f']);return action204B('variant_selection',vase204F.id,'',0,[{variantId:'black-204f',quantity:3},{variantId:'white-204f',quantity:2}]);}});await stock204F(h);assert.match(await h.say('A trio in ebony and a pair in ivory'),/added 5 × Plastic clear Vase/);assert.equal(h.cart().length,2);assert.equal(h.stats().calls,0);
}));
test('DBK204F explicit quantities override a wrong model allocation or search',async()=>withAgent(async()=>{
 for(const plan of [action204B('variant_selection',vase204F.id,'',0,[{variantId:'black-204f',quantity:7}]),action204B('search','','black cloth'),action204B('cart_view')]){const h=harness([vase204F],{variantAware:true,agentPlan:(text)=>text.includes('3 black')?plan:null});await stock204F(h);assert.match(await h.say('3 black\n2 white'),/added 5 × Plastic clear Vase/);assert.deepEqual(h.cart().map(r=>r.quantity).sort(),[2,3]);}
}));
test('DBK204F invalid, partial, ambiguous or over-limit allocation never adds or charges',async()=>withAgent(async()=>{
 for(const message of ['3 black\n2 unknown','3 black and white','16 black, 5 white','0 black, 2 white','3 black and 2 white?']){const h=harness([vase204F],{variantAware:true,agentPlan:(text)=>text===message?action204B('variant_selection',vase204F.id,'',0,[{variantId:'black-204f',quantity:3}]):null});await stock204F(h);await h.say(message);assert.equal(h.cart().length,0,message);assert.equal(h.stats().calls,0,message);}
}));
test('DBK204F direct allocation preserves unrelated items and rejects replay, stale claim and active payment',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});h.setCart();await stock204F(h);assert.match(await h.say('3 black\n2 white'),/added 5 × Plastic clear Vase/);assert.equal(h.cart().length,3);await h.say('3 black\n2 white');assert.equal(h.cart().length,3);assert.equal(h.stats().calls,0);
 const conflict=harness([vase204F],{variantAware:true,multiConflict:true});await stock204F(conflict);assert.match(await conflict.say('3 black\n2 white'),/couldn’t confirm the cart update/);assert.equal(conflict.cart().length,0);
 const paying=harness([vase204F],{variantAware:true});paying.setCart();await stock204F(paying);paying.setOrder({status:'prompt_sent',reference:'DBKWA0000001',amount_kes:20});await paying.say('3 black\n2 white');assert.equal(paying.cart().length,1);assert.equal(paying.stats().calls,0);
}));

// DBK204G: transcript-derived end-to-end regressions, with mocked persistence and AI.
test('DBK204G social exchange does not create a delivery address and answers AI identity honestly',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});await stock204F(h);await h.say('3 black\n2 white');
 const before=JSON.stringify(h.cart());assert.match(await h.say('Uko aje?'),/Poa/);assert.match(await h.say('Niko fiti'),/Poa/);assert.equal(h.context(),null);assert.match(await h.say('Namaanisha\nNko poa\nKwani wewe ni ai?'),/AI shopping assistant/);assert.equal(JSON.stringify(h.cart()),before);assert.equal(h.stats().calls,0);
}));
test('DBK204G old false location is repaired; natural add updates the correct variant only',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:3},{product_id:vase204F.id,variant_id:'black-204f',quantity:4}]);h.setContext({location:'fiti',county:''});
 assert.match(await h.say('I want to edit some items on my cart'),/Which item/);assert.equal(h.context(),null);
 assert.match(await h.say('I want to add one more white one'),/Updated your quantities/);assert.deepEqual(h.cart().map(r=>[r.variant_id,r.quantity]),[['white-204f',4],['black-204f',4]]);assert.equal(h.stats().calls,0);
}));
test('DBK204G an older unresolved delivery question cannot hijack a new product assent',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});h.setContext({location:'Exampletown',county:''});await stock204F(h);assert.doesNotMatch(await h.say('Yes'),/Which county is Exampletown/);assert.equal(h.context().county,'');assert.equal(h.stats().calls,0);
 assert.match(await h.say('Exampletown is not my location'),/removed that unconfirmed location/);assert.equal(h.context(),null);
}));
test('DBK204G cart clear typo asks before deletion and ambiguous edits do not mutate',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:3},{product_id:vase204F.id,variant_id:'black-204f',quantity:4}]);await h.say('I want to add one more vase');assert.deepEqual(h.cart().map(r=>r.quantity),[3,4]);assert.match(await h.say('Vlear cart'),/Do you want to clear all items/);assert.equal(h.cart().length,2);assert.match(await h.say('Yes'),/cleared your cart/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204G conversational quantity edit invalidates unpaid quote, protects pending payment and respects stock',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:3}]);h.setOrder({status:'quoted',reference:'DBKWA1234567',amount_kes:3000});assert.match(await h.say('I would like to add one more white one'),/Updated your quantities/);assert.equal(h.order().status,'cancelled');assert.equal(h.cart()[0].quantity,4);await h.say('I want to add 20 more white ones');assert.equal(h.cart()[0].quantity,4);h.setOrder({status:'prompt_sent',reference:'DBKWA1234567',amount_kes:4000});await h.say('I want to add one more white one');assert.equal(h.cart()[0].quantity,4);assert.equal(h.stats().calls,0);
}));
test('DBK204G semantic social category uses OpenAI without falling into location or shopping',async()=>withAgent(async()=>{
 const h=harness([vase204F],{agentPlan:text=>text==='My day is going wonderfully'?action204B('social','','wellbeing'):null});h.setContext({location:'Kikuyu',county:'Kiambu'});assert.match(await h.say('My day is going wonderfully'),/Glad to hear/);assert.deepEqual(h.context(),{location:'Kikuyu',county:'Kiambu'});assert.equal(h.stats().calls,0);
}));
test('DBK204G cart view does not misreport unverified stored cart rows as empty',async()=>withAgent(async()=>{
 const h=harness([],{agentPlan:t=>t==='Review my cart'?action204B('cart_view'):null});h.setCart([{product_id:'missing-catalogue-product',variant_id:'',quantity:1}]);assert.match(await h.say('Review my cart'),/need a stock or price check/);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
}));
test('DBK204G actual delivery enquiry still accepts an unknown town as the immediate response',async()=>withAgent(async()=>{
 const h=harness([],{suggestedCounty:'Kiambu'});await h.say('Mnafanya delivery?');assert.match(await h.say('Exampletown'),/Exampletown is in Kiambu County/);assert.equal(h.context().location,'Exampletown');assert.equal(h.stats().calls,0);
}));
test('DBK204G OpenAI-led semantic cart edit proposes a verified change and requires fresh confirmation',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true,agentPlan:(t)=>t==='Bump the ivory ones up by a pair'?action204B('cart_add_quantity','','Plastic clear Vase (White)',2):null});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:3},{product_id:vase204F.id,variant_id:'black-204f',quantity:4}]);
 assert.match(await h.say('Bump the ivory ones up by a pair'),/Plastic clear Vase \(White\) from 3 to 5 pieces/);assert.deepEqual(h.cart().map(r=>r.quantity),[3,4]);assert.match(await h.say('Yes please'),/Updated your quantities/);assert.deepEqual(h.cart().map(r=>r.quantity),[5,4]);await h.say('Yes please');assert.deepEqual(h.cart().map(r=>r.quantity),[5,4]);assert.equal(h.stats().calls,0);
}));
test('DBK204G semantic cart edit rejects unknown targets and stale quantities without mutation',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true,agentPlan:(t)=>t==='Adjust the cream ones'?action204B('cart_add_quantity','','unknown line',2):t==='Bump the ivory ones up by a pair'?action204B('cart_add_quantity','','Plastic clear Vase (White)',2):null});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:3}]);assert.match(await h.say('Adjust the cream ones'),/Which existing cart item/);assert.equal(h.cart()[0].quantity,3);await h.say('Bump the ivory ones up by a pair');h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:4}]);assert.match(await h.say('Yes'),/cart has changed/);assert.equal(h.cart()[0].quantity,4);assert.equal(h.stats().calls,0);
}));

// DBK204H: product-level wholesale and scoped cart navigation.
test('DBK204H mixed variants reprice across edits, removals and checkout',async()=>withAgent(async()=>{
 const h=harness([vase204F],{variantAware:true});await stock204F(h);
 assert.match(await h.say('3 black\n2 white'),/Cart total: KES 4,000/);
 assert.match(await h.say('change black to 4 and change white to 4'),/Cart total: KES 6,400/);
 assert.match(await h.say('change white to 5'),/Cart total: KES 7,200/);
 assert.match(await h.say('show my cart'),/Cart total: KES 7,200/);
 assert.match(await h.say('1'),/Your order total is KES 7,200/);
 assert.equal(h.order().amount_kes,7200);assert.equal(h.stats().calls,0);
 assert.match(await h.say('change white to 1'),/Cart total: KES 4,000/);assert.equal(h.order().status,'cancelled');
 assert.match(await h.say('change black to 3'),/Cart total: KES 4,000/);
 assert.match(await h.say('remove white'),/Cart total: KES 3,000/);assert.equal(h.stats().calls,0);
}));
test('DBK204H all current cart choices bypass an incorrect model interpretation',async()=>withAgent(async()=>{
 for(const [choice,pattern] of [['1',/Your order total/],['2',/Which cart item would you like to change/],['3',/Which cart item would you like to remove/],['4',/Your cart is unchanged/]]){
  const h=harness([vase204F],{agentPlan:t=>/^\d$/.test(t)?action204B('search','','black cloth'):null});h.setCart([{product_id:vase204F.id,variant_id:'white-204f',quantity:4},{product_id:vase204F.id,variant_id:'black-204f',quantity:4}]);
  const display=await h.say('show my cart');assert.doesNotMatch(display,/Show my cart|5\. Checkout/);assert.match(await h.say(choice),pattern,choice);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,2);
 }
}));
test('DBK204H previously displayed five-option menu keeps its original mapping and never charges',async()=>withAgent(async()=>{
 const menu='Would you like to place your order? You can also change anything or keep shopping.\n\nJust tell me what you’d like to do.\n1. Place my order · 2. Show my cart\n3. Remove an item · 4. Add more\n5. Checkout';
 for(const choice of ['1','5']){const h=harness([],{agentPlan:()=>action204B('search','','black cloth')});h.setCart();h.setLast(menu);assert.match(await h.say(choice),/Your order total/);assert.equal(h.stats().calls,0);}
 const h=harness();h.setCart();h.setLast(menu);assert.match(await h.say('2'),/Current cart/);assert.equal(h.stats().calls,0);
}));

// DBK204H: direct stock answers must use actual product and variant evidence.
const vines204H={id:'vines204h',name:'Coloured Vines',slug:'coloured-vines',price:150,stockQuantity:32,variants:true,variantOptions:[{id:'pink-vine',label:'Pink',price:150,stockQuantity:10},{id:'white-vine',label:'White',price:150,stockQuantity:12},{id:'purple-vine',label:'Purple',price:150,stockQuantity:0},{id:'blue-vine',label:'Blue',price:150,stockQuantity:10}]};
test('DBK204H stock questions answer yes first, and list only matching available products',async()=>withAgent(async()=>{const h=harness([vines204H,{id:'sunvine',name:'Sunflower Vine',slug:'sunflower-vine',price:200,stockQuantity:8,variants:false},{id:'soldvine',name:'Sold Out Vine',slug:'sold-out-vine',price:100,stockQuantity:0,variants:false}]);const r=await h.say('Do you have vines in stcok?');assert.match(r,/^Yes, we do\./);assert.match(r,/Coloured Vines/);assert.match(r,/Sunflower Vine/);assert.doesNotMatch(r,/Sold Out Vine|Purple —/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));
test('DBK204H unavailable requested variant is answered before alternatives, preserving active quote and cart',async()=>withAgent(async()=>{const h=harness([vines204H],{variantAware:true});h.setCart();h.setOrder({reference:'DBKWA1234567',status:'quoted',amount_kes:20,expires_at:new Date(Date.now()+600000).toISOString()});const before=JSON.stringify(h.cart()),quote=structuredClone(h.order());const r=await h.say('Do you have purple vines');assert.match(r,/^No, we don’t have purple vines in stock right now\./);assert.match(r,/But we do have these options available/);assert.match(r,/Pink — KES 150/);assert.match(r,/White — KES 150/);assert.doesNotMatch(r,/Purple —|How many would you like/);assert.equal(JSON.stringify(h.cart()),before);assert.deepEqual(h.order(),quote);assert.equal(h.stats().calls,0);assert.equal(h.stats().mode,'bot');}));
test('DBK204H available variant binds subsequent quantity to the actual variant',async()=>withAgent(async()=>{const h=harness([vines204H],{variantAware:true});const r=await h.say('Do you have blue vines?');assert.match(r,/^Yes, we do\./);assert.match(r,/Blue — KES 150/);assert.doesNotMatch(r,/Pink —|White —/);assert.equal(h.cart().length,0);const next=await h.say('2');assert.match(next,/added 2 × Coloured Vines \(Blue\)/);assert.deepEqual(h.cart().map(x=>[x.variant_id,x.quantity]),[['blue-vine',2]]);assert.equal(h.stats().calls,0);}));
test('DBK204H unverified stock must not be represented as unavailable or in stock',async()=>withAgent(async()=>{const h=harness([{...vines204H,variantOptions:vines204H.variantOptions.map(v=>v.id==='purple-vine'?{...v,stockQuantity:null}:v)}]);const r=await h.say('Do you have purple vines?');assert.match(r,/^I can’t confirm stock for purple vines/);assert.match(r,/Pink — KES 150/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));
test('DBK204H unavailable size and other product types are verified, not substituted',async()=>withAgent(async()=>{const h=harness([{id:'stock-a2',name:'A2 Portrait',slug:'a2-portrait',price:500,stockQuantity:0,variants:false},{id:'stock-a3',name:'A3 Portrait',slug:'a3-portrait',price:300,stockQuantity:5,variants:false}]);assert.match(await h.say('Do you have A2 Portrait in stock?'),/^No, we don’t have a2 portrait/);const r=await h.say('Is A3 Portrait available?');assert.match(r,/^Yes, we do\./);assert.match(r,/A3 Portrait/);assert.doesNotMatch(r,/A2 Portrait/);assert.equal(h.stats().calls,0);}));
test('DBK204H OpenAI stock intent handles natural paraphrase using the literal target',async()=>withAgent(async()=>{const h=harness([vines204H],{agentPlan:t=>t==='Can I still get purple vines?'?action204B('stock','','purple vines'):null});assert.match(await h.say('Can I still get purple vines?'),/^No, we don’t have purple vines/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));

// DBK204I: the current question, not a guessed variant or a planner override,
// determines the next action. Curated catalogue relationships remain read-only.
const corn204I={id:'corn204i',name:'Long Corn Vase',slug:'long-corn-vase',price:350,stockQuantity:11,variants:true,variantOptions:[{id:'pink204i',label:'Pink',price:350,stockQuantity:4},{id:'blue204i',label:'Blue',price:350,stockQuantity:7}]};
for(const phrase of ['From the store','Collect from store','Collect from your store','Collect from our store'])test('DBK204I collection bypasses conflicting planner: '+phrase,async()=>withAgent(async()=>{const h=harness([],{agentPlan:()=>action204B('checkout')});h.setCart();await h.say('Place order');const ref=h.order().reference;const r=await h.say(phrase);assert.match(r,/Collection confirmed.*M-Pesa payment prompt/is);assert.equal(h.order().reference,ref);assert.ok(h.order().pickup_confirmed_at);assert.equal(h.stats().quotes,1);assert.equal(h.stats().calls,0);}));
test('DBK204I quantity-only after options question must not pick a colour; split stock across variants',async()=>withAgent(async()=>{const h=harness([corn204I],{variantAware:true,agentPlan:(t)=>t==='7'?action204B('purchase_quantity',corn204I.id,'',7):t.includes('select options')?action204B('options',corn204I.id,'Long Corn Vase'):null});await h.say('SEARCH Long Corn Vase');await h.say('I want to select options for the long corn vase');const r=await h.say('7');assert.match(r,/Pink/);assert.match(r,/Blue/);assert.equal(h.cart().length,0);assert.match(await h.say('3 pink\n4 blue'),/added 7 × Long Corn Vase/);assert.deepEqual(h.cart().map(x=>[x.variant_id,x.quantity]).sort(),[['blue204i',4],['pink204i',3]]);assert.equal(h.stats().calls,0);}));
test('DBK204I invalid mixed allocation explains unavailable colour and permits corrected allocation',async()=>withAgent(async()=>{const h=harness([vines204H],{variantAware:true,agentPlan:t=>t==='7 pink\n1 purple'?action204B('variant_selection',vines204H.id,'',0,[{variantId:'pink-vine',quantity:8}]):null});h.setPendingVariant(vines204H.id,8,['pink-vine','white-vine','blue-vine']);const r=await h.say('7 pink\n1 purple');assert.match(r,/don’t have Purple/i);assert.match(r,/White/);assert.equal(h.cart().length,0);assert.match(await h.say('7 pink\n1 white'),/added 8 × Coloured Vines/);assert.deepEqual(h.cart().map(x=>[x.variant_id,x.quantity]).sort(),[['pink-vine',7],['white-vine',1]]);assert.equal(h.stats().calls,0);}));
test('DBK204I missing variant name in direct allocation is explained before mutation',async()=>withAgent(async()=>{const h=harness([corn204I],{variantAware:true});await stock204F(h,corn204I);const r=await h.say('3 pink\n1 purple');assert.match(r,/don’t have purple/i);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));
test('DBK204I curated merchandising IDs take priority and unavailable recommendations are excluded',async()=>withAgent(async()=>{const source={id:'merch204i',name:'Decorative Vase',slug:'decorative-vase',price:350,stockQuantity:10,variants:false,pairingIds:['sold204i'],merchandisedSampleIds:['pillow']};const h=harness([source,{id:'sold204i',name:'Sold out accessory',slug:'sold-out-accessory',price:100,stockQuantity:0,variants:false}]);await h.say('SEARCH Decorative Vase');await h.say('Yes please');const r=await h.say('1');assert.match(r,/You might also like Knot Pillow/);assert.doesNotMatch(r,/Sold out accessory|Pampas Grass/);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);}));

test('DBK204I planner cannot route an unavailable allocation into checkout',async()=>withAgent(async()=>{const h=harness([vines204H],{variantAware:true,agentPlan:()=>action204B('checkout')});h.setCart();h.setPendingVariant(vines204H.id,8,['pink-vine','white-vine','blue-vine']);const before=structuredClone(h.cart());const r=await h.say('7 pink\n1 purple');assert.match(r,/don’t have Purple/i);assert.deepEqual(h.cart(),before);assert.equal(h.stats().quotes,0);assert.equal(h.stats().calls,0);}));

// DBK204J: actual commercial validation across the incident's mixed basket.
const portrait204J={id:'portrait204j',name:'A4 personal Portraits',slug:'a4-portraits',price:250,wholesalePrice:200,wholesaleMinQuantity:5,stockQuantity:20,variants:[{id:'personal',label:'a4 personal',price:250,stockQuantity:20}]};
const petals204J={id:'petals204j',name:'7 Cm Rose Petals',slug:'7-cm-rose-petals',price:20,stockQuantity:60,variants:['red','maroon','sky blue','green'].map((label,i)=>({id:`petal-${i}`,label,price:20,stockQuantity:label==='green'?0:20}))};
const rows204J=()=>[{product_id:portrait204J.id,variant_id:'personal',quantity:5},...[[0,4],[1,4],[2,5]].map(([i,quantity])=>({product_id:petals204J.id,variant_id:`petal-${i}`,quantity}))];
test('DBK204J mixed portrait and petals checkout passes actual validator, no payment before consent',async()=>withAgent(async()=>{const catalogue=[portrait204J,petals204J],h=harness(catalogue,{authoritative:{catalogue,stock:catalogue},variantAware:true});h.setCart(rows204J());h.setOrder({status:'failed',reference:'DBKWA0000001',amount_kes:1000});assert.match(await h.say('Place order'),/Your order total is KES 1,260/);assert.match(await h.say('Yes'),/collect from our store or would you prefer delivery/);assert.equal(h.stats().calls,0);assert.match(await h.say('Collect from store'),/Collection confirmed/);assert.match(await h.say('Yes'),/requested.*KES 1,260/);assert.equal(h.stats().calls,1);await h.say('I want to pay');assert.equal(h.stats().calls,1);}));
test('DBK204J real validator rejects one low-stock variant; item-level recovery permits quantity change and new checkout',async()=>withAgent(async()=>{const catalogue=[portrait204J,petals204J],stock=[portrait204J,{...petals204J,variants:petals204J.variants.map(v=>v.id==='petal-2'?{...v,stockQuantity:2}:v)}];const h=harness(catalogue,{authoritative:{catalogue,stock},variantAware:true});h.setCart(rows204J());const result=await h.say('Place order');assert.match(result,/7 Cm Rose Petals \(sky blue\): only 2 available/);assert.match(result,/No payment prompt was sent/);assert.equal(h.cart().length,4);assert.equal(h.stats().quotes,0);assert.equal(h.stats().calls,0);assert.match(await h.say('2'),/Which cart item would you like to change/);assert.match(await h.say('change item 4 to 2'),/Updated your quantities/);assert.match(await h.say('Place order'),/Your order total is KES 1,200/);assert.equal(h.stats().calls,0);}));
test('DBK204J invalid cart line remains visible and removable by its actual row index',async()=>withAgent(async()=>{const h=harness([petals204J],{variantAware:true});h.setCart([{product_id:petals204J.id,variant_id:'petal-3',quantity:2},{product_id:'glue',variant_id:'',quantity:1}]);const r=await h.say('Place order');assert.match(r,/1\. 7 Cm Rose Petals \(green\).*needs stock\/price check/);assert.match(r,/2\. Big Hot Melt Glue Sticks/);assert.doesNotMatch(r,/Cart total: KES 20/);assert.match(await h.say('3'),/Which cart item would you like to remove/);assert.match(await h.say('1'),/removed 7 Cm Rose Petals/);assert.deepEqual(h.cart(),[{product_id:'glue',variant_id:'',quantity:1}]);assert.match(await h.say('Place order'),/Your order total is KES 20/);assert.equal(h.stats().calls,0);}));
test('DBK204J no portrait size is invented for a batch of photographs',async()=>withAgent(async()=>{const h=harness([portrait204J]);const photo={query:null,documentType:'personal_photo'};await h.say('',photo);assert.doesNotMatch(await h.say('',photo),/same size/);assert.match(await h.say('Same size'),/haven’t selected a size yet/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);}));
test('DBK204J correction of a rejected variant allocation is not an edit of unrelated cart lines',async()=>withAgent(async()=>{const h=harness([petals204J],{variantAware:true});h.setCart();await stock204F(h,petals204J);const r=await h.say('3 sky blue\n4 red\n4 maroon\n2 green');assert.match(r,/green/i);assert.match(await h.say('Add 2 more sky blue petals then'),/haven’t added the 7 Cm Rose Petals yet/);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);}));

test('DBK204J catalogue refresh uses fulfilment stock without replacing ecommerce prices or product identities',async()=>{const prev=[process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED,process.env.DBK36_WA_STORE_LOCATION_ID];process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED='YES';process.env.DBK36_WA_STORE_LOCATION_ID='storeLocation.4fcbd28b74494e7da7176525e63d73f4';try{const live=[portrait204J,petals204J],stock=[portrait204J,{...petals204J,price:99,variants:petals204J.variants.map(v=>({...v,price:99,stockQuantity:v.id==='petal-2'?2:v.stockQuantity}))}];const h=harness([],{live,authoritative:{catalogue:live,stock}});await h.refresh();const p=h.cache().find(p=>p.id===petals204J.id);assert.equal(p.variantOptions.find(v=>v.id==='petal-2').stockQuantity,2);assert.equal(p.variantOptions.find(v=>v.id==='petal-2').price,20);assert.equal(p.price,20);assert.equal(h.cache().length,2);}finally{for(const [i,k] of ['DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED','DBK36_WA_STORE_LOCATION_ID'].entries())if(prev[i]===undefined)delete process.env[k];else process.env[k]=prev[i];}});

// DBK204J revised: clear availability wording and multiple curated recommendations.
const petalsStyled204J={id:'styled-petals',name:'7 Cm Rose Petals',slug:'styled-petals',price:20,stockQuantity:40,variants:true,variantOptions:['Pink','Red','Sky Blue','Green'].map((colour,i)=>({id:'styled-'+i,label:`${colour} big petals / ${colour} / 7cm`,price:20,stockQuantity:colour==='Green'?null:10}))};
test('DBK204J revised variant warning uses concise distinct options, unknown stays unknown, cart unchanged',async()=>withAgent(async()=>{const h=harness([petalsStyled204J],{variantAware:true});await stock204F(h,petalsStyled204J);const r=await h.say('3 pink\n2 green');assert.match(r,/Sorry, I can’t confirm stock for Green \(7 Cm Rose Petals\)/);assert.match(r,/Available options:\n• Pink\n• Red\n• Sky Blue\n\nWhich alternative/);assert.doesNotMatch(r,/big petals|\/ 7cm/);assert.match(r,/Nothing has been added/);assert.equal(h.cart().length,0);assert.match(await h.say('3 pink\n2 red'),/added 5 × 7 Cm Rose Petals/);assert.equal(h.cart().length,2);assert.equal(h.stats().calls,0);}));
test('DBK204J revised variant warning preserves distinct sizes and known stock shortage',async()=>withAgent(async()=>{const p={id:'size204j',name:'Decorative Frame',slug:'decorative-frame',price:100,stockQuantity:8,variants:true,variantOptions:[{id:'s',label:'Black / A4',price:100,stockQuantity:4},{id:'l',label:'Black / A3',price:200,stockQuantity:4},{id:'r',label:'Red / A4',price:100,stockQuantity:0}]};const h=harness([p],{variantAware:true});await stock204F(h,p);const r=await h.say('2 red');assert.match(r,/don’t have Red \/ A4/);assert.match(r,/• Black \/ A4/);assert.match(r,/• Black \/ A3/);assert.equal(h.cart().length,0);}));
const merchSource204J={id:'print204j',name:'A3 Printed and Laminated',slug:'a3-printed-and-laminated',price:300,stockQuantity:10,variants:false,pairingIds:['tape1-204j','tape2-204j'],merchandisedSampleIds:['tape1-204j','hook-204j']};
const merchExtras204J=[{id:'tape1-204j',name:'1M Double Sided Nano Tape',slug:'tape-1m',price:100,stockQuantity:20,variants:false},{id:'tape2-204j',name:'2M Double Sided Nano Tape',slug:'tape-2m',price:180,stockQuantity:20,variants:false},{id:'hook-204j',name:'Picture Hanging Accessory',slug:'picture-hanging-accessory',price:40,stockQuantity:10,variants:true,variantOptions:[{id:'hook-black',label:'Black',price:60,stockQuantity:5},{id:'hook-white',label:'White',price:80,stockQuantity:5}]}];
test('DBK204J revised all three eligible configured pairings are shown once with verified prices and links, no cart additions',async()=>withAgent(async()=>{const h=harness([merchSource204J,...merchExtras204J]);await h.say('SEARCH A3 Printed and Laminated');await h.say('Yes please');const r=await h.say('1');assert.match(r,/pair well with A3 Printed and Laminated/);assert.equal((r.match(/1M Double Sided Nano Tape/g)||[]).length,1);assert.match(r,/2M Double Sided Nano Tape \(KES 180\)/);assert.match(r,/Picture Hanging Accessory \(from KES 60, options available\)/);assert.match(r,/shop\/picture-hanging-accessory/);assert.deepEqual(h.cart().map(x=>x.product_id),[merchSource204J.id]);assert.equal(h.stats().calls,0);}));
test('DBK204J revised merchandising excludes cart items, unavailable and unknown stock without inventing alternatives',async()=>withAgent(async()=>{const h=harness([merchSource204J,...merchExtras204J.map(p=>p.id==='tape2-204j'?{...p,stockQuantity:0}:p.id==='hook-204j'?{...p,variantOptions:p.variantOptions.map(v=>({...v,stockQuantity:null}))}:p)]);h.setCart([{product_id:'tape1-204j',variant_id:'',quantity:1}]);await h.say('SEARCH A3 Printed and Laminated');await h.say('Yes please');const r=await h.say('1');assert.doesNotMatch(r,/pair well|You might also like|2M Double Sided Nano Tape|Picture Hanging Accessory/);assert.equal(h.cart().length,2);assert.equal(h.stats().calls,0);}));

test('DBK204K mixed-language turnaround interrupts stale location routing without mutating checkout',async()=>withAgent(async()=>{
 const h=harness([],{deliveryKnowledge:'Delivery takes 24hrs for all production items after payment is confirmed.',agentPlan:()=>action204B('delivery_enquiry','','')});
 h.setCart();h.setContext({location:'Kikuyu',county:'Kiambu'});h.setLast('Yes, we deliver. Which town or area are you in?');
 for(const question of ['Nki order now nachukua saa ngapi?!','Nauliza inatake how long kutengenezwa ndio nichuke','I am asking\nIf i order now, how long does production take']){
  const r=await h.say(question);assert.match(r,/24 hours/);assert.doesNotMatch(r,/Which county|Which town/);assert.equal(h.context().county,'Kiambu');assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);
 }
}));
test('DBK204K timing without a published duration does not invent an SLA',async()=>withAgent(async()=>{
 const h=harness();assert.match(await h.say('Nki order now nachukua saa ngapi?!'),/sina muda uliothibitishwa/);assert.equal(h.stats().calls,0);
}));
const frame204K={id:'frame204k',name:'A5 Imported Frame',slug:'a5-frame',price:450,stockQuantity:0,variants:false};
const portrait204K={id:'a3-204k',name:'A3 Personal Portraits',slug:'a3-personal',price:400,wholesalePrice:300,wholesaleMinQuantity:5,stockQuantity:10,variants:false};
const outPortrait204K={id:'a5-204k',name:'A5 Personal Portrait',slug:'a5-personal',price:200,stockQuantity:0,variants:false};
test('DBK204K catalogue price guide shows unavailable entries and actual wholesale tiers, without cart mutation',async()=>withAgent(async()=>{
 const h=harness([frame204K,portrait204K,outPortrait204K,portrait204J]);const r=await h.say('Show me the price list for portraits and frames');
 assert.match(r,/A5 Imported Frame — KES 450 — out of stock/);assert.match(r,/A3 Personal Portraits — KES 400 · 5\+ at KES 300 each/);assert.match(r,/A5 Personal Portrait — KES 200 — out of stock/);assert.match(r,/a4 personal\).*KES 250/i);assert.equal(h.cart().length,0);assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);
}));
test('DBK204K photo batch remains active and A3 is accepted without payment or staff assignment',async()=>withAgent(async()=>{
 const h=harness([portrait204K,outPortrait204K]);const photo={query:null,documentType:'personal_photo'};
 await h.say('',photo);await h.say('',photo);const sizes=await h.say('What sizes do you have?');assert.match(sizes,/A5 Personal Portrait — KES 200 \(out of stock\)/);
 assert.match(await h.say('A3'),/How many personal portraits/);assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);
}));
test('DBK204K broad frame enquiry discloses unavailable size separately from available choices',async()=>withAgent(async()=>{
 const available={...frame204K,id:'frame-a6',name:'A6 Imported Frame',stockQuantity:5,price:350};const h=harness([frame204K,available]);const r=await h.say('Do you have frames in stock?');assert.match(r,/A6 Imported Frame/);assert.match(r,/Currently out of stock:[\s\S]*A5 Imported Frame/);assert.equal(h.cart().length,0);
}));

// DBK204L: Antony's December 24/27 incidents, using independent products.
const vine204L={id:'vine204l',name:'2.1M Cherry Blossom Vines – Artificial Hanging Décor',slug:'cherry-blossom-vine',price:200,wholesalePrice:150,wholesaleMinQuantity:12,stockQuantity:60,variants:[{id:'pink',label:'Pink cherry blossom vine / pink / 2.1 M',price:200,stockQuantity:20},{id:'white',label:'White cherry blossom vine / white / 2.1 M',price:200,stockQuantity:20},{id:'blue',label:'Blue cherry blossom vine / blue / 2.1 M',price:200,stockQuantity:20}]};
test('DBK204L mixed availability reports available and missing independently',async()=>withAgent(async()=>{
 const h=harness([vine204L]);const r=await h.say('Morning I am interested in the cherry Blossom vine and Canadian tree are they available?');
 assert.match(r,/Yes, cherry blossom vine is available/i);assert.match(r,/couldn’t find Canadian tree/i);assert.match(r,/2.1M Cherry Blossom Vines/);assert.equal(h.cart().length,0);
}));
test('DBK204L bare colour and quantity selects the exact option',async()=>withAgent(async()=>{
 const h=harness([vine204L],{variantAware:true});const r=await h.say('6 blue cherry blossom vine');assert.match(r,/added 6 ×.*Blue cherry blossom vine/i);assert.deepEqual(h.cart(),[{product_id:vine204L.id,quantity:6,variant_id:'blue'}]);assert.equal(h.stats().calls,0);
}));
test('DBK204L repairs an orphan with matching explicit quantity and colour',async()=>withAgent(async()=>{
 const h=harness([vine204L],{variantAware:true});h.setCart([{product_id:vine204L.id,variant_id:'',quantity:6}]);const blocker=await h.say('Place order');assert.match(blocker,/Item 1:.*needs a colour or option/);assert.match(await h.say('6 blue cherry blossom vine'),/Updated your 6 ×.*Blue cherry blossom vine/);assert.deepEqual(h.cart(),[{product_id:vine204L.id,variant_id:'blue',quantity:6}]);assert.match(await h.say('Place order'),/Your order total is KES 1,200/);assert.equal(h.stats().calls,0);
}));
test('DBK204L existing duplicate is explicitly removable; delivery survives recovery',async()=>withAgent(async()=>{
 const h=harness([vine204L],{variantAware:true});h.setCart([{product_id:vine204L.id,variant_id:'',quantity:6},{product_id:vine204L.id,variant_id:'blue',quantity:6}]);h.setContext({location:'Kikuyu',county:'Kiambu'});const r=await h.say('Checkout');assert.match(r,/remove item 1/);assert.match(r,/Your delivery destination is saved/);assert.equal(h.cart().length,2);assert.match(await h.say('remove item 1'),/removed/i);assert.equal(h.cart().length,1);assert.equal(h.context().county,'Kiambu');assert.equal(h.stats().calls,0);
}));
test('DBK204L mixed image sequence preserves the portrait size intent',async()=>withAgent(async()=>{
 const h=harness([portrait204K,vine204L]);await h.say('',{query:null,documentType:'personal_photo'});
 await h.say('',{query:'cherry blossom vine',documentType:'product'});
 assert.match(await h.say('A3'),/A3 Personal Portraits.*How many personal portraits/);assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204L stale variant shape is refreshed before a parent-only write',async()=>withAgent(async()=>{
 const old=process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED='YES';
 try{const stale={...vine204L,variants:false};const h=harness([stale],{live:[...products,vine204L],variantAware:true});await h.say('I want to order cherry blossom vine');const r=await h.say('6');assert.match(r,/available options/);assert.equal(h.cart().length,0);assert.match(await h.say('3'),/added 6 ×.*Blue cherry blossom vine/);assert.equal(h.cart()[0].variant_id,'blue');}finally{if(old===undefined)delete process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;else process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED=old;}
}));

test('DBK204L late image acknowledgement retains the selected size and quantity stage',async()=>withAgent(async()=>{
 const h=harness([portrait204K,vine204L]);await h.say('',{query:null,documentType:'personal_photo'});
 assert.match(await h.say('A3'),/How many personal portraits/);
 const ack=await h.say('',{query:null,documentType:'personal_photo'});
 assert.match(ack,/A3.*selected size is saved/);
 assert.match(await h.say('4'),/added 4 × A3 Personal Portraits/);
 assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
}));

// DBK204M: natural availability requests and fulfilment changes at payment stage.
const organiser204M={id:'bath-organiser',name:'5 Piece Shower Caddy Bathroom Organiser Set',slug:'bath-organiser',price:1500,stockQuantity:10,variants:false};
const kitchen204M={id:'kitchen-organiser',name:'Kitchen Organiser',slug:'kitchen-organiser',price:500,stockQuantity:10,variants:false};
test('DBK204M stock enquiry strips greetings and status words, matches spelling variants',async()=>withAgent(async()=>{
 const h=harness([organiser204M,kitchen204M]);
 for(const q of ['Good morning is bathroom organizer still in stock?','is bathroom organizer still in stock?','Hello, is the bathroom organiser currently available?','Do you still have bathroom organizers?','Do you have bathroom organizer in stock right now?','Is bathroom organiser still in stock please?','Do you have bathroom organiser currently?']){
  const r=await h.say(q);assert.match(r,/Yes, we do/);assert.match(r,/Bathroom Organiser Set/);assert.doesNotMatch(r,/Kitchen Organiser/);
 }
 assert.equal(h.cart().length,0);assert.equal(h.stats().calls,0);
}));
test('DBK204M unavailable and mixed stock retain product qualifiers',async()=>withAgent(async()=>{
 const h=harness([{...organiser204M,stockQuantity:0},kitchen204M]);
 assert.match(await h.say('Good evening, is bathroom organizer still in stock?'),/No, we don’t have bathroom organizer in stock/i);
 assert.doesNotMatch(await h.say('Is red bathroom organizer still in stock?'),/Yes, we do/);
 const mixed=await h.say('Hello, are bathroom organiser and kitchen organiser still available?');
 assert.match(mixed,/bathroom organiser.*(?:out of stock|not in stock)/i);assert.match(mixed,/kitchen organiser is available/i);
 assert.equal(h.cart().length,0);
}));
const pickup204M={id:'pickup-204m',name:'Decorative Vase',slug:'pickup-204m',price:6300,stockQuantity:10,variants:false};
const deliveryOrder204M=()=>({reference:'DBKWAB0B2713',status:'quoted',amount_kes:6550,expires_at:new Date(Date.now()+600000).toISOString(),fulfillment_mode:'delivery',delivery_location:'chuka',delivery_county:'Tharaka Nithi',delivery_fee_kes:250,delivery_confirmed_at:new Date().toISOString(),payer_phone:'254711111111',cart_snapshot:[{productId:pickup204M.id,variantId:'',quantity:1,subtotalMinor:630000}]});
function deliveryHarness204M(config={}){const h=harness([pickup204M],config);h.setCart([{product_id:pickup204M.id,variant_id:'',quantity:1}]);h.setContext({location:'chuka',county:'Tharaka Nithi'});h.setOrder(deliveryOrder204M());h.setLast('Delivery confirmed for DBKWAB0B2713 to chuka, Tharaka Nithi County. Products: KES 6,300. Delivery: KES 250. Total: KES 6,550. Shall I send an M-Pesa payment prompt for KES 6,550 to your WhatsApp number?');return h;}
test('DBK204M changing delivery to pickup replaces the quote and clears the old payer',async()=>withAgent(async()=>{
 for(const q of ['will pick the order from the store','edit my delivery to pick from store','change delivery to store collection','nitachukua dukani']){
  const h=deliveryHarness204M();const r=await h.say(q);
  assert.match(r,/Collection confirmed.*Store collection is free.*Total: KES 6,300/);assert.doesNotMatch(r,/6,550/);assert.notEqual(h.order().reference,'DBKWAB0B2713');assert.equal(h.order().fulfillment_mode,'pickup');assert.equal(h.order().amount_kes,6300);assert.equal(h.order().payer_phone, null);assert.equal(h.context(),null);assert.equal(h.stats().calls,0);assert.equal(h.cart().length,1);
  assert.match(await h.say('Place order'),/Collection confirmed.*KES 6,300/);assert.equal(h.stats().calls,0);
 }
}));
test('DBK204M switch to pickup protects active payment and rejects non-instructions',async()=>withAgent(async()=>{
 const h=deliveryHarness204M();h.setOrder({...deliveryOrder204M(),status:'prompt_sent'});
 assert.match(await h.say('edit my delivery to pick from store'),/(?:payment|M-Pesa prompt).*(?:awaiting|pending|checked|confirmation)/i);assert.equal(h.order().status,'prompt_sent');assert.equal(h.context().county,'Tharaka Nithi');assert.equal(h.stats().calls,0);
 const h2=deliveryHarness204M();await h2.say('Can I pick the order from the store?');assert.equal(h2.order().fulfillment_mode,'delivery');assert.equal(h2.order().amount_kes,6550);assert.equal(h2.stats().calls,0);
 const h3=deliveryHarness204M();await h3.say('pick');assert.equal(h3.order().fulfillment_mode,'delivery');assert.equal(h3.stats().calls,0);
}));
test('DBK204M alternate payer after collection switch receives only the new amount after consent',async()=>withAgent(async()=>{
 const old=process.env.DBK178_ALTERNATE_PAYER_ENABLED;process.env.DBK178_ALTERNATE_PAYER_ENABLED='YES';
 try{const h=deliveryHarness204M();const previous='Delivery confirmed for DBKWAB0B2713 to chuka, Tharaka Nithi County. Products: KES 6,300. Delivery: KES 250. Total: KES 6,550. Shall I send an M-Pesa payment prompt for KES 6,550 to your WhatsApp number?';
 await h.say('will pick the order from the store');await h.say('Yes',undefined,{role:'assistant',text:previous});assert.equal(h.stats().calls,0);
 assert.match(await h.say('kuendelea'),/Collection confirmed.*KES 6,300/);assert.equal(h.stats().calls,0);
 assert.match(await h.say('another number'),/number you want to use/i);
 assert.match(await h.say('0712345678'),/Collection confirmed.*KES 6,300.*0712345678/);assert.equal(h.stats().calls,0);assert.match(await h.say('Yes'),/requested.*KES 6,300/);assert.equal(h.stats().calls,1);
 }finally{if(old===undefined)delete process.env.DBK178_ALTERNATE_PAYER_ENABLED;else process.env.DBK178_ALTERNATE_PAYER_ENABLED=old;}
}));
test('DBK204M failed pickup validation cannot restore superseded delivery quote',async()=>withAgent(async()=>{
 const h=deliveryHarness204M({authoritative:{catalogue:[pickup204M],stock:[{...pickup204M,stockQuantity:0}]}});
 assert.match(await h.say('will pick the order from the store'),/No payment has been requested/);assert.equal(h.order().status,'cancelled');assert.equal(h.context(),null);assert.equal(h.stats().calls,0);
 assert.doesNotMatch(await h.say('Checkout'),/6,550/);assert.equal(h.stats().calls,0);
}));

// DBK204N: occasion-aware social replies and durable locality/county resolution.
const rates204N='Mombasa = 350 Shillings\nMachakos = 200 Shillings\nKiambu = 150 Shillings\nNakuru = 300 Shillings';
test('DBK204N festive greetings preserve the pending payment and cart',async()=>withAgent(async()=>{
 const h=deliveryHarness204M();h.setOrder({...deliveryOrder204M(),status:'prompt_sent'});
 const before=JSON.stringify(h.order());
 for(const [message,answer] of [['Merry christmass',/Merry Christmas to you too/],['Heri ya krismasi',/Merry Christmas/],['Happy New Year!',/Happy New Year/],['Eid Mubarak',/Eid Mubarak/]]){
  assert.match(await h.say(message),answer);
  assert.equal(JSON.stringify(h.order()),before);assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
 }
}));
test('DBK204N combined greeting and stock enquiry remains a stock enquiry; model can choose the correct occasion',async()=>withAgent(async()=>{
 const h=harness([organiser204M],{agentPlan:t=>t==='Hope your festivities are going wonderfully'?action204B('social','','holiday'):null});
 assert.match(await h.say('Good morning is bathroom organizer still in stock?'),/Yes, we do/);
 assert.match(await h.say('Hope your festivities are going wonderfully'),/Happy holidays/);assert.equal(h.stats().calls,0);
}));
test('DBK204N bare same-name destination resolves once and survives repeated checkout',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 for(const [name,total] of [['Mombasa',370],['Machakos',220],['Nakuru',320]]){
  const h=harness([],{deliveryKnowledge:rates204N});h.setCart();await h.say('Place order');
  assert.match(await h.say(name),new RegExp('Got it 😊 Is the delivery to '+name+' town'));
  assert.equal(h.context().locationKind,'ambiguous');assert.equal(h.context().county,'');assert.equal(h.stats().calls,0);
  const answer=await h.say('Yes');assert.match(answer,new RegExp('Delivery confirmed.*'+name+'.*Total: KES '+total));
  assert.equal(h.context().locationKind,'locality');assert.equal(h.order().delivery_county,name);assert.equal(h.order().amount_kes,total);
  assert.match(await h.say('Checkout'),new RegExp('Total: KES '+total));assert.equal(h.stats().calls,0);assert.equal(h.cart().length,1);
 }
})));
test('DBK204N explicit town/city and county-qualified pairs resolve without repeated county questions',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 for(const [place,county,total] of [['Mombasa City','Mombasa',370],['Machakos Town','Machakos',220],['Nakuru, Nakuru County','Nakuru',320]]){
  const h=harness([],{deliveryKnowledge:rates204N});h.setCart();await h.say('Place order');
  assert.match(await h.say(place),new RegExp('Delivery confirmed.*'+county+'.*Total: KES '+total));assert.equal(h.context().locationKind,'locality');
  assert.equal(h.order().delivery_county,county);assert.equal(h.stats().calls,0);
 }
})));
test('DBK204N county-only answer requests just a town, accepts same-name or known area, and never charges for clarification',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 for(const [region,town,total] of [['Mombasa County','Mombasa',370],['Machakos County','Tala',220],['Mombasa County','Nyali',370]]){
  const h=harness([],{deliveryKnowledge:rates204N});h.setCart();await h.say('Place order');
  assert.match(await h.say(region),/Which town or area in .* County/);assert.equal(h.context().locationKind,'county');
  assert.match(await h.say('Checkout'),/Which town or area in .* County/);
  const r=await h.say(town);assert.match(r,new RegExp('Delivery confirmed.*'+town+'.*Total: KES '+total));assert.equal(h.stats().calls,0);
 }
})));
test('DBK204N county-only clarification after bare name allows a different area; no stale or unrelated yes can advance it',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 const h=harness([],{deliveryKnowledge:rates204N});h.setCart();await h.say('Place order');const question=await h.say('Machakos');
 await h.say('Merry Christmas');await h.say('Yes');assert.equal(h.context().county,'');assert.equal(h.stats().calls,0);
 h.setLast(question);assert.match(await h.say('No'),/Which town or area in Machakos County/);assert.match(await h.say('Tala'),/Delivery confirmed.*Tala, Machakos County.*KES 220/);assert.equal(h.stats().calls,0);
})));
test('DBK204N previous county-only carts recover and explicit locality takes precedence over a shortened model proposal',async()=>withAgent(async()=>dbk201Delivery(async()=>{
 const h=harness([],{deliveryKnowledge:rates204N,agentPlan:t=>t==='Mombasa City'?action204('delivery','','','Mombasa'):null});
 h.setCart();h.setContext({location:'Mombasa',county:'Mombasa'});
 assert.match(await h.say('Checkout'),/Which town or area in Mombasa County/);
 assert.match(await h.say('Mombasa City'),/Delivery options for Mombasa City|Delivery confirmed.*Mombasa City/);
 assert.equal(h.context().locationKind,'locality');assert.match(await h.say('Checkout'),/Total: KES 370/);
 assert.match(await h.say('Mombasa'),/Delivery (?:confirmed|options for).*Mombasa/);assert.equal(h.context().locationKind,'locality');assert.equal(h.stats().calls,0);
 const h2=harness([],{deliveryKnowledge:rates204N});h2.setCart();assert.match(await h2.say('Place order'),/county optional/);assert.match(await h2.say('I want delivery'),/Just send your town or area/);assert.match(await h2.say('Mombasa'),/Got it 😊 Is the delivery to Mombasa town/);
})));

const dbk204oNow=new Date('2026-12-29T08:50:00Z');
const dbk204oKnowledge='Monday to Saturday: 9am–6pm. Sunday: 10am–6pm. We will be closed from 30 December 2026 through 3 January 2027. We reopen on 4 January 2027.\nMain branch: Tumaini House, 2nd Floor, opposite Kencom.';
const dbk204oResponse=text=>Response.json({status:'completed',output:[{content:[{type:'output_text',text}]}]});
async function dbk204oKey(fn){const old=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='mock';try{await fn();}finally{old===undefined?delete process.env.OPENAI_API_KEY:process.env.OPENAI_API_KEY=old;}}
test('DBK204O Nairobi clock correctly resolves Tuesday, tomorrow, midnight, New Year and an explicit date',()=>{
 const b=harness().business(),c=b.businessCalendar(dbk204oNow,dbk204oNow,'will you be open tomorrow?');
 assert.equal(c.current.weekday,'Tuesday');assert.equal(c.current.localTime,'11:50');assert.deepEqual(c.requestedDate,{date:'2026-12-30',weekday:'Wednesday'});
 assert.equal(b.businessClock(new Date('2026-12-31T21:00:00Z')).date,'2027-01-01');
 assert.equal(b.businessClock(new Date('2026-12-31T21:00:00Z')).weekday,'Friday');
 assert.deepEqual(b.requestedBusinessDate('Are you open on 2 January?',dbk204oNow),{date:'2027-01-02',weekday:'Saturday'});
 assert.match(b.dateCorrectionReply('Today is Tuesday',dbk204oNow),/right.*Tuesday, 29 December 2026/i);
 assert.match(b.dateCorrectionReply('Today is Sunday',dbk204oNow),/Today is Tuesday/i);
 assert.equal(b.businessInfoIntent('do you have open shelves'),null);
 assert.equal(b.businessInfoIntent('where can I get your vases'),null);assert.equal(b.businessInfoIntent('delivery location'),null);assert.equal(b.businessInfoIntent('Mombasa'),null);
});
test('DBK204O closure overrides weekly hours for draft, published, relative and cross-year dates',async()=>dbk204oKey(async()=>{
 const config={businessKnowledge:dbk204oKnowledge,knowledgePublishedAt:dbk204oNow.toISOString(),knowledgeReply:()=>{throw Error('clear closure should not need a model');}};
 const h=harness([],config),k=h.knowledge();
 assert.match(await k.answerKnowledge('Will you be open tomorrow?',undefined,{now:dbk204oNow}),/closed tomorrow/i);
 assert.match(await k.answerKnowledge('Are you open on 2 January?',undefined,{now:dbk204oNow}),/closed on Saturday/i);
 const base=await k.getPublishedKnowledge();
 assert.match(await k.answerKnowledge('Mko open kesho?',base,{now:dbk204oNow}),/tumefunga kesho/i);
 config.businessKnowledge='We are closed from tomorrow till 4th Jan.';
 const later=new Date('2026-12-31T08:50:00Z');
 assert.match(await k.answerKnowledge('Are you open today?',undefined,{now:later}),/closed today/i);
}));
test('DBK204O preview and live knowledge send the latest policy and authoritative time; reject a wrong weekday',async()=>dbk204oKey(async()=>{
 let calls=0;
 const config={businessKnowledge:'Tuesday: 9am–6pm.',knowledgePublishedAt:dbk204oNow.toISOString(),knowledgeReply:b=>{
  calls++;const p=JSON.parse(b.input);assert.equal(p.calendar.current.weekday,'Tuesday');assert.equal(p.calendar.current.localTime,'11:50');assert.match(b.instructions,/temporary hours.*override the normal weekly hours/i);
  if(calls===1){assert.equal(p.knowledge.business,'Tuesday: 9am–6pm.');assert.equal(p.calendar.publication.date,'2026-12-29');return dbk204oResponse('Yes, we’re open today, Sunday, 10 am–6 pm.');}
  if(calls===2){assert.equal(p.knowledge.business,'Tuesday: 9am–6pm. Updated closing time: 5pm.');return dbk204oResponse('Yes, we’re open today until 5 pm.');}
  assert.equal(p.knowledge.business,'Draft only: open until 4pm.');return dbk204oResponse('Yes, until 4pm.');
 }};
 const h=harness([],config),k=h.knowledge();
 assert.equal(await k.answerKnowledge('Are you opened today?',undefined,{now:dbk204oNow}),null);
 config.businessKnowledge='Tuesday: 9am–6pm. Updated closing time: 5pm.';
 assert.match(await k.answerKnowledge('Are you open today?',undefined,{now:dbk204oNow}),/5 pm/);
 const draft={...await k.getPublishedKnowledge(),business:'Draft only: open until 4pm.'};assert.match(await k.answerKnowledge('Are you open today?',draft,{now:dbk204oNow}),/4pm/);
 config.knowledgeMissing=true;assert.equal(await k.answerKnowledge('Are you open today?',undefined,{now:dbk204oNow}),null);
}));
test('DBK204O live business questions bypass stale shortlist, social routes and an active payment without changing state',async t=>withAgent(async()=>dbk204oKey(async()=>{
 t.mock.timers.enable({apis:['Date'],now:dbk204oNow});
 const config={businessKnowledge:dbk204oKnowledge,knowledgePublishedAt:dbk204oNow.toISOString(),agentPlan:()=>action204B('social','','wellbeing'),knowledgeReply:b=>{
  const p=JSON.parse(b.input);assert.equal(p.calendar.current.weekday,'Tuesday');
  return dbk204oResponse(/location|located/i.test(p.question)?'Our shop is at Tumaini House, 2nd Floor, opposite Kencom.':'Yes, we’re open today until 6 pm.');
 }};
 const h=harness([],config);h.setCart();h.setPendingVariant('rose35',2,['white','pink']);h.setContext({location:'Mombasa',county:'Mombasa',locationKind:'locality'});h.setOrder({reference:'DBKWA1234567',status:'prompt_sent',amount_kes:20});h.setLast('We were looking at A3 Art Portraits, A3 Personal Portraits. Which would you prefer?');
 const before=structuredClone({cart:h.cart(),order:h.order(),context:h.context()});
 assert.match(await h.say('Are you opened today?'),/open today until 6 pm/);
 assert.match(await h.say('Location'),/Tumaini House/);
 assert.match(await h.say('Where is your shop located'),/Tumaini House/);
 assert.match(await h.say('Today is Tuesday'),/right.*Tuesday/i);
 assert.match(await h.say('Will you be open tomorrow?'),/closed tomorrow/i);
 assert.deepEqual({cart:h.cart(),order:h.order(),context:h.context()},before);assert.equal(h.stats().calls,0);assert.equal(h.stats().quotes,0);assert.equal(h.stats().mode,'bot');
})));
test('DBK204O OpenAI semantic business intent handles indirect phrasing and fails safely on unavailable knowledge',async()=>withAgent(async()=>dbk204oKey(async()=>{
 const config={businessKnowledge:'Main branch: Tumaini House, 2nd Floor.',agentPlan:()=>action204B('business_info'),knowledgeReply:b=>{assert.match(JSON.parse(b.input).question,/come by/i);return dbk204oResponse('You can find us at Tumaini House, 2nd Floor.');}};
 const h=harness([],config);h.setCart();assert.match(await h.say('Could I come by in person?'),/Tumaini House/);assert.equal(h.cart().length,1);
 config.knowledgeMissing=true;assert.match(await h.say('Are you open?'),/can’t confirm/);assert.equal(h.stats().calls,0);
})));

test('DBK205 active percentage changes and disable invalidate WhatsApp catalogue prices without touching cart or payment',async()=>{
 const managedCampaign={enabled:true,percent:20,startsAt:'2000-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z'};
 const config={managedCampaign};
 const liveProducts=()=>products.map(p=>({...p,retailPrice:p.price,bulkPromotion:managedCampaign.enabled?{percent:managedCampaign.percent,startsAt:managedCampaign.startsAt,endsAt:managedCampaign.endsAt}:undefined}));
 config.live=liveProducts();
 const old=process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED='YES';
 try{
  const h=harness([],config);h.setCart([{product_id:'glue',quantity:1,variant_id:''}]);
  assert.match(await h.say('Donate vace ni how much'),/Donut Vase.*KES 560/);
  assert.match(h.cache()[0].promotionEpoch,/^dbk205:20:/);
  managedCampaign.percent=30;config.live=liveProducts();
  assert.match(await h.say('Donate vace ni how much'),/Donut Vase.*KES 490/);
  managedCampaign.enabled=false;config.live=liveProducts();
  assert.match(await h.say('Donate vace ni how much'),/Donut Vase.*KES 700/);
  assert.equal(h.cache()[0].promotionEpoch,'off');assert.equal(h.cart().length,1);assert.equal(h.stats().calls,0);
 }finally{if(old===undefined)delete process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED;else process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED=old;}
});
