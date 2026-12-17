import 'server-only';
import {darajaFetch,getDarajaToken} from '@/lib/mpesa/dbk173-transport';
import {neon} from '@neondatabase/serverless';
import {getStoreProducts} from '@/sanity/lib/catalog';
import {whatsappQuoteCatalogue} from '@/lib/product-pricing';
import {inspectAuthoritativeQuote,CheckoutValidationError} from '@/lib/whatsapp/dbk36-stock-check-core';
import {callbackMetadata,darajaTransactionDate,queryDarajaStkStatus,
  type DarajaStkCallbackPayload} from '@/lib/whatsapp/dbk36-production-daraja';
import {commitAutomaticallyVerifiedStock} from '@/lib/db/dbk36-fulfillment';
import {parseCheckout,matchedProviderProof,PROD_REF,cleanError} from '@/lib/whatsapp/dbk36-production-core';
import {deliveryPaymentsEnabled,fulfilmentConfirmed} from '@/lib/whatsapp/dbk183k-delivery';
import {countyDeliveryFee} from '@/lib/whatsapp/dbk178-policy';
import {knownCounty} from '@/lib/whatsapp/dbk165-checkout-intent';
import {validKnowledge} from '@/lib/whatsapp/dbk155-sales-core';
import {productionBridgeEnabled} from '@/lib/whatsapp/dbk36-production-auth';

