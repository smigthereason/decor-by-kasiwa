const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const root=path.resolve(__dirname,'..');const wa='254716000000';const product={id:'glue',name:'Big Hot Melt Glue Sticks',slug:'glue-sticks',price:20,stockQuantity:50,variants:false};
const products=[product,{id:'rose35',name:'3.5 Cm Rose Petals',slug:'rose-35',price:9,stockQuantity:72,variants:true,variantOptions:[{id:'white',label:'White',price:9,stockQuantity:40},{id:'pink',label:'Hot Pink',price:9,stockQuantity:32}]},{id:'rose55',name:'5.5 Cm Rose Petals',slug:'rose-55',price:15,stockQuantity:4,variants:false},{id:'pampas',name:'55 Cm Artificial Pampas Grass',slug:'pampas',price:50,stockQuantity:10,variants:false},{id:'vase',name:'Donut Vase',slug:'donut-vase',price:700,stockQuantity:3,variants:false,imageUrl:'https://cdn.sanity.io/images/project/production/donut.jpg'},{id:'pillow',name:'Knot Pillow',slug:'knot-pillow',price:800,stockQuantity:4,variants:false},{id:'natural',name:'Natural Pampas Grass',slug:'natural-pampas',price:50,stockQuantity:10,variants:false}];
function harness(extra=[]){const catalogue=[...products,...extra];let order=null,cartRows=[],shortlist=[],browseContext=null,viewed=null,pending=null,pendingVariant=null,deliveryContext=null,review=null,last='',mode='bot',calls=0,quotes=0,modelCalls=0;const cache=new Map();
  const db=async(parts,...v)=>{const q=parts.join('?');
    if(q.includes('SELECT mode'))return [{mode,delivery_context:deliveryContext,staff_review_reason:review}];
    if(q.includes('SET delivery_context=NULL')){deliveryContext=null;if(review==='Delivery quote')review=null;return [];}
    if(q.includes('SET delivery_context=')){deliveryContext=JSON.parse(v[0]);if(review!=='Wholesale enquiry')review=deliveryContext.method?'Delivery quote':review==='Delivery quote'?null:review;return [];}
    if(q.includes('SET staff_review_reason=NULL')){review=null;return [];}
    if(q.includes('SET staff_review_reason=')){if(review!=='Wholesale enquiry')review=v[0];return [];}
    if(q.includes('FROM public.dbk36_wa_messages')&&q.includes('SELECT message_text'))return [];
    if(q.includes('FROM public.dbk159_wa_outbound'))return last?[{message_text:last}]:[];
    if(q.includes('SELECT content'))return [{content:Object.fromEntries(['tone','business','delivery','returns','payments','products','examples','handover'].map(k=>[k,k==='delivery'?'Tharaka-Nithi = 250 Shillings\nNairobi = 150 Shillings\nMachakos = 200 Shillings':'test']))}];
    if(q.includes("SET mode='human'")){mode='human';return [];}
    if(q.includes('SELECT products_json'))return [{products_json:catalogue,synced_at:new Date().toISOString()}];
    if(q.includes('SELECT product_id,quantity,variant_id'))return cartRows;
    if(q.includes('SELECT pending_variant_product_id'))return pendingVariant?[pendingVariant]:[];
    if(q.includes('SELECT pending_purchase_product_id'))return pending?[pending]:[];
    if(q.includes('SET pending_purchase_product_id=NULL')){pending=null;return [];}
    if(q.includes('SET pending_variant_product_id=NULL')){pendingVariant=null;return q.includes('RETURNING wa_id')?[{wa_id:wa}]:[];}
    if(q.includes('SET pending_variant_product_id=')){pendingVariant={pending_variant_product_id:v[0],pending_variant_quantity:v[1],pending_variant_ids:JSON.parse(v[2])};return [];}
    if(q.includes("SET pending_purchase_stage='quantity'")){if(pending)pending.pending_purchase_stage='quantity';return [];}
    if(q.includes("SET pending_purchase_product_id=")&&q.includes("pending_purchase_stage='quantity'")){pending={pending_purchase_product_id:v[0],pending_purchase_stage:'quantity'};return [];}
    if(q.includes("SET pending_purchase_product_id=")&&q.includes("pending_purchase_stage='offer'")){pending={pending_purchase_product_id:v[0],pending_purchase_stage:'offer'};return [];}
    if(q.includes('INSERT INTO public.dbk155_wa_shortlists')){shortlist=JSON.parse(v[1]);browseContext=v[2]?JSON.parse(v[2]):null;return [];}
    if(q.includes('DELETE FROM public.dbk155_wa_shortlists')){shortlist=[];browseContext=null;pending=null;pendingVariant=null;return [];}
    if(q.includes('SELECT product_ids'))return [{product_ids:shortlist,browse_context:browseContext}];
    if(q.includes('INSERT INTO public.dbk36_wa_carts')){viewed=v[1];return [];}
    if(q.includes('UPDATE public.dbk36_wa_carts')){viewed=v[0];return [];}
    if(q.includes('SELECT last_viewed_product_id'))return [{last_viewed_product_id:viewed}];
    if(q.includes('DELETE FROM public.dbk36_wa_cart_items')){cartRows=q.includes('product_id<>')?cartRows.filter(r=>r.product_id===v[1]):q.includes('product_id=')?cartRows.filter(r=>r.product_id!==v[1]):[];return [];}
    if(q.includes('INSERT INTO public.dbk36_wa_cart_items')){const existing=cartRows.find(r=>r.product_id===v[1]);if(existing){if(existing.variant_id!==v[3])return [];existing.quantity+=v[2];return [{quantity:existing.quantity}];}cartRows.push({product_id:v[1],quantity:v[2],variant_id:v[3]});return [{quantity:v[2]}];}
    throw Error('Unexpected SQL: '+q);
  };
  const payments={productionCustomerOrder:async()=>order,cancelProductionQuote:async()=>{if(order?.status==='quoted')order=null;return false;},createProductionCheckout:async input=>{if(order&&['starting','prompt_sent','review_required'].includes(order.status))return {reference:order.reference,status:order.status,amountKes:order.amount_kes};if(order?.status==='quoted'&&Date.parse(order.expires_at)>Date.now()){if(order.amount_kes!==input.amountKes||JSON.stringify(order.cart_snapshot)!==JSON.stringify(input.cart))throw Error('ACTIVE_QUOTE_MISMATCH');return {reference:order.reference,status:'quoted',amountKes:order.amount_kes};}quotes++;order={reference:input.reference,amount_kes:input.amountKes,status:'quoted',expires_at:new Date(Date.now()+600000).toISOString(),pickup_confirmed_at:null,cart_snapshot:input.cart};return {reference:order.reference,status:'quoted',amountKes:order.amount_kes};},selectProductionPayer:async(w,ref,payer)=>{assert.equal(w,wa);assert.equal(ref,order.reference);assert.equal(order.status,'quoted');order.payer_phone=payer;return order;},suspendProductionPickup:async(w,ref)=>{assert.equal(ref,order.reference);if(order.status!=='quoted')return false;order.pickup_confirmed_at=null;order.payer_phone=null;return true;},confirmProductionPickup:async()=>{if(order?.status!=='quoted')return null;order.pickup_confirmed_at=new Date().toISOString();order.payer_phone=null;return order;},payProductionCheckout:async(w,expected)=>{assert.equal(w,wa);assert.equal(expected.reference,order.reference);assert.equal(expected.payer,order.payer_phone||wa);assert.equal(order.status,'quoted');assert.ok(order.pickup_confirmed_at);calls++;order.status='prompt_sent';return {amountKes:order.amount_kes};}};
  function load(file){if(cache.has(file))return cache.get(file);const m={exports:{}};cache.set(file,m.exports);const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);const req=id=>{if(id==='server-only')return {};if(id==='@neondatabase/serverless')return {neon:()=>db};if(id==='@/sanity/lib/catalog')return {getStoreProducts:async()=>products};if(id==='@/lib/db/dbk36-production-payments')return payments;if(id==='@/lib/shipping-server')return {getActiveDeliveryZones:async()=>[{id:'within-cbd',label:'Within CBD',fee:100,active:true},{id:'outside-cbd-matatu',label:'Outside CBD via Matatu',fee:150,active:true},{id:'long-distance-matatu',label:'Long Distance Matatu',fee:350,active:true}]};if(id==='./dbk156-shopping-ai')return {planShopping:async(text)=>{modelCalls++;return {intent:'search',query:text,option:0,message:''};},suggestDeliveryCounty:async()=>{modelCalls++;return 'Tharaka Nithi';}};if(id.startsWith('.'))return load(path.resolve(path.dirname(file),id+'.ts'));return require(id);};new Function('require','module','exports',out.outputText)(req,m,m.exports);return m.exports;}
  const {handleProductionChat}=load(path.join(root,'lib/whatsapp/dbk36-production-chat.ts'));return {answer:async(text,visual)=>{const a=await handleProductionChat(wa,text,visual);last=a.reply;return a;},say:async (text,visual)=>{const a=await handleProductionChat(wa,text,visual);last=a.reply;return a.reply;},setCart:(rows)=>{cartRows=rows||[{product_id:'glue',quantity:1,variant_id:''}];},stats:()=>({calls,quotes,modelCalls,mode}),review:()=>review,context:()=>deliveryContext,cart:()=>cartRows,setLast:v=>{last=v;},setOrder:v=>{order=v;},order:()=>order};
}
process.env.DBK36_WA_PRODUCTION_CHAT_ENABLED='YES';process.env.DBK100_WA_AI_ENABLED='YES';process.env.DBK164_PROMOTION_ENABLED='NO';

test('mixed language misspelling resolves named vase and actual price without model',async()=>{const h=harness();const r=await h.say('Donate vace ni how much');assert.match(r,/Donut Vase.*KES 700/);assert.equal(h.stats().modelCalls,0);assert.equal(h.stats().calls,0);});
test('multi-product request shows independent matches and excludes unrelated natural grass',async()=>{const h=harness();const r=await h.say('Need artificial pampas grass and the donuts vace');assert.match(r,/55 Cm Artificial Pampas Grass.*KES 50/);assert.match(r,/Donut Vase.*KES 700/);assert.doesNotMatch(r,/Natural Pampas/);assert.equal(h.stats().calls,0);});
test('partial results name the missing product instead of pretending both are found',async()=>{const h=harness();const r=await h.say('Artificial pampas grass and shell pillows');assert.match(r,/55 Cm Artificial Pampas Grass/);assert.match(r,/haven’t confirmed a match for: shell pillows/);assert.equal(h.stats().calls,0);});
test('wholesale review is flagged without an invented wholesale rate or payment',async()=>{const h=harness();await h.say('Donate vace ni how much');assert.match(await h.say('At wholesale because I want to resale'),/flagged this chat/);assert.equal(h.stats().mode,'bot');assert.equal(h.review(),'Wholesale enquiry');assert.equal(h.stats().calls,0);});
test('future tense and Kiswahili human requests are real takeovers',async()=>{for(const phrase of ['Tomorrow will talk to a human being','Naomba kuongea na mtu']){const h=harness();assert.match(await h.say(phrase),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.stats().modelCalls,0);}});
test('no exact match offers clearly labelled alternatives and website before staff',async()=>{const h=harness();assert.match(await h.say('Shell pillows'),/alternatives, not confirmed exact matches/);assert.match(await h.say('Other pillows'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);});
test('deictic message alone uses known shortlist without silently adding a product',async()=>{const h=harness();await h.say('SEARCH glue sticks');assert.match(await h.say('This'),/Do you mean Big Hot Melt/);assert.equal(h.stats().calls,0);});
test('knotted and knot terminology matches actual catalogue',async()=>{const h=harness();assert.match(await h.say('Knotted pillows'),/Knot Pillow/);assert.equal(h.stats().calls,0);});
test('delivery typo shows delivery options and no invented payment amount',async()=>{const h=harness();assert.match(await h.say('Delivary to Bungoma'),/Delivery options for Bungoma/);assert.equal(h.stats().mode,'bot');assert.equal(h.stats().calls,0);});

test('frustration about automation acknowledges it truthfully and flags review',async()=>{const h=harness();assert.match(await h.say('It seems am talking to Ai'),/automated shopping assistant.*flagged this chat/);assert.equal(h.stats().mode,'bot');assert.equal(h.review(),'Customer needs assistance');assert.equal(h.stats().calls,0);});

test('image-derived query is read-only even when caption is an explicit payment command',async()=>{const h=harness();h.setCart();await h.say('Place order');await h.say('I will collect');const r=await h.say('Send the M-PESA prompt now',{query:'cream ceramic donut vase'});assert.match(r,/may match the photo/);assert.match(r,/Donut Vase.*KES 700/);assert.equal(h.stats().calls,0);});
test('unmatched image asks one description before website and explicit human takeover',async()=>{const h=harness();const r=await h.say('Nataka hizi',{query:'unicorn statue'});assert.match(r,/describe its colour/);assert.equal(h.review(),null);assert.match(await h.say('white ceramic'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),null);assert.match(await h.say('Waulize wenye duka basi'),/handed this chat/);assert.equal(h.stats().mode,'human');assert.equal(h.stats().calls,0);});
test('photo shortlist supports natural pointer follow-up without adding a product',async()=>{const h=harness();await h.say('Nataka hizi',{query:'donut vase'});assert.match(await h.say('Hizi ziko?'),/Do you mean Donut Vase/);assert.equal(h.stats().calls,0);});

test('DBK167 exact customer named order keeps decimal dimension, quantity and option',async()=>{
 const h=harness();await h.say('SEARCH rose petals');
 const r=await h.say('Place an order for the 3.5 rose petals\nJust 1 please');
 assert.match(r,/3.5 Cm Rose Petals has options/);assert.match(r,/White.*KES 9/);assert.doesNotMatch(r,/5.5 Cm Rose/);assert.equal(h.cart().length,0);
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
 for(const phrase of ['What is the status of my payment?','Refresh payment status','Reset my payment','Clear past payments'])assert.match(await h.say(phrase),/DBKWA1234567.*awaiting confirmation/);
 assert.equal(h.review(),'Payment initiation');assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);
});
test('DBK176 clear all items keeps paid history and can proceed with a verified failed old payment',async()=>{
 const h=harness([dbk176Battery]);h.setCart(dbk176Rows());h.setOrder({reference:'DBKWA1234567',amount_kes:63,status:'failed'});
 assert.match(await h.say('Cancel all items'),/cart.*empty/);assert.equal(h.order().status,'failed');assert.match(await h.say('Payment status'),/failed.*new order/);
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
 const h=harness();h.setCart();await h.say('Place order');assert.match(await h.say('I want delivery'),/town or area and county/);assert.match(await h.say('Kikuyu, Kiambu'),/Kikuyu \(Kiambu County\)/);assert.deepEqual(h.context(),{location:'Kikuyu',county:'Kiambu'});assert.match(await h.say('I want to pay'),/delivery cost and final total/);assert.equal(h.stats().calls,0);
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
test('DBK183 absent dummy books requests description once then offers website',async()=>{const h=harness();assert.match(await h.say('Nitumie hizo dummy books'),/send it here/);assert.match(await h.say('Dummy books'),/www.decorbykasiwa.co.ke\/shop/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);assert.equal(h.stats().modelCalls,0);});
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
 assert.equal(pageIds(a).length,5);assert.match(a.reply,/not confirmed exact matches/);assert.match(a.reply,/describe its colour/);assert.match(a.reply,/Other vases/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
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
 const h=harness(vaseFixtures);assert.match(await h.say('',{query:null}),/another type of product/);const a=await h.answer('It is a vase');assert.equal(pageIds(a).length,5);assert.match(a.reply,/Other vases/);assert.equal(h.review(),null);assert.equal(h.stats().calls,0);
});
test('DBK183 v2 broad category fills the first page with matching catalogue category metadata even if the name does not contain vase',async()=>{
 const fixtures=Array.from({length:6},(_,i)=>({...vaseFixtures[i],name:'Nordic Collection '+i}));const h=harness(fixtures);const a=await h.answer('Vases');assert.equal(pageIds(a).length,5);assert.match(a.reply,/Nordic Collection/);assert.equal(h.cart().length,0);
});
test('DBK183 v2 explicit inch dimension cannot substitute a different size',async()=>{const h=harness([{...vaseFixtures[0],name:'7 Inch Vase'},{...vaseFixtures[1],name:'5 Inch Vase'}]);const a=await h.say('5 Inch Vase');assert.match(a,/5 Inch Vase/);assert.doesNotMatch(a,/7 Inch Vase/);assert.equal(h.stats().calls,0);});