const PINNED_STORE='storeLocation.4fcbd28b74494e7da7176525e63d73f4';
const CALLBACK='https://dbk36-whatsapp-production.victor-dmaina.workers.dev/api/whatsapp/stk/callback';
const CALLBACK_ID=/^[A-Za-z0-9._:-]{6,150}$/;
function db(){
  if(!productionBridgeEnabled())throw new Error('PRODUCTION_BRIDGE_DISABLED');
  return neon(process.env.DATABASE_URL!);
}
function paymentConfig(){
  const e=process.env;
  if(e.DBK36_WA_PRODUCTION_CHECKOUT_ENABLED!=='YES'||e.DBK36_WA_STORE_LOCATION_ID!==PINNED_STORE||
    e.MPESA_ENV!=='production'||e.DBK36_WA_PRODUCTION_MPESA_CALLBACK_URL!==CALLBACK)
    throw new Error('PRODUCTION_CHECKOUT_DISABLED');
  const shortcode=e.MPESA_SHORTCODE?.trim()||'',passkey=e.MPESA_PASSKEY?.trim()||'';
  const consumer=e.MPESA_CONSUMER_KEY?.trim()||'',secret=e.MPESA_CONSUMER_SECRET?.trim()||'';
  const transactionType=e.MPESA_TRANSACTION_TYPE?.trim()||'CustomerBuyGoodsOnline';
  if(transactionType!=='CustomerBuyGoodsOnline'&&transactionType!=='CustomerPayBillOnline')throw new Error('PRODUCTION_DARAJA_CONFIGURATION_INVALID');
  if(!/^\d{5,9}$/.test(shortcode)||!passkey||!consumer||!secret)
    throw new Error('PRODUCTION_DARAJA_CONFIGURATION_MISSING');
  return {shortcode,passkey,consumer,secret,partyB:e.MPESA_PARTY_B?.trim()||shortcode,
    type:transactionType};
}
function kenyaStamp(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).formatToParts(new Date());
  const get=(name:string)=>parts.find(x=>x.type===name)?.value||'';
  return `${get('year')}${get('month')}${get('day')}${get('hour')}${get('minute')}${get('second')}`;
}
// Never log credentials, phone numbers, request bodies or provider descriptions.
function providerCode(value:unknown){
  const code=String(value??'');
  return /^\d{1,8}(?:\.\d{1,8}){0,4}$/.test(code)?code:undefined;
}
function networkFailure(error:unknown){
  const e=error as {name?:unknown;cause?:{code?:unknown}}|null;
  const name=typeof e?.name==='string'&&/^[A-Za-z]{1,40}$/.test(e.name)?e.name:'Unknown';
  const code=typeof e?.cause?.code==='string'&&/^[A-Z0-9_]{1,40}$/.test(e.cause.code)?e.cause.code:undefined;
  return {name,code};
}
function transportConfig(cfg:ReturnType<typeof paymentConfig>){return {baseUrl:'https://api.safaricom.co.ke',consumerKey:cfg.consumer,consumerSecret:cfg.secret};}
async function productionToken(reference:string,cfg:ReturnType<typeof paymentConfig>){
  try{return await getDarajaToken(transportConfig(cfg));}
  catch(error){
    console.warn('DBK168_DARAJA_AUTH_FAILED',{reference,...networkFailure(error)});
    throw new Error('DARAJA_AUTH_NOT_READY_NO_STK');
  }
}
async function initiateProdStk(phone:string,amount:number,reference:string,cfg:ReturnType<typeof paymentConfig>,token:string){
  const stamp=kenyaStamp();
  const response=await darajaFetch(transportConfig(cfg),'/mpesa/stkpush/v1/processrequest',{
    method:'POST',cache:'no-store',signal:AbortSignal.timeout(18000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({BusinessShortCode:cfg.shortcode,
      Password:Buffer.from(cfg.shortcode+cfg.passkey+stamp).toString('base64'),Timestamp:stamp,
      TransactionType:cfg.type,Amount:amount,PartyA:phone,PartyB:cfg.partyB,PhoneNumber:phone,
      CallBackURL:CALLBACK,AccountReference:reference.slice(0,12),TransactionDesc:'Decor By Kasiwa WhatsApp'}),
  });
  const output=await response.json().catch(()=>null) as {ResponseCode?:string|number;CheckoutRequestID?:string;MerchantRequestID?:string;errorCode?:string}|null;
  if(!response.ok||String(output?.ResponseCode)!=='0'||!output?.CheckoutRequestID||!output.MerchantRequestID){
    console.warn('DBK168_DARAJA_STK_UNCONFIRMED',{reference,httpStatus:response.status,providerCode:providerCode(output?.errorCode??output?.ResponseCode),json:output!==null});
    throw new Error('DARAJA_STK_REQUEST_NOT_CONFIRMED');
  }
  if(!CALLBACK_ID.test(output.CheckoutRequestID)||!CALLBACK_ID.test(output.MerchantRequestID))
    throw new Error('DARAJA_STK_RESPONSE_INVALID');
  return {checkoutId:output.CheckoutRequestID,merchantId:output.MerchantRequestID};
}
/** CHECKOUT creates a quote only. It never charges the customer. */
// Payment rates must come from the latest approved publication, never fallback prose or model output.
async function validateDeliveryRate(delivery:{feeKes:number;location:string;county:string}){
  if(!deliveryPaymentsEnabled())throw new Error('DELIVERY_PAYMENT_DISABLED');
  if(knownCounty(delivery.location+', '+delivery.county)!==delivery.county)throw new Error('DELIVERY_LOCATION_INVALID');
  const sql=db(),rows=await sql`SELECT content FROM public.dbk155_knowledge_versions ORDER BY version DESC LIMIT 1`;
  const content=rows[0]?.content;
  if(!validKnowledge(content)||countyDeliveryFee(content.delivery,delivery.county)!==delivery.feeKes)throw new Error('DELIVERY_RATE_CHANGED_NO_CHARGE');
  // Live stock and intake gates must be on before accepting delivery money.
  const gates=await sql`SELECT 1 AS ready FROM public.dbk51_stock_engine_config s JOIN public.dbk62_cutover_config c USING(singleton) JOIN public.dbk69_inventory_config i USING(singleton) JOIN public.dbk36_wa_paid_intake_config p USING(singleton) WHERE s.singleton AND s.writes_enabled AND s.seed_fingerprint IS NOT NULL AND c.enabled AND c.sanity_stock_frozen AND c.all_stock_writers_switched AND c.provider_callbacks_ready AND i.enabled AND p.enabled AND c.reconciliation_fingerprint=s.seed_fingerprint`;
  if(gates.length!==1)throw new Error('DELIVERY_SETTLEMENT_NOT_READY');
}
export async function createProductionCheckout(raw:unknown){
  const input=parseCheckout(raw);
  if(!input)throw new Error('CHECKOUT_REQUEST_INVALID');
  if(input.delivery)await validateDeliveryRate(input.delivery);
  if(process.env.DBK36_WA_STORE_LOCATION_ID!==PINNED_STORE)
    throw new Error('PRODUCTION_STORE_PIN_INVALID');
  // Never use an unchecked cart price to open a payment quote.
  const [catalogue,storeStock]=await Promise.all([getStoreProducts('ecommerce',undefined,true),getStoreProducts('pos',PINNED_STORE)]);
  const lines=input.cart.map(x=>({productId:x.productId,variantId:x.variantId,
    quantity:x.quantity,subtotal:x.subtotalMinor/100}));
  const issues=inspectAuthoritativeQuote({reference:input.reference,amountKes:input.amountKes-(input.delivery?.feeKes??0),lines},whatsappQuoteCatalogue(catalogue,lines),storeStock);
  if(issues.length){console.warn('DBK204J_CHECKOUT_VALIDATION',{stage:'quote',issues});throw new CheckoutValidationError('LIVE_STORE_PRICE_OR_STOCK_NOT_VERIFIED',issues);}
  const sql=db();
  await sql`UPDATE public.dbk36_wa_prod_payment_orders
    SET status='cancelled',last_error_code='QUOTE_EXPIRED',updated_at=now()
    WHERE wa_id=${input.waId} AND status='quoted' AND expires_at<=now()`;
  const existing=await sql`SELECT reference,status,amount_kes,cart_snapshot,fulfillment_mode,delivery_fee_kes,delivery_location,delivery_county FROM public.dbk36_wa_prod_payment_orders
    WHERE wa_id=${input.waId} AND checkout_abandoned_at IS NULL AND status IN ('quoted','starting','prompt_sent','review_required')
    ORDER BY CASE WHEN status IN ('starting','prompt_sent','review_required') THEN 0 ELSE 1 END,created_at DESC LIMIT 1`;
  if(existing.length){
    const previous=existing[0];
    if(previous.status==='quoted'){
      const canonical=(x:unknown)=>Array.isArray(x)?x.map(l=>[String(l.productId),String(l.variantId||''),Number(l.quantity),Number(l.subtotalMinor)]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))||String(a[1]).localeCompare(String(b[1]))):[];
      if((previous.fulfillment_mode??'pickup')!==(input.fulfillment??'pickup')||Number(previous.delivery_fee_kes??0)!==(input.delivery?.feeKes??0)||(previous.delivery_location??null)!==(input.delivery?.location??null)||(previous.delivery_county??null)!==(input.delivery?.county??null)||Number(previous.amount_kes)!==input.amountKes||JSON.stringify(canonical(previous.cart_snapshot))!==JSON.stringify(canonical(input.cart)))throw new Error('ACTIVE_QUOTE_MISMATCH');
    }
    return {reference:previous.reference,status:previous.status,amountKes:previous.amount_kes,existing:true};
  }
  const unresolved=await sql`SELECT reference FROM public.dbk36_wa_prod_payment_orders old
    WHERE old.wa_id=${input.waId} AND old.checkout_abandoned_at IS NOT NULL AND old.status='review_required'
    AND (SELECT jsonb_agg(jsonb_build_array(x->>'productId',coalesce(x->>'variantId',''),x->>'quantity') ORDER BY x->>'productId',coalesce(x->>'variantId',''),x->>'quantity') FROM jsonb_array_elements(old.cart_snapshot) x)
      = (SELECT jsonb_agg(jsonb_build_array(x->>'productId',coalesce(x->>'variantId',''),x->>'quantity') ORDER BY x->>'productId',coalesce(x->>'variantId',''),x->>'quantity') FROM jsonb_array_elements(${JSON.stringify(input.cart)}::jsonb) x)
    LIMIT 1`;
  if(unresolved.length)throw new Error('ABANDONED_CART_REVIEW_REQUIRED');
  const rows=await sql`INSERT INTO public.dbk36_wa_prod_payment_orders
    (reference,wa_id,amount_kes,cart_snapshot,status,fulfillment_mode,delivery_fee_kes,delivery_location,delivery_county,delivery_confirmed_at)
    VALUES(${input.reference},${input.waId},${input.amountKes},${JSON.stringify(input.cart)}::jsonb,'quoted',${input.fulfillment??'pickup'},${input.delivery?.feeKes??0},${input.delivery?.location??null},${input.delivery?.county??null},CASE WHEN ${!!input.delivery} THEN now() ELSE NULL END)
    ON CONFLICT(reference) DO NOTHING RETURNING reference`;
  if(rows.length!==1)throw new Error('QUOTE_CONFLICT_NO_PAYMENT_SENT');
  return {reference:input.reference,status:'quoted',amountKes:input.amountKes,existing:false};
}
export async function productionCustomerOrder(waId:string){
  if(!/^254(?:7|1)\d{8}$/.test(waId))throw new Error('PHONE_INVALID');
  const sql=db();
  const rows=await sql`SELECT reference,status,amount_kes,expires_at,pickup_confirmed_at,
    receipt,stock_state,cart_snapshot,payer_phone,fulfillment_mode,delivery_fee_kes,delivery_location,delivery_county,delivery_confirmed_at FROM public.dbk36_wa_prod_payment_orders
    WHERE wa_id=${waId} AND checkout_abandoned_at IS NULL ORDER BY CASE WHEN status IN ('starting','prompt_sent','review_required') THEN 0 ELSE 1 END,created_at DESC LIMIT 1`;
  return rows[0]||null;
}
export async function confirmProductionPickup(waId:string,reference:string){
  if(!/^254[17]\d{8}$/.test(waId)||!PROD_REF.test(reference))throw new Error('PICKUP_QUOTE_INVALID');
  const sql=db();
  const updated=await sql`UPDATE public.dbk36_wa_prod_payment_orders o
    SET pickup_confirmed_at=now(),payer_phone=NULL,updated_at=now() WHERE o.wa_id=${waId} AND o.reference=${reference}
    AND o.status='quoted' AND o.fulfillment_mode='pickup' AND o.expires_at>now()
    AND o.checkout_abandoned_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders active WHERE active.wa_id=o.wa_id AND active.checkout_abandoned_at IS NULL AND active.status IN ('starting','prompt_sent','review_required'))
    AND (SELECT coalesce(jsonb_agg(jsonb_build_array(c.product_id,c.variant_id,c.quantity) ORDER BY c.product_id,c.variant_id),'[]'::jsonb) FROM public.dbk36_wa_cart_items c WHERE c.wa_id=o.wa_id)
      =(SELECT jsonb_agg(jsonb_build_array(x->>'productId',x->>'variantId',(x->>'quantity')::integer) ORDER BY x->>'productId',x->>'variantId') FROM jsonb_array_elements(o.cart_snapshot) x)
    RETURNING o.reference,o.amount_kes,o.payer_phone,o.fulfillment_mode`;
  return updated[0]||null;
}
export async function suspendProductionPickup(waId:string,reference:string){
  const sql=db();
  const rows=await sql`UPDATE public.dbk36_wa_prod_payment_orders SET pickup_confirmed_at=NULL,delivery_confirmed_at=NULL,payer_phone=NULL,updated_at=now()
    WHERE reference=${reference} AND wa_id=${waId} AND status='quoted' RETURNING reference`;
  return rows.length===1;
}
export async function cancelProductionQuote(waId:string){
  const sql=db();
  const updated=await sql`UPDATE public.dbk36_wa_prod_payment_orders
    SET status='cancelled',updated_at=now() WHERE wa_id=${waId} AND status='quoted'
    RETURNING reference`;
  return updated.length>0;
}
/** Customer cancellation requests can only reconcile provider-confirmed outcomes.
 * Never release a submitted/uncertain payment from customer text alone. */
export async function reviewCustomerPayment(waId:string){
  if(!/^254(?:7|1)\d{8}$/.test(waId))throw new Error('PHONE_INVALID');
  const sql=db();
  const rows=await sql`SELECT checkout_id FROM public.dbk36_wa_prod_payment_orders
    WHERE wa_id=${waId} AND checkout_abandoned_at IS NULL AND status IN ('starting','prompt_sent','review_required') ORDER BY created_at DESC LIMIT 1`;
  if(!rows.length)return {state:'NO_ACTIVE_PAYMENT'};
  const checkoutId=rows[0]?.checkout_id;
  return typeof checkoutId==='string'&&CALLBACK_ID.test(checkoutId)?reconcileProductionCheckout(checkoutId):{state:'REVIEW_REQUIRED'};
}
/** Explicitly abandon an aged checkout, NOT its financial outcome. No provider
 * identifiers means settlement cannot be proven. Keep the immutable snapshot,
 * review_required status and audit; release only the shopping/active-order lock.
 * A recent or identifiable submission must follow normal provider reconciliation. */
export async function abandonUnidentifiedCheckout(waId:string,reference:string){
  if(!/^254[17]\d{8}$/.test(waId)||!PROD_REF.test(reference))throw new Error('ABANDON_REQUEST_INVALID');
  const sql=db();
  const rows=await sql`WITH abandoned AS (
    UPDATE public.dbk36_wa_prod_payment_orders SET checkout_abandoned_at=now()
    WHERE wa_id=${waId} AND reference=${reference} AND status='review_required'
      AND last_error_code='STK_INITIATION_OUTCOME_UNCERTAIN' AND checkout_abandoned_at IS NULL
      AND checkout_id IS NULL AND merchant_id IS NULL AND receipt IS NULL AND paid_at IS NULL
      AND updated_at<now()-interval '24 hours'
    RETURNING reference
  ), audit AS (INSERT INTO public.dbk36_wa_prod_payment_audit(reference,event_code)
    SELECT reference,'CUSTOMER_ABANDONED_UNCERTAIN_CHECKOUT' FROM abandoned RETURNING reference)
  SELECT reference FROM audit`;
  return rows.length===1;
}
export async function abandonedCustomerPayment(waId:string){
  if(!/^254[17]\d{8}$/.test(waId))return null;
  const sql=db();
  const rows=await sql`SELECT reference,amount_kes FROM public.dbk36_wa_prod_payment_orders
    WHERE wa_id=${waId} AND checkout_abandoned_at IS NOT NULL AND status='review_required'
    ORDER BY checkout_abandoned_at DESC LIMIT 1`;
  return rows[0]||null;
}
/** PAY requires independently confirmed pickup and a fresh stock/price check.
 * The DB transition to starting occurs before calling Daraja; any uncertainty
 * locks the attempt for staff reconciliation and MUST NOT initiate a second STK.
 */
export async function selectProductionPayer(waId:string,reference:string,payer:string){
  if(!/^254[17]\d{8}$/.test(payer)||!PROD_REF.test(reference))throw new Error('PAYER_INVALID');
  if(payer!==waId&&process.env.DBK178_ALTERNATE_PAYER_ENABLED!=='YES')throw new Error('ALTERNATE_PAYER_DISABLED');
  const sql=db();
  const rows=await sql`UPDATE public.dbk36_wa_prod_payment_orders SET payer_phone=${payer},updated_at=now()
    WHERE reference=${reference} AND wa_id=${waId} AND status='quoted' AND (pickup_confirmed_at IS NOT NULL OR (fulfillment_mode='delivery' AND delivery_confirmed_at IS NOT NULL AND ${deliveryPaymentsEnabled()})) AND expires_at>now()
    RETURNING reference,amount_kes,payer_phone,fulfillment_mode,delivery_fee_kes,delivery_location,delivery_county,delivery_confirmed_at`;
  if(rows.length!==1)throw new Error('PAYER_QUOTE_CHANGED');
  return rows[0];
}
export async function payProductionCheckout(waId:string,expected?:{reference:string;payer:string}){
  const cfg=paymentConfig();
  // Never take a live payment when our callback perimeter is disabled.
  const health=await fetch('https://dbk36-whatsapp-production.victor-dmaina.workers.dev/__dbk36/health',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  const readiness=health.ok?await health.json():null;
  if(readiness?.installed!==true||readiness?.callbackEnabled!==true)throw new Error('PAYMENT_CALLBACK_NOT_READY');
  const order=await productionCustomerOrder(waId);
  if(!order||order.status!=='quoted')throw new Error('NO_UNPAID_QUOTE');
  const reference=String(order.reference),amount=Number(order.amount_kes),payer=String(order.payer_phone??waId);
  if(!/^254[17]\d{8}$/.test(payer)|| (payer!==waId&&(!expected||process.env.DBK178_ALTERNATE_PAYER_ENABLED!=='YES'))||
    (expected&&(expected.reference!==reference||expected.payer!==payer)))throw new Error('PAYER_QUOTE_CHANGED');
  if(!fulfilmentConfirmed(order))throw new Error('PICKUP_CONFIRMATION_REQUIRED');
  if(new Date(String(order.expires_at)).getTime()<=Date.now())throw new Error('QUOTE_EXPIRED');
  const cart=order.cart_snapshot as Array<{productId:string;variantId:string;quantity:number;subtotalMinor:number}>;
  const delivery=order.fulfillment_mode==='delivery'?{feeKes:Number(order.delivery_fee_kes),location:String(order.delivery_location||''),county:String(order.delivery_county||'')}:undefined;
  const parsed=parseCheckout({reference,waId,amountKes:amount,cart,fulfillment:order.fulfillment_mode??'pickup',...(delivery?{delivery}:{})});
  if(!parsed)throw new Error('CHECKOUT_SNAPSHOT_INVALID');
  if(parsed.delivery)await validateDeliveryRate(parsed.delivery);
  const [catalogue,storeStock]=await Promise.all([getStoreProducts('ecommerce',undefined,true),getStoreProducts('pos',PINNED_STORE)]);
  const lines=parsed.cart.map(x=>({productId:x.productId,variantId:x.variantId,
    quantity:x.quantity,subtotal:x.subtotalMinor/100}));
  const issues=inspectAuthoritativeQuote({reference,amountKes:amount-(parsed.delivery?.feeKes??0),lines},whatsappQuoteCatalogue(catalogue,lines),storeStock);
  if(issues.length){console.warn('DBK204J_CHECKOUT_VALIDATION',{stage:'payment',issues});throw new CheckoutValidationError('LIVE_STOCK_CHANGED_NO_CHARGE',issues);}
  const sql=db();
  // OAuth is read-only: do it before claiming the irreversible STK attempt.
  // Failure here leaves the quote retryable; the STK endpoint was never called.
  const token=await productionToken(reference,cfg);
  const claims=await sql`UPDATE public.dbk36_wa_prod_payment_orders
    SET status='starting',payer_phone=${payer},updated_at=now() WHERE reference=${reference} AND wa_id=${waId}
    AND status='quoted' AND ((fulfillment_mode='pickup' AND pickup_confirmed_at IS NOT NULL) OR (fulfillment_mode='delivery' AND delivery_confirmed_at IS NOT NULL AND ${deliveryPaymentsEnabled()})) AND expires_at>now()
    AND fulfillment_mode=${parsed.fulfillment} AND delivery_fee_kes=${parsed.delivery?.feeKes??0}
    AND delivery_location IS NOT DISTINCT FROM ${parsed.delivery?.location??null} AND delivery_county IS NOT DISTINCT FROM ${parsed.delivery?.county??null}
    AND cart_snapshot=${JSON.stringify(parsed.cart)}::jsonb
    AND (SELECT coalesce(jsonb_agg(jsonb_build_array(c.product_id,c.variant_id,c.quantity) ORDER BY c.product_id,c.variant_id),'[]'::jsonb) FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId})=(SELECT jsonb_agg(jsonb_build_array(x->>'productId',x->>'variantId',(x->>'quantity')::integer) ORDER BY x->>'productId',x->>'variantId') FROM jsonb_array_elements(${JSON.stringify(parsed.cart)}::jsonb) x)
    AND coalesce(payer_phone,wa_id)=${payer} AND amount_kes=${amount}
    AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders recent
      WHERE recent.reference<>${reference} AND (coalesce(recent.payer_phone,recent.wa_id)=${payer} OR recent.wa_id=${waId})
      AND recent.status IN ('starting','prompt_sent','review_required','paid')
      AND recent.updated_at>now()-interval '60 seconds')
    RETURNING reference`;
  if(claims.length!==1)throw new Error('PAYMENT_ALREADY_IN_PROGRESS_NO_RETRY');
  let accepted:{checkoutId:string;merchantId:string}|undefined;
  try{
    const result=await initiateProdStk(payer,amount,reference,cfg,token);
    accepted=result;
    const saved=await sql`UPDATE public.dbk36_wa_prod_payment_orders
      SET checkout_id=${result.checkoutId},merchant_id=${result.merchantId},status='prompt_sent',updated_at=now()
      WHERE reference=${reference} AND status='starting' RETURNING reference`;
    if(saved.length!==1)throw new Error('STK_ACCEPTED_STORAGE_REVIEW_REQUIRED');
    return {reference,status:'STK_PROMPT_SENT',amountKes:amount};
  }catch(error){
    console.error('DBK168_STK_REVIEW',{reference,stage:accepted?'storage':'dispatch',code:cleanError(error),network:networkFailure(error),...(accepted||{})});
    try{await sql`UPDATE public.dbk36_wa_prod_payment_orders
      SET status='review_required',last_error_code='STK_INITIATION_OUTCOME_UNCERTAIN',updated_at=now()
      WHERE reference=${reference} AND status='starting'`;}catch{/* preserved as starting; no replay */}
    throw new Error('STK_OUTCOME_UNCERTAIN_NO_RETRY');
  }
}

/** Persist raw callback before acknowledging Safaricom; never trust its contents alone. */
export async function acceptProductionStkCallback(payload:DarajaStkCallbackPayload){
  if(!productionBridgeEnabled())throw new Error('PRODUCTION_BRIDGE_DISABLED');
  const callback=callbackMetadata(payload);
  if(!CALLBACK_ID.test(callback.checkoutRequestId)||!CALLBACK_ID.test(callback.merchantRequestId))
    throw new Error('CALLBACK_ID_INVALID');
  const sql=db();
  await sql`INSERT INTO public.dbk36_wa_prod_callback_inbox(checkout_id,merchant_id,payload)
    VALUES(${callback.checkoutRequestId},${callback.merchantRequestId},${JSON.stringify(payload)}::jsonb)
    ON CONFLICT(checkout_id) DO UPDATE SET payload=EXCLUDED.payload,merchant_id=EXCLUDED.merchant_id
      WHERE public.dbk36_wa_prod_callback_inbox.query_confirmed_at IS NULL`;
  // Response can be acknowledged now that evidence is durable; provider query may lag.
  try{await reconcileProductionCheckout(callback.checkoutRequestId);}
  catch{console.error('[DBK36 PROD] Settlement awaiting independent provider query');}
  return {accepted:true};
}
export async function reconcileProductionCheckout(checkoutId:string){
  if(!CALLBACK_ID.test(checkoutId))throw new Error('CHECKOUT_ID_INVALID');
  const sql=db();
  const row=await sql`SELECT * FROM public.dbk36_wa_prod_payment_orders WHERE checkout_id=${checkoutId} LIMIT 1`;
  if(row.length!==1)return {state:'ORDER_NOT_YET_LINKED'};
  const order=row[0] as unknown as {reference:string;wa_id:string;payer_phone?:string|null;amount_kes:number;
    checkout_id:string;merchant_id:string;status:string;stock_state:string};
  if(order.status==='paid'){
    await safePaymentNotice(order.reference);
    if(order.stock_state==='PENDING')await safeAutoStock(order.reference,sql);
    return {state:'ALREADY_PAID'};
  }
  if(order.status!=='prompt_sent'&&order.status!=='review_required')return {state:'UNSETTLEABLE'};
  const seen=await sql`SELECT merchant_id,payload FROM public.dbk36_wa_prod_callback_inbox WHERE checkout_id=${checkoutId}`;
  if(seen.length!==1)return {state:'CALLBACK_PENDING'};
  const cb=callbackMetadata(seen[0].payload as DarajaStkCallbackPayload);
  if(cb.checkoutRequestId!==checkoutId||cb.merchantRequestId!==order.merchant_id||
    seen[0].merchant_id!==order.merchant_id)return {state:'CALLBACK_MISMATCH'};
  if(process.env.MPESA_ENV!=='production')throw new Error('PRODUCTION_DARAJA_REQUIRED');
  const provider=await queryDarajaStkStatus(checkoutId);
  if(!matchedProviderProof(order,cb,provider)){
    if(Number.isInteger(cb.resultCode)&&cb.resultCode>0&&Number(provider.ResultCode)===cb.resultCode&&
       provider.CheckoutRequestID===checkoutId&&(!provider.MerchantRequestID||provider.MerchantRequestID===order.merchant_id)){
      const changed=await sql`UPDATE public.dbk36_wa_prod_payment_orders
        SET status='failed',last_error_code='DARAJA_DECLINED',updated_at=now()
        WHERE reference=${order.reference} AND status IN ('prompt_sent','review_required') AND checkout_id=${checkoutId} AND merchant_id=${order.merchant_id} RETURNING reference`;
      if(changed.length===1){
        // A provider-confirmed unpaid attempt is terminal, not a support blocker.
        // Do not clear unrelated support or another genuinely unresolved payment.
        try{await sql`UPDATE public.dbk36_wa_conversations c SET staff_review_reason=NULL,updated_at=now()
          WHERE c.wa_id=${order.wa_id} AND c.staff_review_reason='Payment initiation'
          AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders p
            WHERE p.wa_id=c.wa_id AND p.status IN ('starting','prompt_sent','review_required'))`;}
        catch{console.warn('DBK183I_PAYMENT_REVIEW_CLEAR_FAILED',order.reference);}
      }
      return {state:changed.length===1?'PROVIDER_DECLINED':'STATE_CHANGED'};
    }
    return {state:'PROVIDER_CONFIRMATION_PENDING'};
  }
  const providerTime=darajaTransactionDate(cb.transactionDate);
  if(!providerTime)throw new Error('DARAJA_TRANSACTION_DATE_INVALID');
  // Provider query MUST succeed before recording a receipt, creating an intake,
  // or invoking one-time stock mutation. SQL finalization is atomic.
  await sql`UPDATE public.dbk36_wa_prod_callback_inbox SET query_confirmed_at=now()
    WHERE checkout_id=${checkoutId} AND merchant_id=${order.merchant_id}`;
  // matchedProviderProof verifies the persisted payer, not the WhatsApp owner.
  // The existing settlement function receives the owner to preserve intake,
  // fulfilment and sales identity; never pass the alternate payer as wa_id.
  const settled=await sql`SELECT public.dbk36_wa_prod_finalize_paid(${order.reference},${checkoutId},
    ${order.merchant_id},${cb.receiptNumber!},${order.wa_id},${order.amount_kes},
    ${providerTime}::timestamptz) AS value`;
  const result=settled[0]?.value as {state?:string}|undefined;
  if(result?.state!=='paid')throw new Error('NEON_PRODUCTION_SETTLEMENT_UNCONFIRMED');
  await safePaymentNotice(order.reference);
  await safeAutoStock(order.reference,sql);
  return {state:'PAID',reference:order.reference};
}
async function safePaymentNotice(reference:string){
  try{const {notifyVerifiedPayment}=await import('@/lib/whatsapp/dbk160-payment-notices');await notifyVerifiedPayment(reference);}
  catch{console.warn('DBK160_PAYMENT_NOTICE_REVIEW',reference);}
}
async function safeAutoStock(reference:string,sql:ReturnType<typeof db>){
  if(process.env.DBK36_WA_AUTO_STOCK_ENABLED!=='YES')return;
  try{
    const result=await commitAutomaticallyVerifiedStock(reference) as {stockState?:string};
    if(result.stockState==='COMMITTED'){
      await sql`UPDATE public.dbk36_wa_prod_payment_orders SET stock_state='COMMITTED',
        updated_at=now() WHERE reference=${reference} AND stock_state<>'COMMITTED'`;
      // Register verified, stock-committed orders with the existing workflow.
      // A workflow failure must never change payment or stock state.
      if(process.env.DBK136_WA_UNIFIED_WORKFLOW==='YES'){
        try{const {dbk136SyncWhatsappJobs}=await import('./dbk136-whatsapp-workflow');await dbk136SyncWhatsappJobs();}
        catch{console.warn('DBK172_WORKFLOW_SYNC_REVIEW',{reference});}
      }
    } else if(result.stockState!=='AUTO_GATE_OFF'){
      await sql`UPDATE public.dbk36_wa_prod_payment_orders
        SET stock_state='REVIEW_REQUIRED',last_error_code='STOCK_CLAIM_NOT_COMMITTED',updated_at=now()
        WHERE reference=${reference} AND stock_state='PENDING'`;
    }
  }catch(error){
    const code=cleanError(error);
    console.error('[DBK36 PROD] Stock requires review:',code);
    await sql`UPDATE public.dbk36_wa_prod_payment_orders
      SET stock_state='REVIEW_REQUIRED',last_error_code=${code},updated_at=now()
      WHERE reference=${reference} AND stock_state='PENDING'`;
  }
}
export async function recoverProductionPayments(){
  const sql=db();
  const rows=await sql`SELECT o.checkout_id FROM public.dbk36_wa_prod_payment_orders o
    WHERE o.checkout_id IS NOT NULL AND ((o.status IN ('prompt_sent','review_required') AND EXISTS(
      SELECT 1 FROM public.dbk36_wa_prod_callback_inbox c WHERE c.checkout_id=o.checkout_id AND c.merchant_id=o.merchant_id)) OR
      (o.status='paid' AND o.stock_state='PENDING')) ORDER BY o.updated_at ASC LIMIT 8`;
  const outcomes=[];
  // Prioritize durable payment notices even when older reconciliation work is queued.
  try{const {recoverVerifiedPaymentNotices}=await import('@/lib/whatsapp/dbk160-payment-notices');await recoverVerifiedPaymentNotices();}catch{console.warn('DBK160_PAYMENT_NOTICE_RECOVERY_REVIEW');}
  for(const x of rows){
    try{outcomes.push(await reconcileProductionCheckout(String(x.checkout_id)));}
    catch{outcomes.push({state:'REVIEW_RETRY_LATER'});}
  }
  return {checked:rows.length,outcomes};
}
