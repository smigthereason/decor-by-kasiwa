import {multiReference,readMultiDraft,makeMultiDraft,multiQuantity,ttl} from './dbk200-multi-selection';
import {productPhotos,variantPhotos,resolvePhotoProduct,resolvePhotoVariant,visualIdentity,rankVisualCandidates} from './dbk198b-visual-shopping';
import {scopedVariantChoice,currentShoppingDialogue,unavailableVariantAllocation} from './dbk198-variant-context';
import 'server-only';
import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import {getStoreProducts,type CatalogueReadContext} from '@/sanity/lib/catalog';
import {getPromotionCacheKey,getConfiguredBulkPromotion,effectivePromotionEpoch} from '../dbk205-promotion-server';
import {agentEnabled,planSalesAction,agentVariantChoice,observedLocation,quotedCatalogueProduct,naturalPromptAssent,paymentAcknowledgement,promptReceived,clearInstruction,asksPromotion,trustedProductSlug,socialCategory,socialCategories,unresolvedLocationCorrection,type AgentPlan} from './dbk204-sales-agent';
import {whatsappPromotionPrice,getWholesaleTier,whatsappQuantityUnitPrice,wholesaleProductQuantities,type PriceableProduct} from '../product-pricing';
import {createProductionCheckout,payProductionCheckout,productionCustomerOrder,
  confirmProductionPickup,cancelProductionQuote,reviewCustomerPayment,abandonUnidentifiedCheckout,abandonedCustomerPayment,selectProductionPayer,suspendProductionPickup} from '@/lib/db/dbk36-production-payments';
import {cleanError} from './dbk36-production-core';
import {CheckoutValidationError} from './dbk36-stock-check-core';
import {explicitPaperSizes,relevantProducts,exactCatalogueIdentity,stockCatalogueMatches,catalogueSku,shoppingBudget,budgetProducts,productImage,naturalCommand,contextualRequest,resolveShoppingProduct,selectVariant,purchaseFollowup,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
import {aiMessageBlocked} from './dbk202-ai-budget';
import {planShopping,suggestDeliveryCounty} from './dbk156-shopping-ai';
import {checkoutIntent,paymentPromptRepair,deliveryAssent,deliveryRejection,countyFromDeliveryQuestion,deliveryEnquiry,wantsCheckout,wantsSelectedPurchase,paymentAssent,deliveryLocation,knownCounty,namedCountyLocation,specificDeliveryLocation,counties,DELIVERY_QUESTION} from './dbk165-checkout-intent';
import {getPublishedKnowledge,answerKnowledge} from './dbk155-knowledge';
import {businessInfoIntent} from './dbk204o-business-information';
import {countyDeliveryFee,payerNumber,alternatePayerRequest,PAYER_INPUT,displayPayer,deliveryTiming,asksProductionTiming,productionTimingReply} from './dbk178-policy';
import {namedOrderRequest,namedOrderCandidates,parseDeliveryContext,deliveryMethod,CHECKOUT_CONTEXT_MS} from './dbk167-order-context';
import {cartIntent,cartTarget,cartRemovalPositions,CART_CHOICE,paymentStatusIntent,glueSearchPage} from './dbk176-cart-intent';
import {compareCataloguePhotos,type VisualLookup,type QuotedText} from './dbk166-inbound-media';
import {wantsHuman,referencedProductInquiry,stockInquiryTarget,multipleStockTarget,shoppingGroups,stockAlternativeTarget,awaitingCustomerPhoto,frustratedAutomation,wholesaleEnquiry,pointerOnly,NO_MATCH,previousMiss,cleanProductQuery,groupedMatches,visualCatalogueMatches,websiteRequest,wholesaleGroupRequest,reviewFollowup,browseCategory,browseCandidates,browseInStock,parseBrowseContext,moreProducts,browseFollowup,colourRequest,browseSearchText,browseWebsite,discoveryCandidates,sharedProductLink,linkAvailabilityFollowup,productOptionsRequest,productSizeRequest,productCustomizationRequest,explicitProductChoice,approvedSearchAlias,type BrowseContext} from './dbk166-sales-recovery';

import {CART_MENU,REMOVE_MENU,customerAlias,cartMenuSelection,supportReference,existingOrderIntent,supportFollowup,personalHelp} from './dbk183h-customer-intent';
import {deliveryPaymentsEnabled,fulfilmentConfirmed,type FulfilmentOrder} from './dbk183k-delivery';
import {quantityEdits} from './dbk183k-cart-quantity';
import {searchPublicStorefront} from './dbk183g-catalogue-tools';
import {getLearnedGuidance} from './dbk195-learning-guidance';
import {contextLearningForPilot,safeLearningQuestion} from './dbk197-context-learning';
import {dynamicLearningEnabled} from './dbk199-inbox-learning';
import {explicitQuantityRequest,colourOptions,matchesColour,broadFlowerEnquiry,unidentifiedSocialProduct,referencedQuantityPrice,chosenNaturalDesign} from './dbk195-natural-request';

/** Native production-Neon WhatsApp chat. It deliberately does NOT import
 * staging browse-flow, cart-store, processor, or staging database helpers. */
export type SaleItem=SalesProduct;
const phone=/^254(?:7|1)\d{8}$/;
const bsuid=/^[A-Z]{2}\.[0-9]{6,32}$/;
const money=(n:number)=>`KES ${n.toLocaleString('en-KE',{maximumFractionDigits:2})}`;
const safe=(s:string)=>s.replace(/[\r\n*`]/g,' ').trim().slice(0,90);
type Answer={reply:string;handover?:boolean;images?:Array<{url:string;caption:string}>};
const reply=(text:string):Answer=>({reply:text});
const sql=()=>neon(process.env.DATABASE_URL!);
function catalogueReferenceIds(value:unknown):string[]{return Array.isArray(value)?[...new Set(value.filter((v):v is string=>typeof v==='string'&&v.length>0&&v.length<=180))].slice(0,50):[];}
export function catalogueItem(raw:unknown):SaleItem|null{
  if(!raw||typeof raw!=='object')return null;
  const r=raw as Record<string,unknown>;
  const id=String(r.id||r._id||''),name=String(r.name||r.title||''),slug=String(r.slug||'');
  const price=whatsappPromotionPrice(r as PriceableProduct),stock=r.stockQuantity===null||r.stockQuantity===undefined?null:Number(r.stockQuantity);
  if(!id||id.length>180||!name||name.length>130||!slug||!Number.isFinite(price)||price<=0||
    !Number.isSafeInteger(Math.round(price*100))||Math.abs(Math.round(price*100)-price*100)>0.000001||
    r.available===false||r.ecommerceEnabled===false)return null;
  const rawOptions=Array.isArray(r.variants)?r.variants:Array.isArray(r.variantOptions)?r.variantOptions:[];
  const variantOptions:SalesVariant[]=rawOptions.flatMap(value=>{
    if(!value||typeof value!=='object')return [];
    const v=value as Record<string,unknown>;
    const vid=typeof v.id==='string'?v.id:'';
    const label=String(v.label||[v.title,v.colour,v.size].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(' / ')).trim();
    const vp=whatsappPromotionPrice(r as PriceableProduct,v.price==null?undefined:Number(v.price)),vs=v.stockQuantity;
    if(!vid||vid.length>180||!label||label.length>130||!Number.isSafeInteger(Math.round(vp*100))||vp<=0||Math.abs(Math.round(vp*100)-vp*100)>0.000001)return [];
    return [{id:vid,label,price:vp,stockQuantity:typeof vs==='number'&&Number.isSafeInteger(vs)&&vs>=0?vs:null,imageUrl:productImage(v,process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,process.env.NEXT_PUBLIC_SANITY_DATASET)}];
  });
  const tier=getWholesaleTier({...r,slug} as PriceableProduct);
  return {id,name,slug,...(tier||{}),sku:typeof r.sku==='string'?r.sku:undefined,price,variantOptions,stockQuantity:stock!==null&&Number.isSafeInteger(stock)&&stock>=0?stock:null,
    variants:r.variants===true||rawOptions.length>0,
    description:typeof r.description==='string'?r.description.slice(0,1200):undefined,
    dimensions:typeof r.dimensions==='string'&&!/available on request/i.test(r.dimensions)?r.dimensions.trim().slice(0,250):undefined,
    category:typeof r.category==='string'?r.category.slice(0,120):undefined,
    searchTags:[...(Array.isArray(r.searchTags)?r.searchTags:Array.isArray(r.categories)?r.categories:[]),r.categoryParent,...(Array.isArray(r.materials)?r.materials:[]),...(Array.isArray(r.colours)?r.colours:[]),typeof r.dimensions==='string'&&!/available on request/i.test(r.dimensions)?r.dimensions:undefined].flatMap(v=>{const label=typeof v==='string'?v:v&&typeof v==='object'?String((v as Record<string,unknown>).label||(v as Record<string,unknown>).title||''):'';return label?[label.slice(0,120)]:[];}).filter((label,i,a)=>a.indexOf(label)===i).slice(0,20),
    pairingIds:catalogueReferenceIds(r.pairingIds),merchandisedSampleIds:catalogueReferenceIds(r.merchandisedSampleIds),
    imageUrl:productImage(r,process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,process.env.NEXT_PUBLIC_SANITY_DATASET)};
}
export async function refreshProductionCatalogue(){
  if(process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED!=='YES')throw new Error('CATALOGUE_GATE_OFF');
  const epoch=await getPromotionCacheKey();
  // The cart must advertise stock from the same fulfilment store that validates payment.
  const storeId=process.env.DBK36_WA_STORE_LOCATION_ID;
  const snapshot:CatalogueReadContext={};
  const source=await getStoreProducts('ecommerce',undefined,true,snapshot);
  const stock=storeId?await getStoreProducts('pos',storeId,false,snapshot):null;
  const byStock=new Map((stock||[]).map(p=>[p.id,p]));
  if(stock&&(!stock.length||!source.length))throw new Error('EMPTY_STOCK_SOURCE_KEEP_CURRENT_CACHE');
  const scoped=stock?source.map(p=>{const local=byStock.get(p.id);return {...p,
    stockQuantity:local&&local.available!==false?local.stockQuantity??null:local?0:null,
    variants:p.variants?.map(v=>({...v,stockQuantity:local&&local.available!==false?local.variants?.find(x=>x.id===v.id)?.stockQuantity??null:local?0:null}))};}):source;
  if(!Array.isArray(source)||!source.length)throw new Error('EMPTY_SOURCE_KEEP_CURRENT_CACHE');
  const products:SaleItem[]=scoped.map(catalogueItem).filter((p):p is SaleItem=>p!==null);
  if(!products.length||products.length>20000)throw new Error('CATALOGUE_INVALID_KEEP_CURRENT_CACHE');
  const seen=new Set<string>();
  if(products.some(p=>{if(seen.has(p.id))return true;seen.add(p.id);return false}))
    throw new Error('CATALOGUE_DUPLICATE_IDS');
  if(epoch!==await getPromotionCacheKey())throw new Error('PROMOTION_BOUNDARY_RETRY');
  const db=sql();
  // Heartbeat freshness is required by catalogue(); retain identical JSONB rather
  // than replacing a potentially large payload on every scheduled refresh.
  const result=await db`INSERT INTO public.dbk36_wa_catalogue_cache AS current_cache(cache_key,products_json,synced_at)
    VALUES('ecommerce',${JSON.stringify(products.map(p=>({...p,promotionEpoch:epoch})))}::jsonb,now())
    ON CONFLICT(cache_key) DO UPDATE SET products_json=CASE
      WHEN current_cache.products_json IS DISTINCT FROM excluded.products_json THEN excluded.products_json
      ELSE current_cache.products_json END,synced_at=excluded.synced_at
    RETURNING synced_at`;
  console.info('DBK156_CATALOGUE_REFRESH',{count:products.length,withImages:products.filter(p=>p.imageUrl).length});
  console.info('DBK204J_MERCHANDISING_REFRESH',{configuredProducts:products.filter(p=>p.pairingIds?.length||p.merchandisedSampleIds?.length).length,configuredReferences:products.reduce((n,p)=>n+new Set([...(p.pairingIds||[]),...(p.merchandisedSampleIds||[])]).size,0)});
  console.info('DBK177_GLUE_REFRESH',{source:source.filter(p=>/glue\s*sticks?/i.test(p.name)).length, cached:products.filter(p=>/glue\s*sticks?/i.test(p.name)).length, available:relevantProducts('glue sticks',products,products.length).length});
  return {count:products.length,syncedAt:String(result[0]?.synced_at),mainNeon:true};
}
let recoveryRefresh:Promise<unknown>|null=null;
let lastRecoveryAttempt=0;
async function refreshForDiscovery(){
  if(recoveryRefresh)return recoveryRefresh;
  if(Date.now()-lastRecoveryAttempt<60000)return;
  lastRecoveryAttempt=Date.now();
  recoveryRefresh=refreshProductionCatalogue().finally(()=>{recoveryRefresh=null;});
  return recoveryRefresh;
}
async function catalogue():Promise<{products:SaleItem[];fresh:boolean}>{
  const db=sql();const read=()=>db`SELECT products_json,synced_at FROM public.dbk36_wa_catalogue_cache
    WHERE cache_key='ecommerce' LIMIT 1`;
  let row=(await read())[0];
  if(!row||!Array.isArray(row.products_json))return {products:[],fresh:false};
  const matches=(value:unknown,epoch:string)=>Array.isArray(value)&&value.length>0&&value.every(p=>p&&typeof p==='object'&&(p.promotionEpoch??'off')===epoch);
  try{
    if(!matches(row.products_json,await getPromotionCacheKey())){
      await refreshProductionCatalogue();row=(await read())[0];
      if(!row||!matches(row.products_json,await getPromotionCacheKey()))return {products:[],fresh:false};
    }
  }catch{console.warn('DBK164_PROMOTION_CACHE_REFRESH_REQUIRED');return {products:[],fresh:false};}
  const age=Date.now()-new Date(String(row.synced_at)).getTime();
  const products=(row.products_json as unknown[]).map(catalogueItem).filter((p):p is SaleItem=>p!==null);
  return {products, fresh:Number.isFinite(age)&&age>=0&&age<=60*60*1000&&products.length>0};
}
async function variantOptions(item:SaleItem):Promise<SalesVariant[]>{
  if(item.variantOptions?.length)return item.variantOptions;
  // Existing cache snapshots only store a boolean. Resolve once when needed, until next scheduled refresh.
  const live=(await getStoreProducts('ecommerce',undefined,true)).find(p=>p.id===item.id);
  const storeId=process.env.DBK36_WA_STORE_LOCATION_ID;
  if(!live||!storeId)return catalogueItem(live)?.variantOptions||[];
  const local=(await getStoreProducts('pos',storeId)).find(p=>p.id===item.id);
  return catalogueItem({...live,variants:live.variants?.map(v=>({...v,stockQuantity:local&&local.available!==false?local.variants?.find(x=>x.id===v.id)?.stockQuantity??null:local?0:null}))})?.variantOptions||[];
}
async function cart(waId:string,products:SaleItem[]){
  const db=sql();const rows=await db`SELECT product_id,quantity,variant_id FROM public.dbk36_wa_cart_items WHERE wa_id=${waId}
    ORDER BY created_at ASC,product_id ASC,variant_id ASC LIMIT 13`;
  const byId=new Map(products.map(p=>[p.id,p]));const lines: Array<{item:SaleItem;variantId:string;label:string;quantity:number;subtotalMinor:number;sellingPrice:number}>=[];
  let invalid=rows.length>12?1:0;
  const entries=rows.slice(0,12).map(r=>{const p=byId.get(String(r.product_id)),v=p?.variantOptions?.find(x=>x.id===r.variant_id);return {productId:String(r.product_id),variantId:String(r.variant_id||''),quantity:Number(r.quantity),needsOption:!!p?.variants&&!r.variant_id,label:p?safe(p.name)+(v?' ('+safe(v.label)+')':r.variant_id?' (option unavailable)':''):'Unavailable catalogue item'};});
  for(const r of rows.slice(0,12)){const p=byId.get(String(r.product_id)),quantity=Number(r.quantity);
    if(!p||!Number.isSafeInteger(quantity)||quantity<1||quantity>20){invalid++;continue;}
    const vid=String(r.variant_id||'');
    const v=vid&&p.variants?(await variantOptions(p)).find(x=>x.id===vid):undefined;
    if((p.variants&&!v)||(!p.variants&&vid)){invalid++;continue;}
    const stock=v?v.stockQuantity:p.stockQuantity,price=v?v.price:p.price;
    if(stock===null||stock<quantity||!Number.isSafeInteger(Math.round(price*100))){invalid++;continue;}
    lines.push({item:p,variantId:vid,label:v?`${safe(p.name)} (${safe(v.label)})`:safe(p.name),quantity,subtotalMinor:Math.round(price*100)*quantity,sellingPrice:price});
  }
  const totals=wholesaleProductQuantities(lines.map(l=>({productId:l.item.id,quantity:l.quantity})));
  for(const l of lines)l.subtotalMinor=Math.round(whatsappQuantityUnitPrice(l.item,totals.get(l.item.id)??l.quantity,l.sellingPrice)*100)*l.quantity;
  return {lines,entries,invalid,totalMinor:lines.reduce((s,x)=>s+x.subtotalMinor,0)};
}
function cartSummary(c:Awaited<ReturnType<typeof cart>>){return 'Current cart:\n'+c.entries.map((e,i)=>{const line=c.lines.find(l=>l.item.id===e.productId&&l.variantId===e.variantId);return `${i+1}. ${line?.label??e.label} × ${e.quantity} — ${line?money(line.subtotalMinor/100):e.needsOption?'needs colour/option selection':'needs stock/price check'}`;}).join('\n')+(c.invalid?'\nTotal requires current stock and price confirmation. Some items need a stock or price check before checkout.':`\nCart total: ${money(c.totalMinor/100)}`);}
function checkoutCartBlocker(c:Awaited<ReturnType<typeof cart>>,products:SaleItem[],deliverySaved=false){
  const missing=c.entries.flatMap((e,i)=>!e.variantId&&products.some(p=>p.id===e.productId&&p.variants)?[{e,i}]:[]);
  const instruction=missing.length?missing.map(({e,i})=>{
    const selected=c.entries.filter(x=>x.productId===e.productId&&x.variantId);
    return `Item ${i+1}: ${e.quantity} × ${e.label} needs a colour or option.${selected.length?' You also have selected options of this product in your cart. If the unselected line is a duplicate, say “remove item '+(i+1)+'”.':' Tell me the quantity, colour and product name, or say “remove item '+(i+1)+'”.'}`;
  }).join('\n'):'Please change the quantity or remove any line marked as needing a stock/price check.';
  return instruction+'\n'+(deliverySaved?'Your delivery destination is saved. ':'')+'No payment has been requested.\n\n'+cartSummary(c)+'\n\n'+CART_MENU;
}
function pairingSuggestion(item:SaleItem,cartIds:string[],products:SaleItem[]){
  const configured=[...new Set([...(item.pairingIds||[]),...(item.merchandisedSampleIds||[])])];
  if(configured.length){
    const matches=configured.flatMap(id=>{
      const p=products.find(p=>p.id===id);
      if(!p||p.id===item.id||cartIds.includes(p.id))return [];
      const prices=p.variants?(p.variantOptions||[]).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).map(v=>v.price):p.stockQuantity!==null&&p.stockQuantity>0?[p.price]:[];
      return prices.length?[{p,price:Math.min(...prices),variable:new Set(prices).size>1}]:[];
    });
    const shown=matches.slice(0,5);
    console.info('DBK204J_MERCHANDISING',{productId:item.id,configured:configured.length,eligible:matches.length,shown:shown.length});
    const label=({p,price,variable}:typeof matches[number])=>`${safe(p.name)} (${variable?'from ':''}${money(price)}${p.variants?', options available':''}). https://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`;
    if(shown.length===1)return `\nYou might also like ${label(shown[0])}`;
    return shown.length?`\n\n${matches.length>shown.length?'Here are some products':'These products'} that pair well with ${safe(item.name)}:\n`+shown.map(m=>'• '+label(m)).join('\n'):'';
  }
  console.info('DBK204J_MERCHANDISING',{productId:item.id,configured:0,eligible:0,shown:0});
  const name=item.name.toLowerCase();
  const complementary=/\bvases?\b/.test(name)?/\b(?:artificial flowers?|artificial pampas|flower bunches)\b/i:/\b(?:artificial flowers?|artificial pampas|flower bunches)\b/.test(name)?/\bvases?\b/i:null;
  if(!complementary)return '';
  const match=products.find(p=>p.id!==item.id&&!cartIds.includes(p.id)&&complementary.test(p.name)&&browseInStock(p)&&!p.variants&&p.stockQuantity!==null&&p.stockQuantity>0);
  return match?`\nIf you’re styling these together, ${safe(match.name)} (${money(match.price)}) could pair nicely. https://decorbykasiwa.co.ke/shop/${encodeURIComponent(match.slug)}`:'';
}
export async function handleProductionChat(waId:string,rawText:string,visual?:VisualLookup,quoted?:QuotedText):Promise<Answer>{
  const bsuidOnly=bsuid.test(waId);
  if(process.env.DBK36_WA_PRODUCTION_CHAT_ENABLED!=='YES'||!(phone.test(waId)||bsuidOnly))
    throw new Error('PRODUCTION_CHAT_GATE_OFF');
  const db=sql();
  const contextualPilot=contextLearningForPilot(waId)&&process.env.DBK100_WA_AI_ENABLED==='YES';
  const dynamicPilot=contextualPilot&&dynamicLearningEnabled();
  const agent=agentEnabled(contextualPilot);
  const originalText=rawText.trim().slice(0,agent?1600:500);
  let agentPlan:AgentPlan|null=null;
  // Literal allocations must not be redirected by a conflicting planner action.
  let directVariantLiteral=false;
  const literalStockTarget=agent&&!visual&&!quoted?(multipleStockTarget(originalText)||stockInquiryTarget(originalText)):null;
  let text=visual&&!visual.imageUrl?originalText:customerAlias(originalText);
  let menuAction:string|null=null;
  // Menu numbers are meaningful only after the most recent accepted server menu.
  if(!visual&&(/^(?:menu\s+|option\s+)?\d{1,2}[.!]?$/i.test(text)||/^\d{1,2}(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|na)\s+|\s*&\s*)\d{1,2})+[.!]?$/i.test(text)||/^add to cart[.!]?$/i.test(text))){
    try{const rows=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`;
      const last=String(rows[0]?.message_text||'');menuAction=cartMenuSelection(text,last);
      if(menuAction&&quoted&&(quoted.role!=='assistant'||quoted.text!==last))return reply('Please choose from the latest cart menu, or tell me what you would like to do. Nothing has changed.');
      if(menuAction)text=menuAction;}catch{/* Retain existing selection semantics. */}
  }
  let requestedEdits=visual?null:quantityEdits(text);
  let confirmedCartEdit:{label:string;oldQuantity:number;quantity:number}|null=null;
  const combinedDeliveryPayment=!visual&&/^(?:(?:i (?:want|need|would like) to|let me) )?pay (?:for )?(?:(?:my |the )?order and (?:the )?delivery|(?:the )?delivery and (?:my |the )?order|everything including delivery)(?: please)?[.!]?$/i.test(text)||!visual&&/^(?:nataka |naomba )?kulipia (?:order|oda) na delivery[.!]?$/i.test(text);
  const pastedQuote=!visual&&/^Your order total is KES [\d,.]+ \(DBKWA[A-Z0-9]{7}\)\./i.test(text);
  const checkoutWords=!visual&&(menuAction==='place my order'||menuAction==='checkout'||/^(?:malipo|payment|kulipa)[.!]?$/i.test(text)||pastedQuote||combinedDeliveryPayment||wantsCheckout(text)||/^(?:the one|items?|products?|everything) (?:on|in) my cart[.!?]*$/i.test(text));
  const purchaseWords=!visual&&wantsSelectedPurchase(text);
  let cmd=visual?'VISUAL':checkoutWords?'CHECKOUT':checkoutIntent(text,waId)||naturalCommand(text);
  if(!visual&&/^(?:please )?(?:i (?:want|need) to )?(?:cancel|cancle|canel|stop|clear|reset) (?:my |the |old |pending |past |previous )*(?:payments?|transaction|stk(?: push)?)(?: please)?[.!]*$/i.test(text))cmd='CANCEL PAYMENT';
  // Normal language never bypasses the existing quote > pickup > PAY checks.
  // Only explicit requests for a new payment prompt map to PAY.
  if(/^(PLEASE )?(SEND (ME )?(AN? )?)?(M-PESA|MPESA|STK) PUSH( NOW)?$/.test(cmd)||
     /^(PLEASE )?SEND (ME )?(AN? )?(M-PESA|MPESA|STK) (PAYMENT )?PROMPT( NOW)?$/.test(cmd)||
     cmd==='PAY NOW')cmd='PAY';
  if(['I WILL PICK UP','I WILL COLLECT','CONFIRM PICKUP','I CONFIRM PICKUP'].includes(cmd))cmd='PICKUP';
  if(['BUY THESE ITEMS','I WANT TO BUY THESE','I WANT TO PURCHASE THESE ITEMS',
      'PLACE MY ORDER','PROCEED TO CHECKOUT','I WANT TO CHECK OUT'].includes(cmd))cmd='CHECKOUT';
  // A BSUID is not a verified M-PESA phone number. Never let these sessions
  // read/create payment orders, confirm pickup or initiate an STK push.
  if(bsuidOnly&&(['CHECKOUT','CHECK OUT','PICKUP','PAY','PAYMENT STATUS','MY ORDERS',
    'CANCEL CHECKOUT','CANCEL PAYMENT','PAY_PHONE','PAY_OTHER_PHONE'].includes(cmd)||(!visual&&alternatePayerRequest(text))))
    return reply('Checkout and M-PESA require phone verification. Reply STAFF and our team will assist you.');
  if(!visual&&(wantsHuman(text)||personalHelp(originalText)||/^(STAFF|HUMAN|HELP FROM STAFF)$/.test(cmd)||/^(?:CAN I|COULD I|MAY I|I WANT TO|I'D LIKE TO) (?:SPEAK|TALK) (?:TO|WITH) (?:A |THE )?(?:HUMAN|PERSON|STAFF|TEAM|SALES PERSON|AGENT|SOMEONE)$/.test(cmd))){
    const handed=await db`UPDATE public.dbk36_wa_conversations SET mode='human',updated_at=now() WHERE wa_id=${waId} AND mode='bot' AND staff_owner_id IS NULL RETURNING wa_id`;
    if(handed.length===1)console.info('DBK204D_HANDOVER',{reason:'explicit_customer_request'});
    return {...reply('Of course. I’ve handed this chat to our sales team. They’ll reply when available.'),handover:handed.length===1};
  }
  const conversation=await db`SELECT mode,delivery_context,staff_review_reason FROM public.dbk36_wa_conversations WHERE wa_id=${waId}`;
  const flagReview=async(reason:string)=>{if(agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry')await db`UPDATE public.dbk36_wa_conversations SET staff_review_reason=NULL,updated_at=now() WHERE wa_id=${waId} AND staff_review_reason='Wholesale enquiry'`;await db`UPDATE public.dbk36_wa_conversations SET staff_review_reason=CASE WHEN staff_review_reason='Wholesale enquiry' THEN staff_review_reason WHEN ${reason} IN ('Stock verification','Product search','Customer needs assistance') AND staff_review_reason IN ('Payment initiation','Delivery quote','Advertised offer verification','Wholesale group','Existing order support') THEN staff_review_reason ELSE ${reason} END,updated_at=now() WHERE wa_id=${waId}`;};
  const clearDelivery=async()=>{await db`UPDATE public.dbk36_wa_conversations SET delivery_context=NULL,staff_review_reason=CASE WHEN staff_review_reason='Delivery quote' THEN NULL ELSE staff_review_reason END,updated_at=now() WHERE wa_id=${waId} AND delivery_context IS NOT NULL`;};
  let deliveryContext=parseDeliveryContext(conversation[0]?.delivery_context);
  if(conversation[0]?.mode==='human')return reply('A staff member will assist you. Our team can return this conversation to automated shopping.');
  // Standalone business information never changes a cart, payment, location,
  // pending product or handover. Route before social and purchase continuity.
  const businessAnswer=async()=>{
    const answer=await answerKnowledge(originalText);
    console.info('DBK204O_BUSINESS_INFO',{source:answer?'approved_knowledge':'unavailable'});
    return reply(answer||(/\b(?:mko|mnafungua|mmefungua|mmefunga|leo|kesho|wapi|duka)\b/i.test(originalText)?
      'Samahani, siwezi kuthibitisha taarifa hiyo kwa sasa.':'Sorry, I can’t confirm that information right now.'));
  };
  if(agent&&!visual&&!quoted&&businessInfoIntent(originalText))return businessAnswer();
  // Answer informational timing questions even when a location or payment is pending.
  // Do not mutate cart, delivery address, checkout, or staff ownership.
  if(!visual&&asksProductionTiming(originalText)){
    const knowledge=await getPublishedKnowledge();
    return reply(productionTimingReply(knowledge.delivery+'\n'+knowledge.products,originalText));
  }

  // Price guides are read-only; unavailable catalogue entries must not disappear
  // or become selectable cart options. Use authoritative cached catalogue prices.
  if(agent&&!visual&&!quoted&&/\b(?:price list|price guide|price catalogue|prices|bei)\b/i.test(originalText)&&!explicitPaperSizes(originalText).length&&!/\b(?:add|remove|pay|checkout|cancel|cart|order now)\b/i.test(originalText)){
    const families=[['Portraits',/\bportraits?\b/i],['Frames',/\bframes?\b/i],['Prints',/\bprints?\b/i]] as const;
    const selected=families.filter(([,pattern])=>pattern.test(originalText));
    if(selected.length){
      const {products,fresh}=await catalogue();
      if(!fresh)return reply("I can’t confirm current catalogue prices right now. Please try again shortly.");
      const sections=selected.map(([name,pattern])=>{
        const matching=products.filter(p=>pattern.test(p.name)&&explicitPaperSizes(p.name).length&&!(name==='Portraits'&&/\bframes?\b/i.test(p.name)));
        const rows=matching.sort((a,b)=>a.name.localeCompare(b.name)).flatMap(p=>{
          const line=(label:string,price:number,stock:number|null)=>{
            const tier=p.wholesalePrice&&p.wholesaleMinQuantity&&p.wholesalePrice<price?` · ${p.wholesaleMinQuantity}+ at ${money(p.wholesalePrice)} each`:'';
            return `• ${safe(label)} — ${money(price)}${tier}${stock===0?' — out of stock':stock===null?' — availability not confirmed':''}`;
          };
          return p.variants&&p.variantOptions?.length?p.variantOptions.map(v=>line(p.name+' ('+v.label+')',v.price,v.stockQuantity)):[line(p.name,p.price,p.variants?null:p.stockQuantity)];
        });
        return rows.length?name+'\n'+rows.join('\n'):name+'\nNo confirmed catalogue entries.';
      });
      return reply(sections.join('\n\n')+'\n\nWhich product and size would you like?');
    }
  }
  if(cmd==='PICKUP'&&originalText.includes('?'))return reply('Yes, store collection is available. If you would like to collect your order, say “collect from store”. No payment has been requested.');
  if(cmd==='BOT'||/^(?:continue with kasiwa|resume shopping|talk to kasiwa|endelea na kasiwa|tuendelee na kasiwa)[.!]*$/i.test(originalText)){
    await db`UPDATE public.dbk36_wa_conversations SET mode='bot',updated_at=now() WHERE wa_id=${waId} AND staff_owner_id IS NULL`;
    return reply("Welcome back! What can I help you find today?");
  }
  const localSocial=agent&&!visual?socialCategory(originalText):null;
  const deliveryQuestion=agent?'Where should we deliver? Just send your town or area. You can include the county if you know it.':DELIVERY_QUESTION;
  // Discard only clearly invalid unconfirmed locations; never discard a verified address.
  const staleSocialLocation=agent&&deliveryContext&&!deliveryContext.county&&!knownCounty(deliveryContext.location)&&['wellbeing','greeting','thanks'].includes(socialCategory('niko '+deliveryContext.location)||socialCategory(deliveryContext.location)||'');
  if(staleSocialLocation){await clearDelivery();deliveryContext=null;console.info('DBK204G_CONTEXT_REPAIR',{reason:'invalid_social_location'});}
  if(agent&&!visual&&deliveryContext&&!deliveryContext.county&&unresolvedLocationCorrection(originalText,deliveryContext.location)){
    await clearDelivery();deliveryContext=null;console.info('DBK204G_CONTEXT_REPAIR',{reason:'customer_correction'});
    return reply('Sorry, I misunderstood. I’ve removed that unconfirmed location. Your cart is unchanged. What would you like to do next?');
  }
  const occasionReplies:Record<string,string>={christmas:'Merry Christmas to you too! 🎄 Wishing you and your family a wonderful festive season.',new_year:'Happy New Year to you too! 🎉 Wishing you a wonderful year ahead.',easter:'Happy Easter to you too! 🌸',eid:'Eid Mubarak to you too!',holiday:'Happy holidays to you too! 😊',birthday:'Thank you for the lovely birthday wishes! 😊',weekend:'Thank you! Have a lovely weekend too 😊',well_wishes:'Thank you for your kind wishes! 😊'};
  const socialAnswer=(category:string)=>Object.prototype.hasOwnProperty.call(occasionReplies,category)?reply(occasionReplies[category]):category==='identity'?reply('Yes, I’m Kasiwa, Decor By Kasiwa’s AI shopping assistant. I can help you shop and place an order.'):category==='thanks'?reply('You’re welcome 😊'):category==='wellbeing'?reply(/\b(?:niko|nko|poa|fiti|safi|salama)\b/i.test(originalText)?'Poa sana 😊':'Glad to hear that 😊'):reply(/\b(?:habari|mambo|sasa|uko)\b/i.test(originalText)?'Poa, asante! Wewe uko aje?':'Hi! How are you?');
  if(localSocial&&localSocial!=='thanks')return socialAnswer(localSocial);
  if(agent&&!visual&&!quoted&&awaitingCustomerPhoto(originalText)){console.info('DBK204D_PHOTO_WAIT',{source:'explicit_request'});return reply('Sure, send the photos and I’ll check which products we have.');}
  // DBK204B: interpret natural-language turns before legacy semantic routing.
  // Exact operational commands, phone entry, explicit financial consent, media,
  // and explicit human takeover remain deterministic safety/transport paths.
  const directOperational=/^(?:HI|MENU|START|START SHOPPING|BOT|PAY|PAY_PHONE|PAY_OTHER_PHONE|CHECKOUT|CHECK OUT|PICKUP|PAYMENT STATUS|MY ORDERS|CANCEL PAYMENT|CANCEL CHECKOUT|CLEAR CART|CART|SEARCH .+|SELECT \d+|ADD(?: \d+)?)$/i.test(originalText);
  const protectedTurn=!!literalStockTarget||!!menuAction||(!visual&&checkoutIntent(text,waId)==='CHECKOUT')||!!visual||bsuidOnly||!!payerNumber(originalText)||!!trustedProductSlug(originalText)||directOperational||['PICKUP','PAY','PAY_PHONE','CANCEL PAYMENT','CANCEL CHECKOUT','CLEAR CART'].includes(cmd)||!!requestedEdits||!!cartIntent(originalText)||!!(quoted&&paymentAssent(originalText))||naturalPromptAssent(originalText)||alternatePayerRequest(originalText)||promptReceived(originalText)||wantsHuman(originalText);
  if(agent&&!protectedTurn){
    try{
      const snap=await catalogue();const prior=await readBrowse();
      const options=prior.ids.map(id=>snap.products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p);
      const pending=(await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
      const pv=(await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
      // Pending rows are authoritative even if a prior displayed shortlist is empty.
      const activeProduct=snap.products.find(p=>p.id===(pv?.pending_variant_product_id||pending?.pending_purchase_product_id));
      if(activeProduct&&!options.some(p=>p.id===activeProduct.id))options.unshift(activeProduct);
      const directScope=!!activeProduct?.variants&&!pv&&!!pending&&prior.ids.length===1&&prior.ids[0]===activeProduct.id&&!prior.state?.naturalRequest&&!prior.state?.visualSelection&&!readMultiDraft(prior.state);
      const currentVariants=activeProduct&&(pv||directScope)&&snap.fresh?await variantOptions(activeProduct):[];
      const offered:SalesVariant[]=Array.isArray(pv?.pending_variant_ids)?pv.pending_variant_ids.map((id:unknown)=>currentVariants.find(v=>v.id===id)).filter((v:SalesVariant|undefined):v is SalesVariant=>!!v):directScope?currentVariants.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).slice(0,8):[];
      const previous=(await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`)[0];
      const recent=await db`SELECT message_text,created_at FROM public.dbk36_wa_messages WHERE wa_id=${waId} AND direction='in' AND status='done' AND created_at>now()-interval '48 hours' ORDER BY created_at DESC LIMIT 20`;
      const sent=await db`SELECT message_text,created_at FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 20`;
      const dialogue=[...recent.map(r=>({role:'customer',text:String(r.message_text||''),at:String(r.created_at||'')})),...sent.map(r=>({role:'assistant',text:String(r.message_text||''),at:String(r.created_at||'')}))].sort((a,b)=>a.at.localeCompare(b.at)).slice(-20);
      const current=await productionCustomerOrder(waId);
      const guardedAssent=paymentAssent(originalText)&&!!current&&['quoted','starting','prompt_sent','review_required'].includes(String(current.status));
      if(!guardedAssent&&!(pending?.pending_purchase_stage==='quantity'&&!pv&&purchaseFollowup(originalText)?.kind==='quantity'))agentPlan=await planSalesAction(originalText,{options:snap.fresh?options:[],cart:(await cart(waId,snap.products)).lines.map(l=>({label:l.label,quantity:l.quantity})),pendingPurchase:pending?{productId:String(pending.pending_purchase_product_id),stage:String(pending.pending_purchase_stage)}:undefined,pendingVariant:pv||directScope&&offered.length?{productId:String(pv?.pending_variant_product_id||activeProduct!.id),quantity:pv?Number(pv.pending_variant_quantity):null,labels:offered.map(v=>v.label),options:offered.map(v=>({id:v.id,label:v.label,stock:v.stockQuantity}))}:undefined,shoppingContext:prior.state?{category:prior.state.category,query:prior.state.query,selectedVariantId:prior.state.visualSelection?.variantId}:undefined,delivery:deliveryContext?{location:deliveryContext.location?'[saved location]':'',county:deliveryContext.county,awaiting:!!deliveryContext.awaitingLocationUntil||!!deliveryContext.countyConfirmation,locationKind:deliveryContext.locationKind}:undefined,payment:current?{status:String(current.status),fulfilment:String(current.fulfillment_mode||''),quoteValid:Date.parse(String(current.expires_at))>Date.now(),confirmed:fulfilmentConfirmed(current)}:undefined,previous:String(previous?.message_text||''),dialogue,quoted});
      if((directScope||pv)&&activeProduct&&offered.length&&!quoted){
        const literal=scopedVariantChoice(originalText,activeProduct,offered,pv?Number(pv.pending_variant_quantity):null);
        const unavailable=unavailableVariantAllocation(originalText,currentVariants,offered);
        directVariantLiteral=directScope&&literal?.kind==='selected';
        // A concrete allocation (including an unavailable option) is not a new checkout or search.
        if(unavailable||literal?.kind==='selected'&&agentPlan?.action!=='variant_selection')agentPlan=null;
      }
      console.info('DBK204B_ROUTE',{source:guardedAssent?'payment_guard':agentPlan?'openai':'safe_fallback',action:agentPlan?.action||(guardedAssent?'guarded_assent':'unavailable')});
      if(agentPlan?.action==='await_photo'&&!quoted&&!/\b(?:pay|mpesa|m-pesa|stk|cancel|remove|refund|don't|do not|dont|send me|send us)\b/i.test(originalText)){console.info('DBK204D_PHOTO_WAIT',{source:'openai'});return reply('Sure, send the photos and I’ll check which products we have.');}
      if(agentPlan?.action==='business_info'&&!quoted&&!checkoutWords&&!purchaseWords&&!requestedEdits&&!literalStockTarget&&!/\b(?:pay|payment|mpesa|stk|delivery|deliver|cart|basket|refund|cancel|remove|add|edit)\b/i.test(originalText))return businessAnswer();
      if(agentPlan?.action==='social'&&(socialCategories as readonly string[]).includes(agentPlan.query)&&!checkoutWords&&!purchaseWords&&!requestedEdits&&!/\b(?:pay|payment|mpesa|stk|delivery|deliver|cart|basket|order|buy|add|remove|clear|cancel|stock|price|bei|options|quantity)\b/i.test(originalText))return socialAnswer(agentPlan.query);
      // The model's proposal may prepare a quote, never send a payment prompt.
      if(agentPlan?.action==='delivery'&&!quoted&&clearInstruction(originalText)){
        const literal=deliveryLocation(originalText,true);
        const found=observedLocation(originalText,literal&&knownCounty(literal)?literal:agentPlan.location);if(found)text='delivery to '+found;else agentPlan=null;
      }else if(agentPlan?.action==='checkout'&&!quoted&&clearInstruction(originalText))cmd='CHECKOUT';
      else if(agentPlan?.action==='payment_status'&&!quoted)cmd='PAYMENT STATUS';
      else if(agentPlan?.action==='payment_consent'&&!quoted&&clearInstruction(originalText)&&current?.status==='quoted'&&!fulfilmentConfirmed(current))cmd='CHECKOUT';
      else if(agentPlan?.action==='cart_view')cmd='CART';
      else if(agentPlan?.action==='payer_choice'&&!quoted&&clearInstruction(originalText)&&!payerNumber(originalText))cmd='PAY_OTHER_PHONE';
    }catch{console.warn('DBK204_CONTEXT_UNAVAILABLE');}
  }
  // Read-only catalogue/policy lookup before legacy wholesale review.
  if(agent&&!visual&&(asksPromotion(originalText)||agentPlan?.action==='promotion')){
    const promotion=await getConfiguredBulkPromotion().catch(()=>undefined);
    const active=effectivePromotionEpoch(promotion)!=='off';
    return reply(active?(promotion?.percent ? `We have ${promotion.percent}% off all products right now. Which product are you interested in? I’ll check its current price.` : 'We have an active shop promotion. Which product are you interested in? I’ll check its current price.'):'I can check the current price and any available offer for a product. Which one are you interested in?');
  }
  // A verified payment notice is the latest conversation context, not an
  // invitation to charge again. Check only actual accepted system notices.
  if(!visual&&!bsuidOnly&&/^(?:yes(?: please)?|yeah|sure|sawa|ndio|ndiyo|no(?: thanks| thank you)?|not now|thanks|thank you|asante)[.!]*$/i.test(text)){
    const recent=await db`SELECT actor_id,message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`.catch(()=>[]);
    if(recent[0]?.actor_id==='SYSTEM_PAYMENT'&&String(recent[0].message_text||'').endsWith('Would you like to continue shopping?')){
      if(/^(?:yes|yeah|sure|sawa|ndio|ndiyo)/i.test(text)){await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply('Of course 😊 What else would you like to shop for? Send a product name or photo.');}
      if(/^(?:no|not now)/i.test(text))return reply('Thank you for shopping with Decor By Kasiwa 😊 We’re here whenever you need us.');
      return reply('You’re welcome 😊 You can continue shopping whenever you like.');
    }
  }
  // Existing-order service precedes image shopping and checkout. The customer
  // phone comes from the authenticated inbound sender, never screenshot text.
  let orderRef=supportReference(originalText)||supportReference(visual?.orderReference||'')||supportReference(visual?.paymentReference||'');
  let previousSupport=false;
  // Keep an unresolved staff review visible without forcing later product photos
  // into support once a customer explicitly starts shopping again.
  if(!visual&&supportFollowup(originalText)){
    try{const rows=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`;
      const previous=String(rows[0]?.message_text||'');
      previousSupport=(!previous&&conversation[0]?.staff_review_reason==='Existing order support')||/^(?:I found your order |I can help with your existing order|I found more than one order linked|I couldn’t verify the order against|I’ve flagged your existing order enquiry)/.test(previous);
      if(previousSupport&&!orderRef&&previous.startsWith('I found your order '))orderRef=supportReference(previous);
    }catch{previousSupport=conversation[0]?.staff_review_reason==='Existing order support';}
  }
  const orderSupport=!!orderRef||visual?.documentType==='order_confirmation'||visual?.documentType==='payment_receipt'||(!combinedDeliveryPayment&&existingOrderIntent(originalText))||previousSupport;
  if(orderSupport){
    const unresolved=async(message:string)=>{await flagReview('Existing order support');return reply(message);};
    const fallback='I’ve flagged your existing order enquiry for our sales team to verify. Please don’t place or pay for the same order again.';
    if(bsuidOnly)return unresolved('I can help with your existing order. Our team needs to verify your identity first. '+fallback);
    if(visual?.documentType==='payment_receipt'&&!orderRef)return unresolved('Thanks for sharing the receipt. Our team needs to match it to the correct order and verify the payment. '+fallback);
    if(process.env.DBK64_ONLINE_READS!=='YES'||process.env.DBK65_ONLINE_OPERATIONS_READS!=='YES')return unresolved('I can help with your existing order. '+fallback);
    try{
      // Targeted ownership lookup, never return another customer’s order or address.
      const found=await db`SELECT o.order_number,o.amount_minor,o.payment_status,o.stock_status,f.status AS fulfilment_status
        FROM public.dbk64_online_orders o LEFT JOIN public.dbk65_online_fulfilment f ON f.order_id=o.order_id
        WHERE (CASE WHEN regexp_replace(coalesce(o.snapshot->>'customerPhone',''),'[^0-9]','','g') ~ '^0[17][0-9]{8}$'
          THEN '254'||substring(regexp_replace(o.snapshot->>'customerPhone','[^0-9]','','g') from 2)
          ELSE regexp_replace(coalesce(o.snapshot->>'customerPhone',''),'[^0-9]','','g') END)=${waId}
        AND (${orderRef}::text IS NULL OR upper(o.order_number)=${orderRef} OR upper(o.reference)=${orderRef})
        ORDER BY o.created_at DESC LIMIT 2`;
      if(found.length>1)return reply('I found more than one order linked to this number. Which order number would you like me to check?');
      if(!found.length)return unresolved('I couldn’t verify the order against this WhatsApp number. If you used another number when ordering, our sales team can verify it securely. '+fallback);
      const o=found[0],ref=supportReference(String(o.order_number||''));
      if(!ref||!Number.isSafeInteger(Number(o.amount_minor))||Number(o.amount_minor)<0)return unresolved(fallback);
      const paid=o.payment_status==='PAID';
      const statuses:Record<string,string>={paid:'Your payment is recorded; preparation status is not yet confirmed.',processing:'Your order is being prepared.',ready_for_store:'Your order is awaiting store handling.',picking:'Our team is gathering your items.',packed:'Your order has been packed.',dispatched:'Your order has been dispatched.',delivered:'Your order is marked as delivered.',cancelled:'Your order is marked cancelled. Our team can check the next steps.'};
      const state=String(o.fulfilment_status||'');
      const progress=paid?(o.stock_status!=='COMMITTED'?'Our team needs to verify stock before dispatch.':Object.prototype.hasOwnProperty.call(statuses,state)?statuses[state]:'Our team will confirm the latest fulfilment update.'):'Our records do not confirm a completed payment yet. Our team will verify it; please don’t pay again until confirmed.';
      const message=`I found your order ${ref}. ${paid?'Your payment of '+money(Number(o.amount_minor)/100)+' is recorded as received. ':''}${progress}`;
      return paid&&o.stock_status==='COMMITTED'&&['processing','ready_for_store','picking','packed','dispatched','delivered'].includes(state)?reply(message):unresolved(message+' I’ve asked our team to check the remaining details.');
    }catch{console.warn('DBK183H_ORDER_SUPPORT_UNAVAILABLE');return unresolved(fallback);}
  }
  // A personal photo is an order asset, not a catalogue reference. Keep the
  // portrait intent in the existing conversation-scoped browse state.
  let portraitSize=/^(?:(?:yes|ndio|ndiyo|sawa)\s+)?(?:(?:size|nataka|naomba|nipe)\s+)?(a\s*[0-6])(?:\s+(?:please|tafadhali))?[.!]*$/i.exec(text)?.[1]?.replace(/\s/g,'').toUpperCase();
  if(!portraitSize&&agentPlan?.action==='portrait_size'&&clearInstruction(originalText)&&/^a[0-6]$/i.test(agentPlan.query)&&explicitPaperSizes(originalText).includes(agentPlan.query.toLowerCase()))portraitSize=agentPlan.query.toUpperCase();
  const samePortraitSize=!visual&&/^(?:same (?:size|one)|use the same size)[.!]*$/i.test(text);
  const portraitReplace=/\b(?:replace|change|swap)\b/i.test(text)&&/\b(?:photo|image|picture|this|another|one)\b/i.test(text);
  const portraitAnother=/^(?:and this one|this one too|this too|also this|another one|hii pia)[.!?]*$/i.test(text);
  const portraitSizesQuestion=agentPlan?.action==='portrait_sizes'||productSizeRequest(originalText)||/\b(?:which|what|available) sizes?\b|\bsizes? (?:available|do you have|ziko|gani)\b/i.test(originalText);
  // Match the actual custom-portrait catalogue naming conventions. A paper size
  // alone is not proof of a personal portrait (exclude artwork and empty frames).
  const personalPortrait=(p:SaleItem)=>/\b(?:personal|board) portraits?\b/i.test(p.name)&&!/\b(?:art|frames?)\b/i.test(p.name)||/^(?:a\s*[0-6]\s+portraits?|portraits?\s+a\s*[0-6])$/i.test(p.name.trim());
  let portraitQuery:string|null=null;
  let listPortraitSizes=false;
  let portraitCarry:{expiresAt:number;size?:string}|undefined;
  let portraitBatchSelected=false;
  if(agent&&visual){
    const priorRows=await db`SELECT product_ids,browse_context FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
    const priorState=parseBrowseContext(priorRows[0]?.browse_context);
    const saved=priorState?.portraitCarry;
    portraitBatchSelected=priorState?.category==='personal portraits';
    if(saved&&saved.expiresAt>Date.now())portraitCarry=saved;
    else if(priorState?.category==='personal portraits')portraitCarry={expiresAt:Date.now()+CHECKOUT_CONTEXT_MS,size:explicitPaperSizes(priorState.query)[0]?.toUpperCase()};
  }
  if(visual?.documentType==='personal_photo'||(portraitSize&&(!visual||!visual.image))||!visual&&(portraitSizesQuestion||portraitReplace||portraitAnother||samePortraitSize||/^(?:yes|ndio|ndiyo|sawa)[.!]*$/i.test(text))){
    const rows=await db`SELECT product_ids,browse_context FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
    const state=parseBrowseContext(rows[0]?.browse_context);
    const recent=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`.catch(()=>[]);
    const prior=String(recent[0]?.message_text||'');
    const carry=state?.portraitCarry;
    const active=state?.category==='personal portraits'||!!(carry&&carry.expiresAt>Date.now()&&(portraitSize||samePortraitSize||visual?.documentType==='personal_photo'))||/portrait made from this image|What size portrait would you like|personal portrait photo|personal portrait request/i.test(prior);
    if(visual?.documentType==='personal_photo'||active){
      if(portraitReplace){await flagReview('Customer needs assistance');return reply('Sure, send the replacement photo. Our team will confirm which photo to use for your personal portrait. Your cart is unchanged.');}
      if(portraitAnother){return reply('Is this an additional personal portrait or a replacement for one of the photos? I’ll keep the current order unchanged until you confirm.');}
      if(samePortraitSize){const saved=state?.portraitCarry?.size?[state.portraitCarry.size.toLowerCase()]:state?.query?explicitPaperSizes(state.query):[];if(saved.length===1)portraitSize=saved[0].toUpperCase();else return reply('I’ve received your photos. We haven’t selected a size yet. Which size would you like?');}
      if(portraitSize)portraitQuery=`${portraitSize} personal portraits`;
      else if(portraitSizesQuestion)listPortraitSizes=true;
      else if(visual?.documentType==='personal_photo'){
        if(active){const size=portraitCarry?.size||(state?.query?explicitPaperSizes(state.query)[0]?.toUpperCase():undefined);return reply(size?(agent&&!text?`Photo received for your ${size} personal portrait request. Your selected size is saved. Tell me how many portraits you want.`:`Photo received for your ${size} personal portrait request. Is this an additional photo or a replacement?`):'Photo received for your personal portrait request. Which size would you like?');}
        await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
        const newPortraitState:BrowseContext={query:'personal portraits',category:'personal portraits',seen:[],asked:false,photo:true,portraitCarry:{expiresAt:Date.now()+CHECKOUT_CONTEXT_MS}};
        await db`INSERT INTO public.dbk155_wa_shortlists(wa_id,product_ids,browse_context) VALUES(${waId},${JSON.stringify([])}::jsonb,${JSON.stringify(newPortraitState)}::jsonb) ON CONFLICT(wa_id) DO UPDATE SET product_ids=excluded.product_ids,browse_context=excluded.browse_context,updated_at=now()`;
        return reply('Lovely photo 😊 Would you like a portrait made from this image? What size would you like?');
      }else if(active&&!state?.seen.length&&/portrait made from this image|What size portrait would you like|personal portrait request/i.test(prior))return reply('What size portrait would you like? For example, A3 or A2. I’ll check what we have.');
    }
  }
  if(agent&&visual&&portraitCarry?.size&&!originalText&&portraitBatchSelected&&!!visual.image){
    return reply(`Photo received. Your ${portraitCarry.size} portrait size is saved. If this is a product you want identified, tell me to check it. How many personal portraits would you like?`);
  }
  if(!visual&&/^(?:continue shopping|add another item|shop more)$/i.test(text)){
    // A navigation action, not a request to duplicate the previously added item.
    await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
    return reply('Sure 😊 What else would you like to shop for? Send a product name or photo. Your cart is unchanged.');
  }
  if(!visual&&/^remove an item$/i.test(text))return reply(REMOVE_MENU);
  if(!visual&&/^change quantities[.!]?$/i.test(text))return reply('Which cart item would you like to change, and how many should it be? You can also tell me how many to add or remove.');
  if(!visual&&/\b(?:other|another) number\b/i.test(text)&&/\b(?:no reply|no response|not replied|haven.t replied|no answer)\b/i.test(text)){return reply('Sorry you haven’t received a reply. I can help you here. What were you looking for?');}
  if(!visual&&/^(?:i (?:will |can |shall )?send(?: you)? (?:my |the )?(?:inspo|inspiration|photos?|pictures?)|i(?:'ll|’ll) send(?: you)? (?:my |the )?(?:inspo|inspiration|photos?|pictures?))[.!]*$/i.test(text))return reply('Sure, send your inspiration here when you’re ready 😊');
  if(!visual&&websiteRequest(text))return reply('Sure 😊 You can shop here: https://www.decorbykasiwa.co.ke');
  if(!visual&&wholesaleGroupRequest(text)){
    await flagReview('Wholesale group');
    return reply('Sawa 😊 I’ve flagged this chat for our sales team to help with the wholesalers group.');
  }
  if(!visual&&frustratedAutomation(text)&&!agent){
    return reply('Yes, I’m Kasiwa, the automated shopping assistant. Sorry for the back and forth. Let me try a different approach. What have I missed?');
  }
  if(!visual&&conversation[0]?.staff_review_reason==='Wholesale group'&&/\b(?:yesterday|last week|jana|previously)\b/i.test(text)&&/\b(?:purchased|bought|visited|nilinunua)\b/i.test(text)&&!/[?]|\b(?:price|how much|order|want|need)\b/i.test(text))return reply('Thanks for letting us know. Our team can help with your group request.');
  if(!visual&&(wholesaleEnquiry(text)||agent&&agentPlan?.action==='wholesale')){
    // A verified catalogue tier is a self-service answer, not a staff task.
    // Scope generic follow-ups to a single recent product; never guess a tier.
    const context=await db`SELECT product_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
    const ids=context[0]?.product_ids;
    const {products:current,fresh:currentFresh}=await catalogue();
    const matches=agent&&agentPlan?.productId?current.filter(p=>p.id===agentPlan!.productId):relevantProducts(agent&&agentPlan?.query?agentPlan.query:text,current,current.length);
    const item=matches.length===1?matches[0]:Array.isArray(ids)&&ids.length===1&&!matches.length?current.find(p=>p.id===ids[0]):undefined;
    const tier=item&&currentFresh?getWholesaleTier(item):null;
    if(item&&tier&&Number.isFinite(tier.wholesalePrice)&&tier.wholesalePrice>0){
      return reply(`${safe(item.name)} has a wholesale price of up to ${money(tier.wholesalePrice)} each for ${tier.wholesaleMinQuantity} or more pieces, depending on the selected option. How many pieces would you like?`);
    }
    if(agent){
      if(item&&currentFresh)return reply(`${safe(item.name)} is ${money(item.price)} per piece. I don’t see a separate wholesale price for it. How many would you like?`);
      return reply('Which product and how many pieces are you interested in? I’ll check its listed retail and wholesale prices.');
    }
    await flagReview('Wholesale enquiry');
    return reply('Of course. How many pieces are you looking for? I can show you the available products and retail prices while we confirm the wholesale rate.');
  }
  if(/^(MENU|HI|HELLO|START|START SHOPPING)$/.test(cmd)){
    if(cmd==='MENU'||cmd==='START'||cmd==='START SHOPPING')await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL,pending_purchase_product_id=NULL,pending_purchase_stage=NULL,browse_context=NULL WHERE wa_id=${waId}`;
    const history=await db`SELECT id FROM public.dbk36_wa_messages WHERE wa_id=${waId} AND direction='in' AND status='done' LIMIT 1`;
    return reply(history.length?"Hi again! How can I help?":"Hi, I’m Kasiwa from Decor By Kasiwa 😊 How can I help?");
  }
  if(cmd==='PAY'&&(/[?]/.test(text)||/\b(?:do not|don't|never|cancel|stop)\b/i.test(text)))return reply('I can send a prompt after you confirm your order and collection. No new payment has been requested.');
  let cachedPreviousReply:string|undefined;
  const recentActionReply=async()=>{
    if(cachedPreviousReply!==undefined)return cachedPreviousReply;
    try{const rows=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`;
    return cachedPreviousReply=String(rows[0]?.message_text||'');}catch{return cachedPreviousReply='';}
  };
  // Financial consent uses a separate short window plus the current verified quote.
  const recentPaymentReply=async()=>{try{const rows=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '15 minutes' ORDER BY created_at DESC,request_id DESC LIMIT 1`;return String(rows[0]?.message_text||'');}catch{return '';}};
  // 48-hour conversational context. Never use this to authorize payment.
  let cachedContextReply:string|undefined;
  const previousReply=async()=>{
    if(cachedContextReply!==undefined)return cachedContextReply;
    try{const rows=await db`SELECT message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 1`;
      return cachedContextReply=String(rows[0]?.message_text||'');}catch{return cachedContextReply='';}
  };
  if(agent&&!visual&&!quoted&&paymentAssent(originalText)&&/\b(?:would you like (?:me to (?:connect|transfer|refer|hand (?:this chat |you )?over) (?:you |this chat )?(?:to |with )?|to (?:talk|speak|chat) (?:to|with) |(?:some )?help from |)(?:a |the |our )?(?:human(?: agent| being| assistance)?|staff(?: member)?|sales team|real person)(?: to (?:help|assist) you)?|(?:ungependa|unataka) (?:kuongea na|nikuunganishe na) (?:mtu|mhudumu|timu))\s*\?$/i.test(await previousReply())){const handed=await db`UPDATE public.dbk36_wa_conversations SET mode='human',updated_at=now() WHERE wa_id=${waId} AND mode='bot' AND staff_owner_id IS NULL RETURNING wa_id`;if(handed.length===1)console.info('DBK204D_HANDOVER',{reason:'accepted_human_offer'});return {...reply('Of course. I’ve handed this chat to our sales team.'),handover:handed.length===1};}
  if(!visual&&unidentifiedSocialProduct(originalText)&&!supportReference(text)){
    const guidance=await getLearnedGuidance();
    const photoFirst=guidance.some(g=>g.cue==='photo');
    const swahili=/\b(?:niliona|sijui|kwa)\b/i.test(originalText);
    return reply(swahili?(photoFirst?'Sawa 😊 Unaweza nitumia screenshot ya hiyo bidhaa? Nitaangalia kama tunayo.':'Unaweza nidescribe vile inakaa ama unitumie screenshot? Nitaangalia kama tunayo.'):(photoFirst?'Could you send me a screenshot of the product? I’ll check our catalogue.':'Could you describe it or send me a screenshot? I’ll check our catalogue.'));
  }
  const trustedSlug=agent&&!visual&&!quoted?trustedProductSlug(originalText):null;
  if(!visual&&!trustedSlug&&sharedProductLink(text)&&!supportReference(text))return reply('Thanks for sharing the link 😊 Please send a screenshot of the product or describe what it looks like, and I’ll check our catalogue for you.');
  if(!visual&&linkAvailabilityFollowup(text)&&/Thanks for sharing the link|Please send a screenshot of the product/.test(await recentActionReply()))return reply('Please send a screenshot or the product name so I can check availability.');
  if(!visual&&!(agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry')&&reviewFollowup(text,conversation[0]?.staff_review_reason)){
    const acknowledgement=/^(?:okay|ok|sawa|asante|thanks|thank you)[.!?]*$/i.test(text);
    if(!acknowledgement&&['Wholesale group','Wholesale enquiry','Customer needs assistance'].includes(String(conversation[0]?.staff_review_reason)))return reply('I don’t have a new update on that yet. In the meantime, I can help you compare products, prices or available options.');
    // Acknowledgements after a staff-review message are not shopping/payment consent.
    if(acknowledgement&&/flagged this (?:chat|conversation)|request is with our sales team|team can help with your group request|I don’t have a new update on that yet/i.test(await previousReply()))return reply('You’re welcome.');
  }
  // Payment status reads durable state only. Do not turn a status request into
  // provider polling or an STK. A draft cancellation cannot cancel a submitted payment.
  // Only clear payment-related review if every submitted attempt is terminal.
  // Keep other support requests and abandoned uncertain attempts visible to staff.
  const clearResolvedPaymentReview=async()=>{
    try{await db`UPDATE public.dbk36_wa_conversations c SET staff_review_reason=NULL,updated_at=now()
      WHERE c.wa_id=${waId} AND c.staff_review_reason='Payment initiation'
      AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders p
        WHERE p.wa_id=c.wa_id AND p.status IN ('starting','prompt_sent','review_required'))`;}
    catch{console.warn('DBK183I_PAYMENT_REVIEW_CLEAR_FAILED');}
  };
  const unpaidCheckoutCancelled=async()=>{
    await clearDelivery();
    await clearResolvedPaymentReview();
    return reply('Your unpaid checkout is cancelled. Your cart is unchanged. You can continue shopping, clear your cart or check out again.');
  };
  const paymentStatus=async():Promise<Answer>=>{
    if(bsuidOnly)return reply('Payment status requires phone verification. Our team can assist.');
    const o=await productionCustomerOrder(waId);
    if(!o){const old=await abandonedCustomerPayment(waId).catch(()=>null);return reply(old?`Your earlier checkout ${old.reference} (${money(Number(old.amount_kes))}) was abandoned. Its payment is still under review. You can shop for a different order.`:'No payment order found. You can place a new order.');}
    const status=String(o.status),ref=String(o.reference),amount=money(Number(o.amount_kes));
    if(status==='paid')return reply(`Payment of ${amount} for ${ref} has been verified. Our team will handle fulfilment.`);
    if(['starting','prompt_sent','review_required'].includes(status)){
      if(agent&&status==='prompt_sent')return reply(`The M-Pesa prompt for ${ref} (${amount}) is awaiting confirmation. Please check your phone; don’t pay again while this attempt is pending.`);
      await flagReview('Payment initiation');
      return reply(`Payment for ${ref} (${amount}) is awaiting confirmation. Please do not pay again until we verify it. I’ve flagged it for our team. Clearing your cart does not cancel this payment. Reply CANCEL PAYMENT to cancel the checkout or check whether it can be released.`);
    }
    if(status==='quoted'){
      if(new Date(String(o.expires_at)).getTime()<=Date.now()){await cancelProductionQuote(waId);return reply(`Unpaid quote ${ref} has expired and is cancelled. You can place a new order.`);}
      return reply(`Order ${ref} (${amount}) is an unpaid quote. No payment prompt has been sent for this quote. Reply CANCEL CHECKOUT to cancel it or continue checkout.`);
    }
    if(status==='failed'||status==='cancelled'){await clearResolvedPaymentReview();return reply('Your last payment attempt did not go through. You have no outstanding payment for that checkout. You can place a new order or retry checkout.');}
    return reply(`Payment for ${ref} requires staff review. Please do not pay again.`);
  };
  if(!visual&&cmd!=='CANCEL PAYMENT'&&cmd!=='CANCEL CHECKOUT'&&(cmd==='PAYMENT STATUS'||cmd==='MY ORDERS'||paymentStatusIntent(text)||(/^check it for me[.!]?$/i.test(text)&&(await recentActionReply()).startsWith('Payment for '))))return paymentStatus();
  if(!visual&&(cmd==='CANCEL PAYMENT'||cmd==='CANCEL CHECKOUT')){
    const current=await productionCustomerOrder(waId);
    // Already failed/cancelled (or never submitted): no further provider or staff check.
    if(current?.status==='failed'||current?.status==='cancelled')return unpaidCheckoutCancelled();
    if(!current){await clearDelivery();await clearResolvedPaymentReview();return reply('There is no active checkout to cancel. You can continue shopping or start a new order.');}
    if(current.status==='paid')return reply(`Payment for ${current.reference} has already been verified. I can’t cancel a completed payment here. You can start a new order or ask our team for help.`);
    if(current.status==='quoted'&&await cancelProductionQuote(waId))return unpaidCheckoutCancelled();
    const outcome=await reviewCustomerPayment(waId).catch(()=>({state:'REVIEW_REQUIRED'}));
    if(outcome.state==='PROVIDER_DECLINED')return unpaidCheckoutCancelled();
    if(outcome.state==='NO_ACTIVE_PAYMENT')return paymentStatus();
    if(current?.status==='review_required'&&outcome.state==='REVIEW_REQUIRED'&&await abandonUnidentifiedCheckout(waId,String(current.reference)).catch(()=>false)){
      await flagReview('Payment initiation');
      return reply(`Your old checkout ${current.reference} has been abandoned. We still need to verify its ${money(Number(current.amount_kes))} payment, so please do not repay that order. You can clear your cart or shop for a different order now. No new payment has been requested.`);
    }
    if(['starting','prompt_sent','review_required'].includes(String(current?.status))&&!['PAID','ALREADY_PAID'].includes(outcome.state)){
      await flagReview('Payment initiation');
      return reply(`The earlier payment ${current?.reference} (${money(Number(current?.amount_kes))}) is not yet confirmed as cancelled. If the M-PESA prompt is still on your phone, you can cancel it there. Our team will verify the status. You can keep shopping or clear your cart, but please don’t pay again yet.`);
    }
    return paymentStatus();
  }
  // Semantic-only edits are proposals, not writes. Bind the customer's fresh
  // assent to the exact, visible quantity change in the latest accepted reply;
  // recheck the line and its old quantity before the existing CAS update.
  if(agent&&!visual&&!requestedEdits&&deliveryAssent(originalText)){
    const previous=await recentPaymentReply();
    const m=/^Change the quantity of (.{1,180}) from ([1-9]|1[0-9]|20) to ([1-9]|1[0-9]|20) pieces\? Nothing has changed yet\.$/.exec(previous);
    if(m&&(!quoted||quoted.role==='assistant'&&quoted.text===previous)){
      confirmedCartEdit={label:m[1],oldQuantity:Number(m[2]),quantity:Number(m[3])};
      requestedEdits=[{target:m[1],quantity:Number(m[3]),operation:'set'}];
    }
  }
  const clearCartQuestion='Do you want to clear all items from your cart? Your existing payment, if any, will not be cancelled.';
  let basketAction=!visual&&!requestedEdits?cartIntent(text):null;
  if(agent&&!visual&&!quoted&&!basketAction&&!requestedEdits){
    const t=originalText.toLowerCase().trim().replace(/[.!]+$/,'');
    const typo=/^([a-z]{5}) (?:my |the )?(?:cart|basket)$/.exec(t);
    const nearClear=!!typo&&[...typo[1]].filter((c,i)=>c!=='clear'[i]).length===1;
    if(nearClear||agentPlan?.action==='cart_clear'&&clearInstruction(originalText)&&/\b(?:cart|basket|kikapu)\b/i.test(originalText))return reply(clearCartQuestion);
    if(deliveryAssent(text)&&await recentPaymentReply()===clearCartQuestion)basketAction={kind:'clear'};
  }
  if(agent&&!visual&&!quoted&&!requestedEdits&&!basketAction&&agentPlan&&['cart_add_quantity','cart_subtract_quantity','cart_set_quantity'].includes(agentPlan.action)&&!checkoutWords&&!/\b(?:pay|payment|mpesa|stk|refund|delivery|checkout|price|stock|not|never|don't|dont|if|cancel)\b/i.test(originalText)){
    const snapshot=await catalogue(),c=await cart(waId,snapshot.products);
    const matches=c.lines.filter(l=>l.label.toLowerCase()===agentPlan!.query.toLowerCase());
    const amount=Number(agentPlan.quantity);
    if(!snapshot.fresh||c.invalid||matches.length!==1||!Number.isSafeInteger(amount)||amount<1||amount>20)return reply('Which existing cart item and quantity would you like to change? Nothing has changed.');
    const line=matches[0],quantity=agentPlan.action==='cart_add_quantity'?line.quantity+amount:agentPlan.action==='cart_subtract_quantity'?line.quantity-amount:amount;
    const stock=line.variantId?(await variantOptions(line.item)).find(v=>v.id===line.variantId)?.stockQuantity:line.item.stockQuantity;
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20||stock==null||quantity>stock)return reply('I can’t confirm that new quantity. Please choose an available quantity between 1 and 20. Nothing has changed.');
    if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
    if(quantity===line.quantity)return reply('That is already the quantity in your cart. Would you like to change anything else?');
    console.info('DBK204G_CART_EDIT',{source:'openai_proposal',lines:1});
    return reply(`Change the quantity of ${line.label} from ${line.quantity} to ${quantity} pieces? Nothing has changed yet.`);
  }
  if(agent&&!visual&&!requestedEdits&&!basketAction&&(agentPlan?.action==='cart_edit'||/^(?:i (?:want|need|would like) to |please )?(?:edit|change|update|adjust|modify)\b.{0,45}\b(?:cart|basket)(?: items?)?[.!]*$/i.test(originalText))){
    return reply('Sure. Which item would you like to change, and how many should it be? You can also tell me how many to add or remove.');
  }
  if(!visual&&!basketAction&&/^(?:all|all items|everything|all of them)[.!]?$/i.test(text))basketAction=cartIntent(text,await recentActionReply());
  const resetCartChoices=async()=>{await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;};
  const paymentCartWarning=async()=>{
    if(bsuidOnly)return '';
    const o=await productionCustomerOrder(waId);
    if(o&&['starting','prompt_sent','review_required'].includes(String(o.status))){await flagReview('Payment initiation');return `\nExisting payment ${o.reference} (${money(Number(o.amount_kes))}) is still being checked. Cart changes do not alter that payment.`;}
    return '';
  };
  if(basketAction?.kind==='clear'){
    if(!bsuidOnly)await cancelProductionQuote(waId);
    await clearDelivery();await resetCartChoices();
    await db`DELETE FROM public.dbk36_wa_cart_items WHERE wa_id=${waId}`;
    await db`UPDATE public.dbk36_wa_carts SET last_viewed_product_id=${null},updated_at=now() WHERE wa_id=${waId}`;
    return reply('I’ve cleared your cart. It is now empty. Tell me what you’d like to shop for next.'+await paymentCartWarning());
  }
  // A draft selection and the existing cart are different objects. Never
  // remove/change an older cart line based on an ambiguous selection reference.
  if(!visual&&(requestedEdits||basketAction?.kind==='remove'||basketAction?.kind==='keep'||basketAction?.kind==='choose')&&!/\b(?:cart|basket|kikapu)\b/i.test(originalText)){
    const previous=await recentActionReply();
    if(!previous.includes(CART_MENU)&&!previous.startsWith(REMOVE_MENU)){
      const rows=await db`SELECT product_ids,browse_context FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
      if(readMultiDraft(rows[0]?.browse_context))return reply('Do you mean the products we are currently selecting, or items already in your cart? Your cart is unchanged. You can say “cancel selection” to start your selection again.');
    }
  }
  // DBK200: separate multiple catalogue products from quantities and cart menu
  // numbers. Use only the last accepted list and persisted IDs. No model action
  // or learned example can add items, confirm a quote, or initiate payment.
  if(!visual&&!basketAction&&!requestedEdits&&!menuAction){
    const last=await recentActionReply();
    const rows=await db`SELECT product_ids,browse_context FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND (updated_at>now()-interval '48 hours' OR browse_context ? 'multiSelection')`;
    const raw=rows[0]?.browse_context;
    let draft=readMultiDraft(raw);
    if(draft)draft=structuredClone(draft);
    const hasDraft=!!raw&&typeof raw==='object'&&'multiSelection' in raw;
    const abandon=async()=>{await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND browse_context=${JSON.stringify(raw)}::jsonb`;};
    const newTopic=/^(?:search(?: for)?|find|show me|do you have|mko na|mna|uko na|continue shopping|start over)\b/i.test(originalText)&&!/^show me (?:them|both|the (?:photos|pictures|options))/i.test(originalText);
    if(hasDraft&&!draft){await abandon();if(!newTopic)return reply('Your product selection has expired. Please choose the products again before checking out. Nothing has been added.');}
    if(draft&&(/^(?:no|no thanks|hapana|never mind|cancel selection|discard selection)[.!]*$/i.test(originalText)||newTopic)){
      await abandon();draft=null;if(!newTopic)return reply('I’ve discarded that selection. Your existing cart is unchanged.');
    }
    // Check only actual numbered lists, not generic shopping history or photos.
    if(draft||last.includes('You can choose by name or number.')){
      const snapshot=await catalogue();
      const ids=Array.isArray(rows[0]?.product_ids)?rows[0].product_ids as string[]:[];
      const options=ids.map(id=>snapshot.products.find(p=>p.id===id));
      const selection=!draft&&!newTopic?multiReference(originalText,options.every(Boolean)?options as SaleItem[]:[],last):null;
      if(selection?.kind==='invalid')return reply('Which products did you mean? Please choose valid numbers from the latest product list, or tell me their names. Nothing has been added.'+(snapshot.fresh&&options.length>=2&&options.every((p,i)=>p&&last.includes(`${i+1}. ${safe(p.name)} — `)&&last.includes('/shop/'+encodeURIComponent(p.slug)))&&last.includes('You can choose by name or number.')?'\n\n'+options.map((p,i)=>`${i+1}. ${safe(p!.name)} — ${money(p!.price)}\nhttps://decorbykasiwa.co.ke/shop/${encodeURIComponent(p!.slug)}`).join('\n\n')+'\n\nYou can choose by name or number.':''));
      if(draft||selection?.kind==='selected'){
        if(!snapshot.fresh)return reply('I need to refresh the catalogue before confirming these products. Nothing has been added.');
        if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. Nothing has been added.');
        if(!bsuidOnly){const order=await productionCustomerOrder(waId);if(order&&['starting','prompt_sent','review_required'].includes(String(order.status)))return paymentStatus();}
        const initial=!draft;
        if(!draft&&selection?.kind==='selected')draft=makeMultiDraft(selection.ids);
        if(!draft)return reply('Please choose the products again.');
        const currentDraft=draft;
        const products=snapshot.products;
        const selected=currentDraft.items.map(i=>ids.includes(i.productId)?products.find(p=>p.id===i.productId):undefined);
        if(selected.some(p=>!p||!browseInStock(p)))return reply('I can’t confirm availability for every selected product. Choose another product or ask our team to check. Nothing has been added.');
        const labels=selected.map(p=>safe(p!.name));
        const priceGuide=selected.map(p=>{const price=p!.variants?Math.min(...(p!.variantOptions||[]).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).map(v=>v.price)):p!.price;return `${safe(p!.name)} — ${p!.variants?'options from ':''}${money(price)} each`;}).join('\n');
        if(!initial&&/^(?:can i see|show(?: me)?|send(?: me)?|nionyeshe|nitumie) (?:them|both|(?:the |their )?(?:photos?|pictures?|images?)(?: of (?:them|both))?|picha(?: zao)?)[.!?]*$/i.test(originalText))return {reply:labels.join(' and ')+'. These are the catalogue reference photos. Tell me which quantities or options you prefer.',images:productPhotos(selected as SaleItem[],p=>`${safe(p.name)} — https://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`)};
        if(!initial&&currentDraft.items.some(i=>!i.lines.length)&&/\b(?:how much|price|bei|ni ngapi)\b/i.test(originalText))return reply(priceGuide+'\nTell me the quantities and any options you prefer so I can confirm the exact total.');
        const save=async()=>{
          currentDraft.expiresAt=Date.now()+ttl;
          const next=JSON.stringify({query:'',category:null,seen:ids,asked:false,photo:false,multiSelection:currentDraft});
          const saved=await db`UPDATE public.dbk155_wa_shortlists SET browse_context=${next}::jsonb,pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL,pending_purchase_product_id=NULL,pending_purchase_stage=NULL,updated_at=now() WHERE wa_id=${waId} AND product_ids=${JSON.stringify(ids)}::jsonb AND browse_context IS NOT DISTINCT FROM ${raw==null?null:JSON.stringify(raw)}::jsonb AND updated_at>now()-interval '48 hours' RETURNING wa_id`;
          return saved.length===1;
        };
        const pending=currentDraft.items.find(i=>!i.lines.length);
        const index=pending?currentDraft.items.indexOf(pending):-1;
        const item=index>=0?selected[index]!:undefined;
        if(!initial&&pending&&item){
          if(pending.quantity===null){
            const q=multiQuantity(originalText);
            if(q){
              if(q.quantity<1||q.quantity>20)return reply('Please choose between 1 and 20 pieces per product.');
              const targets=q.each?currentDraft.items.filter(i=>i.quantity===null):[pending];
              for(const target of targets){const product=products.find(p=>p.id===target.productId)!;if(!product.variants&&(product.stockQuantity===null||product.stockQuantity<q.quantity))return reply(`I can’t confirm ${q.quantity} × ${safe(product.name)} in stock. Nothing has been added.`);}
              for(const target of targets){const product=products.find(p=>p.id===target.productId)!;target.quantity=q.quantity;if(!product.variants)target.lines=[{variantId:'',quantity:q.quantity}];}
            }
          }else if(item.variants&&pending.offered.length){
            const variants=await variantOptions(item);
            const offered=pending.offered.map(id=>variants.find(v=>v.id===id));
            if(offered.some(v=>!v))return reply('The available options have changed. Please start this selection again. Nothing has been added.');
            const choice=scopedVariantChoice(originalText,item,offered as SalesVariant[],pending.quantity);
            if(choice?.kind==='distribution')return reply(`How many of each ${safe(item.name)} option would you like? ${choice.variants.map(v=>safe(v.label)).join(' and ')}. Total pieces: ${pending.quantity}.`);
            if(choice?.kind==='selected'){
              if(choice.variants.some(x=>x.variant.stockQuantity===null||x.variant.stockQuantity<x.quantity))return reply('I can’t confirm enough stock for those options. Nothing has been added.');
              pending.lines=choice.variants.map(x=>({variantId:x.variant.id,quantity:x.quantity}));
            }
          }
        }
        const next=currentDraft.items.find(i=>!i.lines.length);
        if(next){
          const p=products.find(p=>p.id===next.productId)!;
          let answer=reply(`${initial?'You selected '+labels.join(' and ')+'.\n'+priceGuide+'\n\n':''}How many ${safe(p.name)} would you like?${initial?' You can also tell me how many of each.':''}`);
          if(next.quantity!==null&&p.variants){
            const variants=await variantOptions(p);
            const available=next.offered.length?next.offered.map(id=>variants.find(v=>v.id===id)).filter((v):v is SalesVariant=>!!v):variants.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).slice(0,8);
            if(!available.length||next.offered.length&&available.length!==next.offered.length)return reply('I can’t confirm those options right now. Nothing has been added.');
            const hadOffered=next.offered.length>0;
            next.offered=available.map(v=>v.id);
            answer=reply(`For your ${next.quantity} × ${safe(p.name)}, which option would you like?\n\n${available.map((v,i)=>`${i+1}. ${safe(v.label)} — ${money(v.price)}`).join('\n')}`);
            const photos=variantPhotos(p,available,(product,v)=>`${safe(product.name)} — ${safe(v.label)} — ${money(v.price)}`);
            if(photos.length&&!hadOffered)answer.images=photos;
          }
          if(!await save())return reply('Your selection changed. Please choose the products again. Nothing has been added.');
          return answer;
        }
        // Re-read verified prices and variant stock for every line before the
        // confirmation and again on the subsequent explicit add request.
        const existing=await cart(waId,products);
        if(existing.invalid||existing.lines.length+currentDraft.items.reduce((n,e)=>n+e.lines.length,0)>12||existing.lines.some(l=>currentDraft.items.some(e=>e.productId===l.item.id&&e.lines.some(n=>n.variantId===l.variantId))))return reply('Some selected items are already in your cart, or the cart needs review. Nothing has been changed.\n'+cartSummary(existing));
        const totals=wholesaleProductQuantities([...existing.lines.map(l=>({productId:l.item.id,quantity:l.quantity})),...currentDraft.items.flatMap(entry=>entry.lines.map(l=>({productId:entry.productId,quantity:l.quantity})))]);
        const lines:Array<{productId:string;variantId:string;quantity:number;label:string;subtotal:number}>=[];
        for(const entry of currentDraft.items){
          const p=products.find(p=>p.id===entry.productId)!;
          const variants=p.variants?await variantOptions(p):[];
          for(const l of entry.lines){
            const v=variants.find(v=>v.id===l.variantId);
            const stock=p.variants?v?.stockQuantity:p.stockQuantity;
            if((p.variants&&!v)||(!p.variants&&l.variantId)||stock==null||stock<l.quantity)return reply(`Stock for ${safe(p.name)} has changed. Nothing has been added.`);
            const subtotal=Math.round(whatsappQuantityUnitPrice(p,totals.get(p.id)??l.quantity,v?.price??p.price)*100)*l.quantity;
            if(!Number.isSafeInteger(subtotal)||subtotal<=0)return reply('I can’t verify the selected prices. Nothing has been added.');
            lines.push({...l,productId:p.id,label:safe(p.name)+(v?' ('+safe(v.label)+')':''),subtotal});
          }
        }
        const summary=lines.map(l=>`${l.quantity} × ${l.label} — ${money(l.subtotal/100)}`).join('\n')+`\nSelected items total: ${money(lines.reduce((n,l)=>n+l.subtotal,0)/100)}`;
        const confirm=summary+'\n\nWould you like me to add these items to your cart?';
        const assent=!/[?]/.test(originalText)&&/^(?:yes(?: please)?|ndio|ndiyo|add (?:these|them|all)(?: items)? to (?:my |the )?cart)[.!]*$/i.test(originalText);
        if(initial||!assent||last!==confirm){if(!await save())return reply('Your selection changed. Please choose again.');return reply(confirm);}
        if(existing.invalid||existing.lines.length+lines.length>12||existing.lines.some(l=>lines.some(n=>n.productId===l.item.id&&n.variantId===l.variantId)))return reply('Some selected items are already in your cart, or the cart needs review. Nothing has been changed.\n'+cartSummary(existing));
        if(agent&&lines.some(l=>!l.variantId)&&process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED==='YES'){
          try{
            const live=await getStoreProducts('ecommerce',undefined,true);
            const incomplete=lines.filter(l=>!l.variantId).find(l=>{const p=catalogueItem(live.find(x=>x.id===l.productId));return !p||p.variants;});
            if(incomplete){await refreshProductionCatalogue();await abandon();return reply(`${incomplete.label} needs its current product options confirmed. Please choose that product again. Nothing has been added.`);}
          }catch{return reply('I can’t verify the current product options. Nothing has been added.');}
        }
        if(!bsuidOnly)await cancelProductionQuote(waId);
        // All rows or none: consume the exact draft and insert in one statement.
        // The production webhook already serialises inbound chat per customer.
        const added=await db`WITH dbk200_wanted AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(lines.map(({productId,variantId,quantity})=>({productId,variantId,quantity})))}::jsonb) AS x("productId" text,"variantId" text,quantity int)), claimed AS (
          DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND product_ids=${JSON.stringify(ids)}::jsonb AND browse_context=${JSON.stringify(raw)}::jsonb AND updated_at>now()-interval '48 hours'
          AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders p WHERE p.wa_id=${waId} AND p.checkout_abandoned_at IS NULL AND p.status IN ('quoted','starting','prompt_sent','review_required'))
          AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_cart_items c JOIN dbk200_wanted w ON w."productId"=c.product_id AND w."variantId"=c.variant_id WHERE c.wa_id=${waId})
          AND (SELECT count(*) FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId})+(SELECT count(*) FROM dbk200_wanted)<=12 RETURNING wa_id
        ), inserted AS (INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,variant_id,quantity) SELECT claimed.wa_id,w."productId",w."variantId",w.quantity FROM claimed CROSS JOIN dbk200_wanted w RETURNING product_id) SELECT product_id FROM inserted`.catch(()=>{console.warn('DBK200_MULTI_CART_WRITE_UNCERTAIN');return [];});
        if(added.length!==lines.length)return reply('I couldn’t confirm the cart update. Please review your cart before trying again.');
        return reply(`I've added your selected products.\n${summary}\n\n${cartSummary(await cart(waId,products))}\n\nWould you like to place your order?`);
      }
    }
  }
  if(!visual&&!basketAction&&!requestedEdits&&/^\s*\d{1,2}(?:(?:\s*,\s*(?:and\s+)?|\s+(?:and|na)\s+|\s*&\s*)\d{1,2})+[.!]*$/i.test(originalText)){
    const pending=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
    if(!pending.length)return reply('Which products did you mean? Please choose from the latest product list, or tell me their names. Nothing has been added.');
  }
  if(basketAction?.kind==='choose')return reply(CART_CHOICE);
  // Consent is valid only for the current quote and the immediately preceding,
  // server-generated payment question, never an AI-generated offer.
  const paymentQuestion=(o:FulfilmentOrder)=>{
    const payer=String(o.payer_phone??waId);
    const prefix=o.fulfillment_mode==='delivery'?`Delivery confirmed for ${o.reference} to ${safe(String(o.delivery_location))}, ${safe(String(o.delivery_county))} County. Products: ${money(Number(o.amount_kes)-Number(o.delivery_fee_kes))}. Delivery: ${money(Number(o.delivery_fee_kes))}. Total: ${money(Number(o.amount_kes))}.`:`Collection confirmed for ${o.reference}.`+(agent?' Store collection is free. Total: '+money(Number(o.amount_kes))+'.':'');
    if(agent)return `${prefix} ${o.payer_phone&&payer===waId?'That is your WhatsApp number. ':''}Shall I send an M-Pesa payment prompt for ${money(Number(o.amount_kes))} to ${payer===waId?'your WhatsApp number':displayPayer(payer)}?${payer===waId?'':' Please ensure the phone owner agrees.'}`;
    return payer===waId
      ?`${prefix} Shall I send an M-PESA payment prompt for ${money(Number(o.amount_kes))} to your WhatsApp number? Say “send M-PESA prompt”${process.env.DBK178_ALTERNATE_PAYER_ENABLED==='YES'?' or “use another number”':''}.`
      :`${prefix} Shall I send an M-PESA payment prompt for ${money(Number(o.amount_kes))} to ${displayPayer(payer)}? Please ensure the phone owner agrees. Say “send M-PESA prompt” or “use another number”.`;
  };
  // A concise second question still binds consent to the reference, current
  // delivery location/fee, total and payer. Only server-generated variants count.
  const paymentReminder=(o:FulfilmentOrder)=>{
    const payer=String(o.payer_phone??waId);
    const destination=o.fulfillment_mode==='delivery'?` to ${safe(String(o.delivery_location))}, ${safe(String(o.delivery_county))} County (delivery ${money(Number(o.delivery_fee_kes))})`:' for collection';
    return `For ${o.reference}${destination}, shall I send the M-Pesa prompt for ${money(Number(o.amount_kes))} to ${payer===waId?'your WhatsApp number':displayPayer(payer)} now?${payer===waId?'':' Please confirm the phone owner agrees.'}`;
  };
  const matchesPaymentQuestion=(last:string,o:FulfilmentOrder)=>last===paymentQuestion(o)||(agent&&(last===paymentReminder(o)||
    // In-flight pre-upgrade pickup questions remain valid only for this exact
    // current reference, amount and payer; no old delivery prompt can match.
    o.fulfillment_mode!=='delivery'&&last===paymentQuestion(o).replace(' Store collection is free. Total: '+money(Number(o.amount_kes))+'.','')));
  // Misspelt payment words recover the exact server-owned quote question;
  // never interpret a fuzzy match as explicit financial consent.
  if(!visual&&!basketAction&&!bsuidOnly&&cmd!=='PAY'&&paymentPromptRepair(originalText)){
    const order=await productionCustomerOrder(waId);
    if(order&&['starting','prompt_sent','review_required'].includes(String(order.status)))return paymentStatus();
    if(order?.status==='quoted'&&fulfilmentConfirmed(order)&&new Date(String(order.expires_at)).getTime()>Date.now()&&(!deliveryContext||order.fulfillment_mode==='delivery'&&order.delivery_location===deliveryContext.location&&order.delivery_county===deliveryContext.county)&&(agent||conversation[0]?.staff_review_reason!=='Wholesale enquiry'))return reply(paymentQuestion(order as FulfilmentOrder));
    return reply('Please confirm your items and delivery or collection first. No payment has been requested.');
  }
  // Collection is a fulfilment choice, not a new checkout or payment consent.
  // Reuse the active, already validated pickup quote. The database checks the
  // exact reference and current basket; payProductionCheckout still revalidates
  // live price/stock and requires explicit assent before any STK request.
  if(!visual&&!bsuidOnly&&cmd==='PICKUP'&&!originalText.includes('?')){
    if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate and quantities first. No payment has been requested.');
    const current=await productionCustomerOrder(waId);
    if(current&&['starting','prompt_sent','review_required'].includes(String(current.status)))return paymentStatus();
    // A customer changing from delivery to collection must replace the actual
    // unpaid quote, not merely receive an acknowledgement from the model.
    if(agent&&(deliveryContext||current?.fulfillment_mode==='delivery')&&!(current?.status==='quoted'&&(current.fulfillment_mode??'pickup')==='pickup'&&Date.parse(String(current.expires_at))>Date.now())){
      try{
        if(current?.status==='quoted'&&!await cancelProductionQuote(waId)){
          return reply('I couldn’t change the earlier quote safely. Please check your payment status before trying again. No new payment has been requested.');
        }
        // Once the unpaid quote is cancelled, the old delivery choice must not
        // reappear even if stock validation prevents the replacement quote.
        await clearDelivery();deliveryContext=null;
        const snap=await catalogue();
        if(!snap.fresh)return reply('I’ve removed the earlier delivery quote. I’ll need to refresh the catalogue before confirming collection. No payment has been requested.');
        const c=await cart(waId,snap.products);
        if(c.invalid)return reply('Collection has no delivery fee. '+checkoutCartBlocker(c,snap.products));
        if(!c.lines.length||c.totalMinor%100!==0||c.totalMinor<100||!Number.isSafeInteger(c.totalMinor))return reply('Collection has no delivery fee. Please confirm the items and quantities in your cart first. No payment has been requested.');
        const order=await createProductionCheckout({reference:'DBKWA'+randomUUID().replace(/-/g,'').slice(0,7).toUpperCase(),waId,amountKes:c.totalMinor/100,
          cart:c.lines.map(l=>({productId:l.item.id,variantId:l.variantId,quantity:l.quantity,subtotalMinor:l.subtotalMinor})),fulfillment:'pickup'});
        if(order.status!=='quoted')return paymentStatus();
        const confirmed=await confirmProductionPickup(waId,String(order.reference));
        if(!confirmed)return reply('Your cart or quote has changed. Please review your cart and confirm collection again. No payment has been requested.');
        await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=NULL,pending_purchase_stage=NULL,browse_context=browse_context-'visualSelection' WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL`;
        return reply(paymentQuestion(confirmed));
      }catch(e){
        console.warn('DBK204M_PICKUP_REQUOTE',cleanError(e));
        return reply('I couldn’t verify collection for your current cart. Please review your items and quantities and try collection again. No payment has been requested.');
      }
    }
    if(current?.status==='quoted'&&(current.fulfillment_mode??'pickup')==='pickup'&&new Date(String(current.expires_at)).getTime()>Date.now()){
      try{
        const confirmed=await confirmProductionPickup(waId,String(current.reference));
        if(!confirmed)return reply('Your cart or quote has changed. Please review your cart and check out again. No payment has been requested.');
        await clearDelivery();
        return reply(paymentQuestion(confirmed));
      }catch(e){console.warn('DBK184C_PICKUP_REVIEW',cleanError(e));return reply('I couldn’t confirm collection safely. Please review your cart and try again. No payment has been requested.');}
    }
  }
  // Resume the confirmed collection quote instead of reopening fulfilment.
  // Continuing is not permission to charge, even after a payment question.
  if(agent&&!visual&&!bsuidOnly&&!quoted&&!deliveryContext&&(checkoutIntent(originalText,waId)==='CHECKOUT'||/^(?:kuendelea|endelea|tuendelee|continue|proceed)[.!]*$/i.test(originalText))){
    const o=await productionCustomerOrder(waId);
    if(o?.status==='quoted'&&(o.fulfillment_mode??'pickup')==='pickup'&&fulfilmentConfirmed(o)&&Date.parse(String(o.expires_at))>Date.now())return reply(paymentQuestion(o));
  }
  if(agent&&!visual&&!bsuidOnly&&paymentAssent(originalText)){
    const o=await productionCustomerOrder(waId),last=await recentPaymentReply();
    if(o?.status==='quoted'&&!fulfilmentConfirmed(o)&&Date.parse(String(o.expires_at))>Date.now()&&last.includes(String(o.reference))&&/^Your order total is KES /.test(last)&&/collect from our store/i.test(last))return reply('Will you collect from our store or would you prefer delivery? No payment has been requested.');
  }
  // Read-only status of the actual payment destination, not a shopping request.
  if(!visual&&!bsuidOnly&&(agent&&agentPlan?.action==='payment_recipient'||/\b(?:which|what|gani|wapi|number|namba|simu|phone)\b/i.test(text)&&/\b(?:prompt|stk|mpesa|m-pesa|umetuma|sent|tuma)\b/i.test(text)&&/\b(?:which|what|gani|wapi|sent|umetuma)\b/i.test(text))){
    const o=await productionCustomerOrder(waId);
    if(o&&['starting','prompt_sent','review_required','paid','failed'].includes(String(o.status))){
      const payer=String(o.payer_phone||'');
      if(phone.test(payer))return reply(`The payment request for ${safe(String(o.reference))} is linked to ${displayPayer(payer)}. ${o.status==='paid'?'Payment is verified.':o.status==='failed'?'That attempt failed. We can review your order before trying again.':'Please don’t pay again until we confirm its status.'}`);
    }
  }
  if(agent&&!visual&&!bsuidOnly&&promptReceived(originalText)){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required','paid','failed'].includes(String(o.status)))return reply(o.status==='paid'?`Payment of ${money(Number(o.amount_kes))} for ${safe(String(o.reference))} is verified.`:o.status==='failed'?'That payment attempt did not complete. Let’s check your order before trying again.':o.status==='prompt_sent'?'Thanks! Complete the payment on your phone. I’ll confirm once payment is verified.':'I’m checking the status of your earlier payment. Please don’t pay again until it is verified.');}
  let expectedPayment:{reference:string;payer:string}|undefined;
  const contextualSend=agent&&!visual&&!bsuidOnly&&naturalPromptAssent(originalText);
  const uncertainConsent=agent&&!visual&&!bsuidOnly&&!quoted&&clearInstruction(originalText)&&(paymentAcknowledgement(originalText)||agentPlan?.action==='payment_consent');
  const useOwn=!visual&&/^(?:use (?:my|this|the) (?:whatsapp )?number|use my whatsapp|same number|this number)[.!]?$/i.test(text);
  const awaitingPayer=!literalStockTarget&&agentPlan?.action!=='stock'&&!visual&&!bsuidOnly&&!basketAction&&!/^(?:SEARCH\b|PRODUCTS$|SHOP$|PICKUP$|CHECKOUT$|CHECK OUT$)/.test(cmd)&&await recentPaymentReply()===PAYER_INPUT;
  if(!visual&&!bsuidOnly&&(awaitingPayer||cmd==='PAY_OTHER_PHONE'||cmd==='PAY_PHONE'||alternatePayerRequest(text)||useOwn||cmd==='PAY'||paymentAssent(text)||contextualSend||uncertainConsent)){
    const last=await recentPaymentReply();
    const selecting=alternatePayerRequest(text)||useOwn||cmd==='PAY_OTHER_PHONE'||last===PAYER_INPUT;
    const order=await productionCustomerOrder(waId);
    const active=order&&['starting','prompt_sent','review_required'].includes(String(order.status));
    if(active&&(selecting||cmd==='PAY'||cmd==='PAY_PHONE'||contextualSend||uncertainConsent)){
      // An explicit alternative-payer request may reconcile the old attempt once.
      // Only a terminal provider outcome releases it; never charge here.
      if(agent&&!quoted&&selecting&&clearInstruction(originalText)&&(alternatePayerRequest(text)||cmd==='PAY_OTHER_PHONE')){
        try{await reviewCustomerPayment(waId);const latest=await productionCustomerOrder(waId);if(latest?.status==='failed'||latest?.status==='cancelled')return reply('The earlier payment did not complete. Your cart is still saved. Shall I confirm the total again before we use the other number?');}catch{/* Keep the existing payment lock. */}
      }
      return paymentStatus();
    }
    const ready=order?.status==='quoted'&&fulfilmentConfirmed(order)&&new Date(String(order.expires_at)).getTime()>Date.now()&&(!deliveryContext||order.fulfillment_mode==='delivery'&&order.delivery_location===deliveryContext.location&&order.delivery_county===deliveryContext.county);
    if(selecting||(cmd==='PAY_PHONE'&&ready)){
      if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first.');
      if(!ready||!order)return reply('Please confirm your order and collection method before choosing the payment number.');
      if(process.env.DBK178_ALTERNATE_PAYER_ENABLED!=='YES'&&!useOwn&&cmd!=='PAY_PHONE')return reply('Alternative M-PESA numbers are temporarily handled by our sales team. You can use your WhatsApp number instead.');
      if(alternatePayerRequest(text))return reply(PAYER_INPUT);
      const payer=useOwn?waId:payerNumber(text);
      if(!payer||(awaitingPayer&&!useOwn&&!/^(?:\+?254|0)[17](?:[ -]?\d){8}$/.test(text.trim())))return reply(PAYER_INPUT);
      try{return reply(paymentQuestion(await selectProductionPayer(waId,String(order.reference),payer) as {reference:unknown;amount_kes:unknown;payer_phone?:unknown}));}
      catch{return reply('I could not update the payment number safely. Please review your order or ask our team for help.');}
    }
    if(ready&&order&&(cmd==='PAY'||paymentAssent(text)||contextualSend)){
      const payer=String(order.payer_phone??waId);
      if(matchesPaymentQuestion(last,order)&&(!agent||clearInstruction(originalText))&&(!quoted||quoted.role==='assistant'&&quoted.text===last)){
        expectedPayment={reference:String(order.reference),payer};cmd='PAY';
      }else if(cmd==='PAY'||contextualSend)return reply(paymentQuestion(order as {reference:unknown;amount_kes:unknown;payer_phone?:unknown}));
    }
    if(ready&&order&&uncertainConsent&&!expectedPayment&&matchesPaymentQuestion(last,order))return reply(paymentReminder(order));
    if(agent&&contextualSend&&!expectedPayment&&!quoted&&order?.status==='quoted')cmd='CHECKOUT';
  }
  // An answer to an older quoted message must not confirm a different current prompt.
  if(!visual&&quoted&&paymentAssent(text)&&!(quoted.role==='assistant'&&quoted.text===await previousReply())){
    const current=bsuidOnly?null:await productionCustomerOrder(waId);
    if(current?.status==='quoted'&&fulfilmentConfirmed(current)&&Date.parse(String(current.expires_at))>Date.now())return reply(paymentQuestion(current));
    return reply('I see you’re replying to an earlier message. What would you like me to do with it?');
  }
  // A yes to the exact server-generated cart question opens a quote, never an STK.
  if(!visual&&!bsuidOnly&&paymentAssent(text)&&cmd!=='PAY'){
    const last=await previousReply();
    if(agent&&last==='The earlier payment did not complete. Your cart is still saved. Shall I confirm the total again before we use the other number?')cmd='CHECKOUT';
    else if((last.startsWith("I've added " )||last.startsWith("Updated your "))&&(last.includes('Would you like to place your order?')||agent&&last.includes('Would you like to keep shopping or place your order?')))cmd='CHECKOUT';
    else if(last.startsWith('Your order total is '))return reply('Would you prefer store collection or delivery?');
    else if(last.startsWith('Delivery options for '))return reply('Would you prefer standard delivery or store collection?'+(deliveryContext?.county==='Nairobi'?' I can also help with a rider quote.':''));
  }
  // Do not move a pending, ambiguous purchase into delivery/checkout against an older basket.
  if(!visual&&!basketAction&&(/^(?:CHECKOUT|CHECK OUT)$/.test(cmd)||/\b(?:nataka kuorder|i want to order|i want to buy)\b.{0,45}\b(?:delivery|deliver)\b/i.test(originalText))){
    const prior=await readBrowse();const request=prior.state?.naturalRequest;
    if(request&&request.expiresAt>Date.now()&&request.expiresAt<=Date.now()+CHECKOUT_CONTEXT_MS&&prior.ids.length>1&&prior.ids.length<=4){
      const order=bsuidOnly?null:await productionCustomerOrder(waId);
      if(order&&['starting','prompt_sent','review_required'].includes(String(order.status)))return paymentStatus();
      return reply(`Which design did you mean? ${/\b(?:delivery|deliver)\b/i.test(originalText)?'Yes, we can check delivery options. ':''}Please choose the design for your ${request.quantity} ${request.colour?safe(request.colour)+' ':''}pieces first. Nothing new has been added or charged.`);
    }
  }
  // A published timing policy is informational; it does not promise an order-specific date.
  if(!visual&&/\b(?:deliver(?:y|ed)?|shipping)\b/i.test(text)&&/\b(?:how long|how soon|when|delivery time|how many days|timeline|takes?)\b/i.test(text)&&!/(?:order|my parcel|track|tracking)\b/i.test(text)){
    const timing=deliveryTiming((await getPublishedKnowledge()).delivery);
    if(timing)return reply(timing);
  }
  // Published standard rates are authoritative only after the separate settlement activation gate.

  if(agent&&!expectedPayment&&!visual&&!quoted&&!bsuidOnly&&clearInstruction(originalText)&&/^(?:nataka kulipa(?: mfanye delivery)?|nataka kulipia|i want to pay|i need to pay)[.!]*$/i.test(originalText)&&!payerNumber(originalText))cmd='CHECKOUT';
  const generalDeliveryEnquiry=!visual&&(deliveryEnquiry(originalText)||agent&&agentPlan?.action==='delivery_enquiry');
  const deliveryCommand=!visual&&((combinedDeliveryPayment&&!deliveryContext)||/^(DELIVERY QUOTE|QUOTE DELIVERY)$/.test(cmd)||/^(?:(?:i (?:want|need|prefer|would like)|nataka|naomba) )?delivery(?: please)?[.!]?$/i.test(text));
  const lastForLocation=!visual&&!deliveryCommand&&!basketAction&&!requestedEdits&&(/^[\p{L}][\p{L}\s.'’,-]{0,69}$/u.test(text)||deliveryAssent(text)||deliveryRejection(text))?await previousReply():'';
  const unresolvedTown=deliveryContext&&!deliveryContext.county&&deliveryContext.location!=='Delivery address pending'?deliveryContext.location:null;
  const pendingCounty=deliveryContext?.countyConfirmation;
  const pendingFresh=!!pendingCounty&&pendingCounty.expiresAt>Date.now()&&counties.includes(pendingCounty.county);
  const legacyCounty=unresolvedTown&&!pendingCounty?countyFromDeliveryQuestion(lastForLocation,unresolvedTown):null;
  // The pending stage is stored in Neon, not inferred from a fixed wording.
  // Only assent to the most recent accepted question can confirm the destination.
  const matchingQuestion=pendingFresh&&(lastForLocation===pendingCounty!.prompt||countyFromDeliveryQuestion(lastForLocation,unresolvedTown||'')===pendingCounty!.county);
  const sameNamePending=!!(agent&&deliveryContext?.locationKind==='ambiguous'&&pendingFresh&&matchingQuestion);
  const nameReply=namedCountyLocation(originalText);
  const sameNameChoice=sameNamePending&&!visual&&!basketAction&&!requestedEdits&&!quoted
    ?(deliveryAssent(originalText)||/^(?:the )?(?:town|city|town centre|city centre|cbd)[.!]*$/i.test(originalText)||nameReply?.county===pendingCounty!.county&&nameReply.kind!=='county'?'locality':deliveryRejection(originalText)||/^(?:the )?county[.!]*$/i.test(originalText)||nameReply?.county===pendingCounty!.county&&nameReply.kind==='county'?'county':null):null;
  const scopeQuestion=!!(agent&&deliveryContext?.county&&!specificDeliveryLocation(deliveryContext)&&lastForLocation.startsWith('Which town or area in '));
  const suggested=matchingQuestion&&!sameNamePending?pendingCounty!.county:legacyCounty;
  const countyAnswer=!visual&&unresolvedTown&&!/[?]/.test(text)
    ?text.replace(/^(?:yes|yeah|sure|ndio|ndiyo|sawa)[,\s]+/i,'').trim():'';
  const explicitCounty=countyAnswer&&counties.find(c=>c.toLowerCase()===countyAnswer.toLowerCase().replace(/ county[.!]?$/,'').replace(/[.!]+$/,'').trim());
  const confirmedCounty=explicitCounty||(suggested&&deliveryAssent(text)?suggested:null);
  const bareLocation=deliveryLocation(text,true);
  const countyUpdate=/^(?:add|set|change|update)(?: to)?(?: my)?(?: delivery)?(?: location| county)?(?: to)?\s+(.+?)(?: to my delivery location(?: for my order)?)?$/i.exec(text);
  const repeatedCounty=!!deliveryContext&&!!bareLocation&&!!knownCounty(bareLocation)&&counties.includes(knownCounty(bareLocation)!);
  const currentLocationQuestion=scopeQuestion||matchingQuestion||!!legacyCounty||(lastForLocation===DELIVERY_QUESTION||lastForLocation===deliveryQuestion)||lastForLocation==='Yes, we deliver. Which town or area are you in?'||lastForLocation==='Ndiyo, tunafanya delivery. Uko town gani?'||lastForLocation.startsWith('I couldn’t identify that town')||lastForLocation.startsWith('Which county is ')||lastForLocation.startsWith('Thanks for clarifying. Which county is ')||lastForLocation.startsWith('Please confirm the town or area and its correct county')||lastForLocation.startsWith('Which county should I use for ')||lastForLocation.endsWith('Please also share your specific town or area and county.')||lastForLocation.startsWith('Your order total is ')||lastForLocation==='Would you prefer store collection or delivery?';
  const awaitingCounty=scopeQuestion||sameNamePending||(!agent||currentLocationQuestion)&&!!(deliveryContext?.awaitingLocationUntil&&deliveryContext.awaitingLocationUntil>Date.now())||(lastForLocation===DELIVERY_QUESTION||lastForLocation===deliveryQuestion)||lastForLocation.startsWith('I couldn’t identify that town')||lastForLocation.startsWith('Please confirm the town or area and its correct county')||lastForLocation.startsWith('Which county should I use for ')||lastForLocation.endsWith('Please also share your specific town or area and county.')||!!suggested||((lastForLocation.startsWith('Your order total is ')||lastForLocation==='Would you prefer store collection or delivery?')&&!!bareLocation);
  if(!visual&&!basketAction&&!requestedEdits&&unresolvedTown&&!sameNameChoice&&!confirmedCounty&&deliveryAssent(text)&&(!agent||currentLocationQuestion)){
    // A missing, expired or superseded question is not consent to anything.
    return reply(pendingFresh?pendingCounty!.prompt:`Which county is ${safe(unresolvedTown)} in? I still have your delivery request. No payment has been requested.`);
  }
  if(!visual&&!basketAction&&!requestedEdits&&unresolvedTown&&!sameNameChoice&&deliveryRejection(text)&&(matchingQuestion||legacyCounty)){
    deliveryContext={location:unresolvedTown,county:''};
    await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
    return reply(`Thanks for clarifying. Which county is ${safe(unresolvedTown)} in?`);
  }
  const explicitNewLocation=agent&&!quoted&&!visual&&clearInstruction(originalText)&&/^(?:(?:niko|nko)\s+(?:hapa\s+)?|(?:i am|i'm)\s+(?:in|at)\s+|(?:my location|delivery address) is\s+)(.+?)[.!]*$/i.exec(originalText);
  let location=visual||literalStockTarget||agentPlan?.action==='stock'||(!confirmedCounty&&(deliveryAssent(text)||deliveryRejection(text)))?null:confirmedCounty||(explicitNewLocation&&(currentLocationQuestion||knownCounty(explicitNewLocation[1])||agentPlan?.action==='delivery'||/^(?:niko|nko) hapa |^(?:my location|delivery address) is /i.test(originalText))?observedLocation(originalText,explicitNewLocation[1]):null)||(deliveryContext&&countyUpdate&&knownCounty(countyUpdate[1])?countyUpdate[1]:null)||deliveryLocation(text,(awaitingCounty||repeatedCounty)&&!['PICKUP','PAY','CHECKOUT','PAY_PHONE','PAY_OTHER_PHONE'].includes(cmd));
  if(agent&&location&&deliveryContext?.locationKind==='locality'&&namedCountyLocation(location)?.kind==='bare'&&namedCountyLocation(location)?.county===deliveryContext.county&&namedCountyLocation(deliveryContext.location)?.county===deliveryContext.county)location=deliveryContext.location+', '+deliveryContext.county;
  if(sameNameChoice)location=sameNameChoice==='locality'?pendingCounty!.county+', '+pendingCounty!.county:pendingCounty!.county+' County';
  // A locality can be supplied after a county-only answer without repeating
  // the county. Only bind a literal customer answer, and never override a known conflicting county.
  if(agent&&location&&!sameNameChoice&&(scopeQuestion||sameNamePending)&&!location.includes(',')&&bareLocation&&location===bareLocation){
    const supplied=scopeQuestion?deliveryContext!.county:pendingCounty!.county;
    const identity=namedCountyLocation(location),inferred=knownCounty(location);
    if((!identity||identity.kind!=='county')&&(!inferred||inferred===supplied))location=location+', '+supplied;
  }
  if(!visual&&deliveryContext&&/^(?:add to county|change county|update county|set county)[.!]?$/i.test(text))return reply('Which county should I use for '+safe(deliveryContext.location)+'?');
  if(location&&deliveryContext&&(!agent||!sameNamePending&&!scopeQuestion&&deliveryContext.locationKind!=='ambiguous'&&!!unresolvedTown)&&!location.includes(',')&&counties.includes(knownCounty(location)||'')&&(/county$/i.test(location)||counties.some(c=>c.toLowerCase()===location!.toLowerCase()))){
    const c=knownCounty(location)!;
    if(deliveryContext.location!=='Delivery address pending'&&(!deliveryContext.county||deliveryContext.county===c))location=deliveryContext.location+', '+c;
  }
  const method=!visual&&deliveryContext?.county?(deliveryMethod(text)||((combinedDeliveryPayment||deliveryCommand)&&!deliveryContext.method?'standard delivery':null)||(/^(?:i (?:prefer|want|choose|would like) )?delivery to /i.test(text)&&location&&location.toLowerCase()===deliveryContext.location.toLowerCase()?'standard delivery':null)):null;
  const referencedDelivery=!!location&&/^(?:i (?:want|need|would like)|nataka) (?:these|those|this|them|hizi|hizo)\b/i.test(text);
  // A location enquiry before a cart exists is still a shopping stage. Store it
  // before sending the question, rather than trying to recover model wording.
  if(generalDeliveryEnquiry&&!location&&!method&&!basketAction&&!requestedEdits){
    if(deliveryContext?.county){const fee=countyDeliveryFee((await getPublishedKnowledge()).delivery,deliveryContext.county);if(fee!==null)return reply(`Delivery to ${safe(deliveryContext.location)} (${deliveryContext.county} County) is ${money(fee)}. Would you like delivery for your items?`);}
    deliveryContext={location:'Delivery address pending',county:'',awaitingLocationUntil:Date.now()+CHECKOUT_CONTEXT_MS};
    await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
    return reply(/\b(?:mnafanya|mnadeliver|mna|mnaleta|je)\b/i.test(originalText)?'Ndiyo, tunafanya delivery. Uko town gani?':'Yes, we deliver. Which town or area are you in?');
  }
  if(deliveryCommand||location||method){
    let activeDeliveryCheckout=false;
    let checkoutReference:string|undefined;
    if(!bsuidOnly){
      const o=await productionCustomerOrder(waId);
      if(o&&['starting','prompt_sent','review_required'].includes(String(o.status))){if(agent&&location){deliveryContext={location,county:'',awaitingLocationUntil:Date.now()+CHECKOUT_CONTEXT_MS};await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;return reply('I’ve noted the new destination. Your earlier payment is still being checked; I can’t change that order or request another payment until its status is confirmed.');}return reply('Your payment is still being checked. Please do not pay again. Our team can help with delivery once the payment status is confirmed.');}
      const expiry=Date.parse(String(o?.expires_at||''));
      // The 10-minute financial quote remains unchanged. Resume a recent
      // checkout using its durable basket and obtain a fresh verified quote.
      const related=agent&&!!location||awaitingCounty||deliveryCommand||!!location&&lastForLocation.includes(String(o?.reference||'!'))||!!confirmedCounty&&pendingFresh&&pendingCounty?.checkoutReference===o?.reference;
      activeDeliveryCheckout=o?.status==='quoted'&&Number.isFinite(expiry)&&(expiry>Date.now()||(related&&expiry>Date.now()-CHECKOUT_CONTEXT_MS));
      if(activeDeliveryCheckout&&o)checkoutReference=String(o.reference);
      if(o?.status==='quoted'&&fulfilmentConfirmed(o)&&!await suspendProductionPickup(waId,String(o.reference)))return paymentStatus();
      if(agent&&location&&o?.status==='quoted'&&o.fulfillment_mode==='delivery'&&String(o.delivery_location).toLowerCase()!==location.toLowerCase()){await cancelProductionQuote(waId);activeDeliveryCheckout=false;checkoutReference=undefined;}
    }
    if(method&&deliveryContext&&/^(?:standard delivery|county delivery)$/.test(method)){
      const knowledge=await getPublishedKnowledge();
      if(countyDeliveryFee(knowledge.delivery,deliveryContext.county)!==null){
        // The saved county remains intact. Checkout below computes the cart total.
        deliveryContext={location:deliveryContext.location,county:deliveryContext.county,...(deliveryContext.locationKind?{locationKind:deliveryContext.locationKind}:{})};
        await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,staff_review_reason=CASE WHEN staff_review_reason='Delivery quote' THEN NULL ELSE staff_review_reason END,updated_at=now() WHERE wa_id=${waId}`;
        cmd='CHECKOUT';
      }else{await flagReview('Delivery quote');return reply('I don’t have a verified standard delivery rate for that county yet. Our team can check it. No payment has been requested.');}
    }else if(method&&deliveryContext){
      if(/rider/i.test(method)&&deliveryContext.county!=='Nairobi')return reply(`Rider delivery is available within Nairobi only. For ${safe(deliveryContext.location)}, you can choose standard delivery or store collection.`);
      deliveryContext={...deliveryContext,method};
      await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,staff_review_reason=CASE WHEN staff_review_reason='Wholesale enquiry' THEN staff_review_reason ELSE 'Delivery quote' END,updated_at=now() WHERE wa_id=${waId}`;
      return reply(`I’ve flagged your ${safe(method)} request for ${safe(deliveryContext.location)} for our team to confirm the final fee and total. You can keep shopping or choose collection instead. No payment has been requested.`);
    }
    if(!(method&&cmd==='CHECKOUT')){
      if(!location){
        if(!deliveryContext){deliveryContext={location:'Delivery address pending',county:'',awaitingLocationUntil:Date.now()+CHECKOUT_CONTEXT_MS};await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;}
        return reply(deliveryQuestion);
      }
      const named=agent?namedCountyLocation(location):null;
      if(named&&(named.kind==='county'||named.kind==='bare'&&named.county!=='Nairobi')){
        const county=named.county;
        const prompt=named.kind==='county'?`Which town or area in ${county} County should we deliver to? You can send just the name.`:`Got it 😊 Is the delivery to ${county} town? If it’s another area in the county, just let me know.`;
        deliveryContext=named.kind==='county'?{location:county,county,locationKind:'county',awaitingLocationUntil:Date.now()+CHECKOUT_CONTEXT_MS}:{location:county,county:'',locationKind:'ambiguous',countyConfirmation:{county,prompt,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS,...(checkoutReference?{checkoutReference}:{})}};
        await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
        return reply(prompt);
      }
      const county=knownCounty(location);
      if(!county){
        if(location.includes(',')){deliveryContext={location:location.split(',')[0].trim(),county:''};await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;return reply('Please confirm the town or area and its correct county, e.g. Kikuyu, Kiambu. No delivery fee has been confirmed.');}
        const ambiguous=/^thika$/i.test(location);
        const suggestion=ambiguous?null:await suggestDeliveryCounty(location,counties);
        const county=suggestion&&counties.includes(suggestion)?suggestion:null;
        if(!county&&aiMessageBlocked())await flagReview('Delivery quote');
        const prompt=county?`${safe(location)} is in ${county} County. Is this the delivery area for your order?`:ambiguous?'Please confirm the town or area and its correct county: Kiambu or Muranga for Thika.':'I couldn’t identify that town confidently. Which county is it in?';
        deliveryContext={location,county:'',...(county?{countyConfirmation:{county,prompt,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS,...(checkoutReference?{checkoutReference}:{})}}:{})};
        await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
        return reply(prompt);
      }
      const resolvedLocation=location.split(',')[0].trim();
      const identity=namedCountyLocation(resolvedLocation);
      const isNamedLocality=agent&&identity?.county===county&&(identity.kind==='locality'||identity.kind==='bare'&&location.includes(','));
      deliveryContext={location:resolvedLocation,county,...(isNamedLocality?{locationKind:'locality' as const}:{}),...(deliveryContext?.county===county&&deliveryContext.location.toLowerCase()===resolvedLocation.toLowerCase()&&deliveryContext.method?{method:deliveryContext.method}:{})};
      await db`UPDATE public.dbk36_wa_conversations SET delivery_context=${JSON.stringify(deliveryContext)}::jsonb,staff_review_reason=CASE WHEN staff_review_reason='Wholesale enquiry' THEN staff_review_reason WHEN ${!!deliveryContext.method} THEN 'Delivery quote' WHEN staff_review_reason='Delivery quote' THEN NULL ELSE staff_review_reason END,updated_at=now() WHERE wa_id=${waId}`;
      const knowledge=await getPublishedKnowledge();
      const fee=countyDeliveryFee(knowledge.delivery,county);
      const rate=fee===null?'No fixed rate confirmed in our published delivery policy.':`Standard delivery — ${money(fee)}`;
      // A text reference to the existing shortlist is not an unidentified photo.
      const previousProducts=await readBrowse();
      const pendingEnquiry=!!(Number(conversation[0]?.delivery_context?.awaitingLocationUntil)>Date.now());
      if(!activeDeliveryCheckout&&fee!==null&&previousProducts.ids.length&&(pendingEnquiry||referencedDelivery||!!confirmedCounty)){
        const snapshot=await catalogue();const items=previousProducts.ids.map(id=>snapshot.products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p);
        if(snapshot.fresh&&items.length===previousProducts.ids.length){
          const next=items.length===1?`How many ${safe(items[0].name)} would you like?`:`Which of these would you like delivered: ${items.map(p=>safe(p.name)).join(', ')}?`;
          if(items.length===1)await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${items[0].id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
          return reply(`Delivery to ${safe(resolvedLocation)} (${county} County) is ${money(fee)}. ${next}`);
        }
      }
      if(referencedDelivery&&!previousProducts.ids.length)await flagReview('Photo and delivery request');
      const specificLocation=specificDeliveryLocation(deliveryContext);
      // During an active checkout, a confirmed destination selects standard
      // delivery by default. Display the verified fee and combined total in the
      // payment question; never send STK until the customer explicitly agrees.
      if(activeDeliveryCheckout&&!referencedDelivery&&!visual&&!bsuidOnly&&!deliveryContext.method&&specificLocation&&fee!==null&&deliveryPaymentsEnabled()&&!/[?]/.test(text)&&!/\b(?:how much|what is|cost|price|can you|could you|do you|will you|not|instead|rider)\b/i.test(text)){
        cmd='CHECKOUT';
      }else return reply((referencedDelivery?'Please confirm the products and quantity of each item so our team can prepare the correct order. No items have been added from the photos alone.\n\n':'')+`Delivery options for ${safe(deliveryContext.location)}${deliveryContext.location.toLowerCase()===county.toLowerCase()?'':` (${county} County)`}:\n${rate}\nStore collection — free${county==='Nairobi'?'\nYou can also ask our team for a rider quote.':''} Which would you prefer? ${fee===null?'Our team will need to confirm the delivery rate.':deliveryPaymentsEnabled()?'Choose standard delivery and I’ll confirm your total before payment.':'Standard delivery payment is not yet available in this chat. You can complete delivery checkout on our website.'}${!specificLocation?' Please also share your specific town or area and county.':''}`);
    }
  }

  let {products,fresh}=await catalogue();
  let refreshed=false;
  // A bounded recovery uses the exact service behind /api/catalog and persists
  // via the existing gated cache refresh, so later shortlist selections resolve.
  async function recoverCatalogue(){
    if(refreshed||process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED!=='YES')return;
    refreshed=true;
    try{await refreshForDiscovery();const current=await catalogue();if(current.fresh){products=current.products;fresh=true;}}
    catch{console.warn('DBK183G_CATALOGUE_RECOVERY_UNAVAILABLE');}
  }
  async function websiteDiscovery(queries:string[]):Promise<Answer|null>{
    const found=await searchPublicStorefront(queries,catalogueItem);
    if(!found.length)return null;
    // Website-only results must not become a selectable shortlist. The internal
    // catalogue/checkout validation remains the sole authority for orders.
    await clearPending();await clearPurchase();if(!(visual&&portraitCarry))await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
    const label=(p:SaleItem)=>safe(p.name)+'\nhttps://www.decorbykasiwa.co.ke/shop/'+encodeURIComponent(p.slug);
    return {reply:'I found a few options on our website. I can’t confirm live stock or pricing here yet, but you can open the links to check:\n\n'+found.map(label).join('\n\n'),images:found.flatMap(p=>p.imageUrl?[{url:p.imageUrl,caption:label(p)+' — availability not confirmed'}]:[])};
  }
  if(requestedEdits){
    const rows=await db`SELECT product_id,quantity,variant_id FROM public.dbk36_wa_cart_items WHERE wa_id=${waId} ORDER BY created_at ASC,product_id ASC,variant_id ASC LIMIT 12`;
    const entries=rows.map((r,i)=>{const p=products.find(x=>x.id===r.product_id),v=p?.variantOptions?.find(x=>x.id===r.variant_id);return {position:i+1,label:p?`${p.name}${v?' ('+v.label+')':''}`:'Unavailable item'};});
    if(confirmedCartEdit){
      const exact=entries.filter(e=>e.label===confirmedCartEdit!.label);
      if(exact.length!==1||Number(rows[exact[0].position-1].quantity)!==confirmedCartEdit.oldQuantity)return reply('Your cart has changed since I asked. Please review it before making another edit. Nothing has changed.');
      requestedEdits=[{target:String(exact[0].position),quantity:confirmedCartEdit.quantity,operation:'set'}];
    }
    const resolved=requestedEdits.map(e=>({e,position:e.target==='@single'?(entries.length===1?1:null):cartTarget(e.target,entries)}));
    // Bare new-product requests still go to catalogue discovery. If any named item is already in the basket, never silently add the others.
    if(agent&&!confirmedCartEdit&&resolved.every(r=>r.position===null)&&requestedEdits.length===1&&requestedEdits[0].operation==='add'){
      const prior=await readBrowse();const active=products.find(p=>p.id===prior.ids[0]&&prior.ids.length===1&&p.variants);
      const pending=await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`;
      const pendingVariant=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
      const last=await recentActionReply();
      if(active&&(pending[0]?.pending_purchase_product_id===active.id||pendingVariant[0]?.pending_variant_product_id===active.id)&&last.includes('Nothing has been added.')&&last.includes('Available options:')){
        return reply(`I haven’t added the ${safe(active.name)} yet. I understand you want ${requestedEdits[0].quantity} more ${safe(requestedEdits[0].target)}. Please confirm the final quantities for each colour so I don’t add the wrong items. Your cart is unchanged.`);
      }
    }
    if(resolved.some(r=>r.position!==null)||requestedEdits.some(e=>e.operation!=='set'||e.target==='@single')){
      if(!fresh)return reply('I need to refresh current stock before changing your cart. Nothing has changed.');
      if(resolved.some(r=>r.position===null)||new Set(resolved.map(r=>r.position)).size!==resolved.length)return reply('Please specify the cart item numbers or exact names for each quantity change. Nothing has changed.\n'+cartSummary(await cart(waId,products)));
      if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
      const updates:Array<{productId:string;variantId:string;oldQuantity:number;quantity:number}>=[];
      for(const {e,position} of resolved){const row=rows[position!-1],item=products.find(p=>p.id===row.product_id),oldQuantity=Number(row.quantity);if(!item)return reply('That item needs a stock check before changing its quantity. Nothing has changed.');
        const variantId=String(row.variant_id||''),v=variantId?(await variantOptions(item)).find(x=>x.id===variantId):undefined;
        const stock=variantId?v?.stockQuantity:item.stockQuantity;
        if(!Number.isSafeInteger(e.quantity)||e.quantity<1||e.quantity>20)return reply('Please choose a quantity between 1 and 20. Nothing has changed.');
        const quantity=e.operation==='set'?e.quantity:e.operation==='add'?oldQuantity+e.quantity:oldQuantity-e.quantity;
        if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20||stock==null||quantity>stock)return reply('Please choose an available quantity between 1 and 20. To remove a line completely, say remove item '+position+'. Nothing has changed.');
        updates.push({productId:item.id,variantId,oldQuantity,quantity});
      }
      if(!bsuidOnly)await cancelProductionQuote(waId);
      // Compare-and-set every requested line in one statement. A changed row aborts the entire batch.
      const changed=await db`WITH requested AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS x("productId" text,"variantId" text,"oldQuantity" integer,quantity integer)), locked AS MATERIALIZED (
        SELECT c.product_id,c.variant_id,c.quantity FROM public.dbk36_wa_cart_items c JOIN requested r ON r."productId"=c.product_id AND r."variantId"=c.variant_id AND r."oldQuantity"=c.quantity WHERE c.wa_id=${waId} FOR UPDATE OF c
      ), applied AS (UPDATE public.dbk36_wa_cart_items c SET quantity=r.quantity,updated_at=now() FROM requested r WHERE c.wa_id=${waId} AND c.product_id=r."productId" AND c.variant_id=r."variantId" AND c.quantity=r."oldQuantity" AND (SELECT count(*) FROM locked)=(SELECT count(*) FROM requested) RETURNING c.product_id) SELECT product_id FROM applied`;
      if(changed.length!==updates.length)return reply('Your cart changed while I was updating it. Please review it and try again.');
      await resetCartChoices();
      if(agent)console.info('DBK204G_CART_EDIT',{source:'verified',lines:updates.length});
      const c=await cart(waId,products);
      return reply('Updated your quantities.\n'+cartSummary(c)+'\n\n'+(agent?'Would you like to keep shopping or place your order?':CART_MENU+'\nTo adjust quantities, say “change item 1 to 3”.'));
    }
  }
  if(basketAction){
    const rows=await db`SELECT product_id,quantity,variant_id FROM public.dbk36_wa_cart_items WHERE wa_id=${waId} ORDER BY created_at ASC,product_id ASC,variant_id ASC LIMIT 12`;
    const entries=rows.map((r,i)=>{
      const p=products.find(x=>x.id===r.product_id),v=p?.variantOptions?.find(x=>x.id===r.variant_id);
      return {position:i+1,id:String(r.product_id),variantId:String(r.variant_id||''),label:p?`${safe(p.name)}${v?` (${safe(v.label)})`:r.variant_id?' (option unavailable)':''}`:'Unavailable catalogue item',quantity:Number(r.quantity)};
    });
    const display=async()=>{
      const current=await cart(waId,products);
      return entries.length?'Current cart:\n'+entries.map(e=>{const line=current.lines.find(l=>l.item.id===e.id&&l.variantId===e.variantId);return `${e.position}. ${e.label} × ${e.quantity}${line&&fresh?' — '+money(line.subtotalMinor/100):' — needs stock/price check'}`;}).join('\n')+(fresh&&!current.invalid?`\nCart total: ${money(current.totalMinor/100)}`:'\nTotal requires current stock and price confirmation.'):'Your cart is empty.';
    };
    if(basketAction.kind==='view')return reply(await display()+(entries.length?'\n\n'+CART_MENU:'')+await paymentCartWarning());
    const positions=basketAction.kind==='remove'?cartRemovalPositions(basketAction.target||''):null;
    if(positions){
      // Resolve all indexes against stored rows, including lines whose stock
      // or price is unverified. Removal never needs to verify their selling price.
      if(!fresh||positions.some(n=>!entries.some(e=>e.position===n)))return reply('Please choose valid cart item numbers. Nothing has changed.\n'+await display());
      const targets=positions.map(n=>entries.find(e=>e.position===n)!);
      if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();await cancelProductionQuote(waId);}
      const requested=targets.map(e=>({productId:e.id,variantId:String(rows[e.position-1].variant_id||''),quantity:e.quantity}));
      const deleted=await db`WITH removal AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(requested)}::jsonb) AS r("productId" text,"variantId" text,quantity integer)), locked AS MATERIALIZED (
        SELECT c.product_id,c.variant_id,c.quantity FROM public.dbk36_wa_cart_items c JOIN removal r ON r."productId"=c.product_id AND r."variantId"=c.variant_id AND r.quantity=c.quantity WHERE c.wa_id=${waId} FOR UPDATE OF c
      ), removed AS (DELETE FROM public.dbk36_wa_cart_items c USING removal r WHERE c.wa_id=${waId} AND c.product_id=r."productId" AND c.variant_id=r."variantId" AND c.quantity=r.quantity AND (SELECT count(*) FROM locked)=(SELECT count(*) FROM removal) RETURNING c.product_id) SELECT product_id FROM removed`;
      if(deleted.length!==targets.length)return reply('Your cart changed while I was updating it. Please review it and try again.');
      await resetCartChoices();
      const updated=await cart(waId,products);
      return reply('I’ve removed '+targets.map(t=>t.label).join(' and ')+' from your cart.\n'+(updated.entries.length?cartSummary(updated):'Your cart is empty.')+(updated.entries.length?'\n\n'+CART_MENU:'')+await paymentCartWarning());
    }
    const selected=cartTarget(basketAction.target||'',entries);
    if(selected===null)return reply('I couldn’t identify one cart item. Please specify its number.\n'+await display());
    const target=entries.find(e=>e.position===selected)!;
    if(!bsuidOnly)await cancelProductionQuote(waId);
    await resetCartChoices();
    if(basketAction.kind==='keep')await db`DELETE FROM public.dbk36_wa_cart_items WHERE wa_id=${waId} AND (product_id<>${target.id} OR variant_id<>${target.variantId})`;
    else await db`DELETE FROM public.dbk36_wa_cart_items WHERE wa_id=${waId} AND product_id=${target.id} AND variant_id=${target.variantId}`;
    const updated=await cart(waId,products);
    return reply((basketAction.kind==='keep'?`I’ve kept only ${target.label} in your cart.`:`I’ve removed ${target.label} from your cart.`)+'\n'+(updated.entries.length?cartSummary(updated):'Your cart is empty.')+(updated.entries.length?'\n\n'+CART_MENU:'')+await paymentCartWarning());
  }
  const clearPending=async()=>{await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL`;};
  const clearPurchase=async()=>{await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=NULL,pending_purchase_stage=NULL,browse_context=browse_context-'visualSelection' WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL`;};
  const offer=(item:SaleItem,unit:number,stock:number|null)=>{const tier=getWholesaleTier(item);const combinedStock=item.variants&&item.variantOptions?.length?item.variantOptions.reduce((n,v)=>n+(v.stockQuantity??0),0):stock;return tier&&tier.wholesalePrice<unit&&combinedStock!==null&&combinedStock>=tier.wholesaleMinQuantity&&tier.wholesaleMinQuantity<=20?` · Buy ${tier.wholesaleMinQuantity}+ at ${money(tier.wholesalePrice)} each`:'';};
  // Media is always sourced from verified catalogue records, never model output.
  // Only suppress previously accepted automatic photos; explicit photo requests resend.
  async function withPhotos(answer:Answer,images:NonNullable<Answer['images']>,force=false):Promise<Answer>{
    if(!images.length)return answer;
    const prior=force?[]:await db`SELECT image_url,message_text FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NOT NULL AND created_at>now()-interval '15 minutes' ORDER BY created_at DESC LIMIT 50`.catch(()=>[]);
    const seen=new Set(prior.map(r=>r.image_url));
    const unique=images.filter((x,i)=>images.findIndex(y=>x.url===y.url)===i&&!seen.has(x.url)).slice(0,5);
    return unique.length?{...answer,images:unique}:answer;
  }
  const productCaption=(p:SaleItem)=>`${safe(p.name)} — ${money(p.price)}\nhttps://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`;
  const variantCaption=(p:SaleItem,v:SalesVariant)=>`${safe(p.name)} — ${safe(v.label)} — ${money(v.price)}${offer(p,v.price,v.stockQuantity)}\nhttps://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`;
  const showProductPhotos=(answer:Answer,item:SaleItem,options:SalesVariant[]=[],force=false)=>{const photos=variantPhotos(item,options,variantCaption);return withPhotos(answer,photos.length?photos:productPhotos([item],productCaption),force);};
  const allocationUnavailable=(item:SaleItem,problem:{label:string;unknown:boolean},options:SalesVariant[])=>{
    const available=options.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0);
    // Prefer the distinguishing attribute when the repeated catalogue title and
    // remaining attributes are identical; never merge genuinely distinct options.
    const parts=(label:string)=>label.split('/').map(x=>x.trim()).filter(Boolean);
    const norm=(label:string)=>label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
    const parsed=available.map(v=>parts(v.label));
    const samePattern=(p:string[],first:string[])=>p.length>=2&&first.length>=2&&norm(p[0]).includes(norm(p[1]))&&p.slice(2).map(norm).join('/')===first.slice(2).map(norm).join('/')&&norm(p[0]).replace(norm(p[1]),'')===norm(first[0]).replace(norm(first[1]),'');
    const compact=parsed.length>0&&parsed.every(p=>samePattern(p,parsed[0]))&&new Set(parsed.map(p=>norm(p[1]))).size===available.length;
    const display=(label:string)=>{const p=parts(label);const text=compact&&samePattern(p,parsed[0])?[p[1],...p.slice(2).filter(x=>!norm(item.name).includes(norm(x)))].join(' / '):p.filter((x,i)=>!p.slice(0,i).some(y=>norm(y)===norm(x))).join(' / ');return safe(text);};
    const requested=display(problem.label);
    const intro=problem.unknown?`Sorry, I can’t confirm stock for ${requested} (${safe(item.name)}) right now.`:`Sorry, we don’t have ${requested} (${safe(item.name)}) in the requested quantity right now.`;
    const alternatives=available.length?'\n\nAvailable options:\n'+available.map(v=>'• '+display(v.label)).join('\n')+'\n\nWhich alternative would you prefer?':'\n\nWould you like another product?';
    return reply(intro+alternatives+'\nNothing has been added.');
  };
  const describe=async(item:SaleItem,options:SalesVariant[],qty?:number):Promise<Answer>=>{
    const answer=reply(`${qty?`Sure, ${qty} × ${safe(item.name)}. Here are the available options:`:`Great choice! ${safe(item.name)} has options:`}\n\n${options.map((v,i)=>`${i+1}. ${safe(v.label)} — ${money(v.price)}${offer(item,v.price,v.stockQuantity)}`).join('\n')}\n\nWhich would you like?`);
    const photos=variantPhotos(item,options,variantCaption);
    // A parent photo is useful as a reference but must never be labelled as a colour.
    return withPhotos(answer,photos.length?photos:productPhotos([item],productCaption));
  };
  async function addItem(item:SaleItem,qty:number,variant?:SalesVariant,natural=false):Promise<Answer>{
    if(!variant){
      if(!item.variants&&agent&&process.env.DBK36_WA_PROD_CATALOGUE_SYNC_ENABLED==='YES'){
        try{
          const live=(await getStoreProducts('ecommerce',undefined,true)).find(p=>p.id===item.id);
          if(!live)return reply('I can’t verify the current product options. Nothing has been added.');
          const checked=catalogueItem(live);
          if(!checked)return reply('I can’t verify the current product options. Nothing has been added.');
          if(checked.variants){
            await refreshProductionCatalogue();
            const snap=await catalogue();
            const updated=snap.products.find(p=>p.id===item.id);
            if(!snap.fresh||!updated?.variants)return reply('I can’t verify the current product options. Nothing has been added.');
            products=snap.products;fresh=true;item=updated;
          }
        }catch{return reply('I can’t verify the current product options. Nothing has been added.');}
      }
      if(item.variants){
        const options=(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).slice(0,8);
        if(!options.length||options.reduce((n,v)=>n+(v.stockQuantity??0),0)<qty)return reply('I can’t confirm enough stock for the available options. Nothing has been added.');
        await show([item]);
        await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=${item.id},pending_variant_quantity=${qty},pending_variant_ids=${JSON.stringify(options.map(v=>v.id))}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
        await clearPurchase();return describe(item,options,qty);
      }
    }
    const stock=variant?variant.stockQuantity:item.stockQuantity;
    if(agent){if(!Number.isSafeInteger(qty)||qty<1||qty>20)return reply('That quantity is outside the current WhatsApp cart limit of 20 per line. Nothing has been added.');if(!fresh)return reply('I need to refresh stock and pricing before adding that item.');if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}}
    if(stock===null||stock<qty){await flagReview('Stock verification');return reply('That quantity is not currently confirmed in stock. I’ve asked our sales team to check it. Would you like another option meanwhile?');}
    if(!bsuidOnly)await cancelProductionQuote(waId);
    const vid=variant?.id||'';
    if(variant){
      const current=await cart(waId,products);
      const orphan=current.entries.find(e=>e.productId===item.id&&!e.variantId);
      if(orphan){
        if(orphan.quantity!==qty||current.entries.some(e=>e.productId===item.id&&e.variantId))return reply(checkoutCartBlocker(current,products));
        const fixed=await db`UPDATE public.dbk36_wa_cart_items c SET variant_id=${vid},updated_at=now() WHERE c.wa_id=${waId} AND c.product_id=${item.id} AND c.variant_id='' AND c.quantity=${qty} AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_cart_items x WHERE x.wa_id=c.wa_id AND x.product_id=c.product_id AND x.variant_id<>'') AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders p WHERE p.wa_id=c.wa_id AND p.checkout_abandoned_at IS NULL AND p.status IN ('quoted','starting','prompt_sent','review_required')) RETURNING quantity`;
        if(fixed.length!==1)return reply('Your cart changed while selecting the option. Please review your cart. Nothing else has been added.');
        await clearPending();await clearPurchase();
        return reply(`Updated your ${qty} × ${safe(item.name)} to ${safe(variant.label)}.\n\n${cartSummary(await cart(waId,products))}\n\nWould you like to place your order?`);
      }
    }
    const up=await db`WITH requested AS (SELECT ${waId}::text AS wa_id,${item.id}::text AS product_id,${qty}::int AS quantity,${vid}::text AS variant_id,${stock}::int AS stock), changed AS (
      UPDATE public.dbk36_wa_cart_items c SET quantity=CASE WHEN r.quantity=1 THEN c.quantity ELSE r.quantity END,updated_at=now() FROM requested r
      WHERE c.wa_id=r.wa_id AND c.product_id=r.product_id AND c.variant_id=r.variant_id AND (CASE WHEN r.quantity=1 THEN c.quantity ELSE r.quantity END)<=LEAST(20,r.stock) RETURNING c.quantity
    ), inserted AS (INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,quantity,variant_id)
      SELECT wa_id,product_id,quantity,variant_id FROM requested r WHERE NOT EXISTS(SELECT 1 FROM changed) AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_cart_items c WHERE c.wa_id=r.wa_id AND c.product_id=r.product_id AND c.variant_id=r.variant_id)
      ON CONFLICT DO NOTHING RETURNING quantity) SELECT quantity FROM changed UNION ALL SELECT quantity FROM inserted`;
    if(!up.length)return reply('That quantity is unavailable, or another option of this product is already in your cart. You can remove the existing item before choosing a different option.');
    await clearPurchase();
    const c=await cart(waId,products);
    const line=c.lines.find(l=>l.item.id===item.id&&l.variantId===vid);
    const unit=line?line.subtotalMinor/100/line.quantity:whatsappQuantityUnitPrice(item,qty,variant?.price??item.price);
    const regular=variant?.price??item.price;
    const saving=unit<regular?` You've qualified for the wholesale price of ${money(unit)} each, saving ${money((regular-unit)*(line?.quantity??qty))}.`:offer(item,regular,stock);
    const currentQty=Number(up[0].quantity);
    const wording=currentQty===qty?`I've added ${qty} ×`:`You already have ${currentQty} ×`;
    const pairing=pairingSuggestion(item,c.entries.map(e=>e.productId),products);
    return reply(`${wording} ${safe(item.name)}${variant?` (${safe(variant.label)})`:''} ${currentQty===qty?'to':'in'} your cart — ${money(unit*currentQty)}.${saving}${pairing}\n\n${cartSummary(c)}\n\n${natural||agent?(/^(?:nataka|naomba)/i.test(originalText)?'Utaendelea kushop ama uko ready kuagiza?':'Would you like to keep shopping or place your order?'):CART_MENU}`);
  }
  async function show(items:SaleItem[],photoOffer=false,browse:BrowseContext|null=null,similar=false,colours=false,retainNaturalRequest=false):Promise<Answer>{
    if(portraitCarry&&visual&&items.length)browse={...(browse||{query:items[0].name.slice(0,150),category:null,seen:items.map(p=>p.id),asked:false,photo:true}),portraitCarry:browse?.portraitCarry||portraitCarry};
    await clearPending();
    await clearPurchase();
    if(!items.length){
      await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
      if(previousMiss(await previousReply())||conversation[0]?.staff_review_reason==='Product search'){
        await flagReview('Product search');return reply('I haven’t confirmed the exact match yet. I’ve asked our team to check. '+browseWebsite);
      }
      return reply(NO_MATCH+' If you have a photo, send it here and I’ll check.');
    }
    await db`INSERT INTO public.dbk155_wa_shortlists(wa_id,product_ids,browse_context) VALUES(${waId},${JSON.stringify(items.map(p=>p.id))}::jsonb,${browse?JSON.stringify(retainNaturalRequest?browse:{...browse,naturalRequest:undefined}):null}::jsonb)
      ON CONFLICT(wa_id) DO UPDATE SET product_ids=excluded.product_ids,browse_context=excluded.browse_context,updated_at=now()`;
    await db`INSERT INTO public.dbk36_wa_carts(wa_id,last_viewed_product_id) VALUES(${waId},${items[0].id})
      ON CONFLICT(wa_id) DO UPDATE SET last_viewed_product_id=excluded.last_viewed_product_id,updated_at=now()`;
    if(items.length===1&&!similar)await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${items[0].id},pending_purchase_stage='offer',updated_at=now() WHERE wa_id=${waId}`;
    const label=(p:SaleItem,i:number)=>`${i+1}. ${safe(p.name)} — ${money(p.price)}${browse&&!browseInStock(p)?' (availability not confirmed)':''}${(!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry')?' (retail)':''}${p.variants?' (options available)':''}${p.wholesalePrice&&p.wholesaleMinQuantity&&p.wholesalePrice<p.price?` · ${p.wholesaleMinQuantity}+ at ${money(p.wholesalePrice)} each`:''}\nhttps://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`+(colours&&p.variants?`\nAvailable options (up to 5): ${(p.variantOptions||[]).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).slice(0,5).map(v=>`${safe(v.label).slice(0,32)} (${money(v.price)})`).join(', ')||'not confirmed'}`:'');
    const images=productPhotos(items,p=>label(p,items.indexOf(p)));
    console.info('DBK156_PRODUCT_MEDIA',{matched:items.length,withImages:images.length});
    const swahili=/\b(?:mna|mnazo|mko na|nionyeshe|onyesha|naomba|nitumie|zingine|nyingine|zengine|rangi gani|vioo|mapazia|mazulia|mishumaa)\b/i.test(originalText);
    const introduction=swahili?(similar?'Hizi ni baadhi ya bidhaa zinazofanana na unachotafuta:':items.length===1?'Nimepata hii 😊':'Hizi ni baadhi ya options zinazoweza kukufaa 😊'):similar?'Here are a few alternatives that come close:':items.length===1?'I found this for you 😊':'Here are a few options that might work 😊';
    return {reply:introduction+'\n\n'+items.map(label).join('\n\n')+'\n\n'+(items.length===1?(similar?'Is this the one you mean? Reply 1 to choose it.':photoOffer?'Is this the one you meant?':'Would you like to order it?'):'What do you think? You can choose by name or number.')+(images.length<items.length?'\nI don’t have a catalogue photo for every item right now.':''),images};
  }
  async function readBrowse(){
    const rows=await db`SELECT product_ids,browse_context FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
    return {state:parseBrowseContext(rows[0]?.browse_context),ids:Array.isArray(rows[0]?.product_ids)?rows[0].product_ids as string[]:[]};
  }
  async function saveEmptyBrowse(state:BrowseContext){
    if(visual&&portraitCarry)state={...state,portraitCarry};
    await clearPending();await clearPurchase();
    await db`INSERT INTO public.dbk155_wa_shortlists(wa_id,product_ids,browse_context) VALUES(${waId},${JSON.stringify([])}::jsonb,${JSON.stringify(state)}::jsonb)
      ON CONFLICT(wa_id) DO UPDATE SET product_ids=excluded.product_ids,browse_context=excluded.browse_context,updated_at=now()`;
  }
  async function focusProduct(item:SaleItem,kind:'options'|'size'|'custom'|'purchase'|'identify'|'price'):Promise<Answer>{
    if(!fresh){await recoverCatalogue();if(!fresh)return reply('I can’t refresh the catalogue right now. Nothing has been added.');const updated=products.find(p=>p.id===item.id);if(!updated)return reply('I can’t confirm that product in the updated catalogue.');item=updated;}
    if(!browseInStock(item)){await flagReview('Stock verification');return reply(`${safe(item.name)} — ${money(item.price)}. I can’t confirm current stock. I’ve asked our team to check.`);}
    // Preserve an existing pending quantity/variant for the same item. Only narrow when necessary.
    const current=await readBrowse();
    if(current.ids.length!==1||current.ids[0]!==item.id||kind==='options'&&current.state?.visualSelection)await show([item]);
    const options=item.variants?(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0):[];
    if(kind==='size'){
      const size=item.dimensions||item.name.match(/\b(?:[AB]\s?[0-6]|\d+(?:\.\d+)?\s*(?:mm|cm|m|inch(?:es)?))\b/gi)?.join(', ');
      return reply(`${safe(item.name)} — ${money(item.price)}. ${size?'Listed dimensions: '+safe(size)+'.':'I don’t have confirmed dimensions for this item.'}${options.length?' Available options: '+options.map(v=>safe(v.label)).slice(0,8).join(', ')+'.':''} ${size||options.length?'How many would you like?':'Our team can confirm the measurements for you.'}`);
    }
    if(kind==='custom'){await flagReview('Customer needs assistance');return reply(`You mean ${safe(item.name)} — ${money(item.price)}. I can ask our team to confirm customization for this exact item. What design or change would you like?`);}
    if(kind==='options'){
      const pending=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
      if(pending[0]?.pending_variant_product_id===item.id&&options.length)return describe(item,options.filter(v=>(pending[0].pending_variant_ids as string[]||[]).includes(v.id)));
      if(item.variants&&!options.length)return reply(`${safe(item.name)} — ${money(item.price)}. I can’t confirm its options right now. Our team can check.`);
      await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${item.id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
      return showProductPhotos(reply(`${safe(item.name)} — ${money(item.price)}.${options.length?' Available options:\n'+options.slice(0,8).map(v=>`${safe(v.label)} — ${money(v.price)}`).join('\n')+'\n':' There are no separate options listed. '}How many would you like?${options.length?' I’ll then help you choose an option.':''}`),item,options,true);
    }
    if(kind==='purchase'){
      if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. No payment has been requested.');
      const pending=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
      if(pending[0]?.pending_variant_product_id===item.id&&options.length)return describe(item,options.filter(v=>(pending[0].pending_variant_ids as string[]||[]).includes(v.id)));
      await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${item.id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
      return showProductPhotos(reply(`${safe(item.name)} — ${money(item.price)}.${options.length?' Available options:\n'+options.slice(0,8).map(v=>`${safe(v.label)} — ${money(v.price)}${offer(item,v.price,v.stockQuantity)}`).join('\n')+'\n':' '}How many would you like?`),item,options);
    }
    const answer=reply(`${safe(item.name)} — ${money(item.price)}. ${options.length?'Available options: '+options.map(v=>safe(v.label)).slice(0,8).join(', ')+'. ':''}Would you like to order it?`);
    return kind==='price'?answer:showProductPhotos(answer,item,options);
  }
  // DBK198C: an explicit correction to all pieces of the active product.
  // Never interpret a colour correction as a new product search or clear other items.
  const allColour=!visual&&!basketAction&&/^(?:actually[, ]+)?(?:nataka|naomba|i want|make)(?: them| them all| all of them| all| zote| zote ziwe)?\s+(?:all\s+|zote\s+)?(white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)(?: instead| please)?[.!]*$/i.exec(originalText);
  if(allColour&&/\b(?:all|zote)\b/i.test(originalText)){
    const active=await readBrowse();const item=active.ids.length===1?products.find(p=>p.id===active.ids[0]):undefined;
    const last=await recentActionReply();
    if(!fresh||!item?.variants||!last.includes(safe(item.name))||! /^(?:I've added|You already have|For those |Updated your )/.test(last))return reply('Which product should I change to that colour? Nothing has changed.');
    if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm the wholesale rate first. Nothing has changed.');
    const current=await cart(waId,products),lines=current.lines.filter(l=>l.item.id===item.id),qty=lines.reduce((n,l)=>n+l.quantity,0);
    const options=(await variantOptions(item)).filter(v=>matchesColour(v.label,allColour[1].toLowerCase()));
    if(current.invalid||!lines.length||qty<1||qty>20||options.length!==1||options[0].stockQuantity===null||options[0].stockQuantity<qty)return reply(`I can’t confirm that change for ${safe(item.name)}. Please confirm the exact option or quantity. Nothing has changed.`);
    const target=options[0],keep=lines.find(l=>l.variantId===target.id);
    // Only consolidate a variant already in this basket. A new variant needs an
    // explicit selection flow rather than a potentially conflicting key rewrite.
    if(!keep)return reply(`You have ${qty} ${safe(item.name)}. I can show the ${safe(target.label)} option; please confirm the change with our team. Nothing has changed.`);
    if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();await cancelProductionQuote(waId);}
    const snapshot=lines.map(l=>({variantId:l.variantId,quantity:l.quantity}));
    const changed=await db`WITH expected AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(snapshot)}::jsonb) AS x("variantId" text,quantity int)), locked AS MATERIALIZED (
      SELECT c.variant_id,c.quantity FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId} AND c.product_id=${item.id} FOR UPDATE OF c
    ), valid AS (SELECT 1 WHERE (SELECT count(*) FROM locked)=(SELECT count(*) FROM expected) AND NOT EXISTS(SELECT 1 FROM locked l WHERE NOT EXISTS(SELECT 1 FROM expected e WHERE e."variantId"=l.variant_id AND e.quantity=l.quantity))), updated AS (
      UPDATE public.dbk36_wa_cart_items c SET quantity=${qty},updated_at=now() WHERE c.wa_id=${waId} AND c.product_id=${item.id} AND c.variant_id=${target.id} AND EXISTS(SELECT 1 FROM valid) RETURNING c.variant_id
    ), removed AS (DELETE FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId} AND c.product_id=${item.id} AND c.variant_id<>${target.id} AND EXISTS(SELECT 1 FROM updated) RETURNING c.variant_id) SELECT variant_id FROM updated UNION ALL SELECT variant_id FROM removed`.catch(()=>[]);
    if(changed.length!==lines.length)return reply('I couldn’t confirm the cart change. Please review your cart before retrying.');
    await clearPending();await clearPurchase();const result=await cart(waId,products);
    const updated=result.lines.find(l=>l.item.id===item.id&&l.variantId===target.id);
    if(!updated||updated.quantity!==qty||result.lines.some(l=>l.item.id===item.id&&l.variantId!==target.id))return reply('Please review your cart; I could not verify the change.');
    return reply(`Updated your ${safe(item.name)} to ${qty} × ${safe(target.label)} — ${money(updated.subtotalMinor/100)}.\n\n${cartSummary(result)}\nWould you like to place your order?`);
  }
  // DBK198: resolve a reply to the active variant question before any generic
  // search or model plan. Colour names are not independent products.
  if(!visual&&!basketAction&&!menuAction){
    const pendingRows=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
    const pending=pendingRows[0];
    if(pending&&fresh){
      const item=products.find(p=>p.id===pending.pending_variant_product_id),qty=Number(pending.pending_variant_quantity);
      const ids:unknown[]=Array.isArray(pending.pending_variant_ids)?pending.pending_variant_ids:[];
      if(item?.variants&&ids.length&&Number.isSafeInteger(qty)&&qty>=1&&qty<=20){
        const all=await variantOptions(item),options=ids.map(id=>all.find(v=>v.id===id)).filter((v):v is SalesVariant=>!!v);
        if(contextualRequest(text)?.intent==='photo'&&!contextualRequest(text)?.query&&options.length===ids.length)return showProductPhotos(reply(`${safe(item.name)} — here are the options for your ${qty} pieces. Which would you like?`),item,options,true);
        const unavailable=unavailableVariantAllocation(originalText,all,options);
        if(unavailable)return allocationUnavailable(item,unavailable,options);
        const literal=options.length===ids.length?scopedVariantChoice(originalText,item,options,qty):null;
        const proposed=options.length===ids.length&&!quoted&&!/^\d{1,2}$/.test(originalText)?agentVariantChoice(agentPlan,originalText,item,options,qty):null;
        // A literal valid allocation is independently verified evidence. A model
        // allocation may handle paraphrases, but never override contradictory evidence.
        const choice=literal||proposed;
        if(proposed&&!literal)console.info('DBK204B_ACTION_EXECUTION',{action:'variant_selection',source:'openai'});
        if(agentPlan?.action==='variant_selection'&&!choice)return reply(`I still have ${qty} × ${safe(item.name)} selected. Please confirm how many of each available option you want. Nothing has changed.`);
        if(choice){
          if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. Nothing has been added.');
          if(choice.kind==='distribution')return reply(`For ${safe(item.name)}, you asked for ${qty} pieces. How many of each would you like: ${choice.variants.map(v=>safe(v.label)).join(' and ')}?`);
          if(choice.variants.some(x=>x.variant.stockQuantity===null||x.variant.stockQuantity<x.quantity))return reply(`I can’t confirm enough stock of every selected option of ${safe(item.name)}. How many of each would you like? Nothing has been added.`);
          if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
          if(choice.variants.length===1){
            const claimed=await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL WHERE wa_id=${waId} AND pending_variant_product_id=${item.id} AND pending_variant_quantity=${qty} AND pending_variant_ids=${JSON.stringify(ids)}::jsonb AND updated_at>now()-interval '48 hours' RETURNING wa_id`;
            if(!claimed.length)return reply('That option is no longer pending. Please choose the product again.');
            return addItem(item,qty,choice.variants[0].variant);
          }
          // The old schema cannot store two variants of one product. Do not
          // claim success until the independent, variant-aware migration is live.
          const ready=await db`SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.dbk36_wa_cart_items'::regclass AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (wa_id, product_id, variant_id)') AS ready`.catch(()=>[]);
          const lines=choice.variants.map(({variant,quantity})=>({variantId:variant.id,quantity,label:safe(variant.label),subtotal:Math.round(whatsappQuantityUnitPrice(item,choice.variants.reduce((n,x)=>n+x.quantity,0),variant.price)*100)*quantity}));
          const summary=lines.map(l=>`${l.quantity} × ${l.label} — ${money(l.subtotal/100)}`).join('\n');
          if(!ready[0]?.ready){await flagReview('Customer needs assistance');return reply(`${safe(item.name)}:\n${summary}\nTotal: ${money(lines.reduce((n,l)=>n+l.subtotal,0)/100)}. Our team needs to help add both options to your order. Nothing has been added or charged.`);}
          const current=await cart(waId,products);
          if(current.invalid||current.lines.some(l=>l.item.id===item.id)||current.lines.length+lines.length>12)return reply('Please review your existing cart before adding these options. Nothing has been changed.\n'+cartSummary(current));
          if(!bsuidOnly)await cancelProductionQuote(waId);
          // Consume the pending request and insert every line in one atomic statement.
          const added=await db`WITH wanted AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(lines.map(l=>({variantId:l.variantId,quantity:l.quantity})))}::jsonb) AS x("variantId" text,quantity int)), claimed AS (
            UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL WHERE wa_id=${waId} AND pending_variant_product_id=${item.id} AND pending_variant_quantity=${qty} AND pending_variant_ids=${JSON.stringify(ids)}::jsonb AND updated_at>now()-interval '48 hours' AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId} AND c.product_id=${item.id}) AND (SELECT count(*) FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId})+(SELECT count(*) FROM wanted)<=12 RETURNING wa_id
          ), inserted AS (INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,variant_id,quantity) SELECT claimed.wa_id,${item.id},wanted."variantId",wanted.quantity FROM claimed CROSS JOIN wanted RETURNING variant_id) SELECT variant_id FROM inserted`.catch(()=>{console.warn('DBK198_VARIANT_CART_WRITE_UNCERTAIN');return [];});
          if(added.length!==lines.length)return reply('I couldn’t confirm the cart update. Please review your cart before trying again.');
          await clearPurchase();const updated=await cart(waId,products);
          return reply(`I've added ${qty} × ${safe(item.name)} in your selected options.\n${summary}\n\n${cartSummary(updated)}${pairingSuggestion(item,updated.entries.map(e=>e.productId),products)}\n\nWould you like to place your order?`);
        }
      }
    }
    // DBK204F: the customer can allocate quantities directly after a verified
    // single-product offer. Consume the exact pending purchase in the same
    // statement as the insertion; no intermediate total-first state or replay.
    if(agent&&!pending&&!quoted&&fresh&&(!requestedEdits||requestedEdits.every(e=>e.operation==='set'&&e.target!=='@single')&&/^(?:i (?:want|need|would like)|nataka|naomba|nipe)\b/i.test(originalText))&&!['PAY','PAY_PHONE','PAY_OTHER_PHONE','PICKUP','CHECKOUT','CHECK OUT','CART','PAYMENT STATUS','CANCEL PAYMENT','CANCEL CHECKOUT','CLEAR CART'].includes(cmd)){
      const prior=await readBrowse();
      const purchase=(await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
      const item=prior.ids.length===1&&!prior.state?.naturalRequest&&!prior.state?.visualSelection&&!readMultiDraft(prior.state)?products.find(p=>p.id===prior.ids[0]&&p.id===purchase?.pending_purchase_product_id&&p.variants):undefined;
      if(item&&purchase&&['offer','quantity'].includes(String(purchase.pending_purchase_stage))){
        const all=await variantOptions(item),options=all.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).slice(0,8);
        const unavailable=unavailableVariantAllocation(originalText,all,options);
        if(unavailable)return allocationUnavailable(item,unavailable,options);
        const last=await recentActionReply();
        // Numbered references are accepted only when that exact ordering was shown.
        const numberedAllocation=/\b(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?(?:(?:option|number)\s+)?\d{1,2}\b/i.test(originalText);
        const numberedVerified=!numberedAllocation||options.every((v,i)=>last.split('\n').some(line=>line.startsWith(`${i+1}. ${safe(v.label)} — `)));
        const literal=numberedVerified&&clearInstruction(originalText)?scopedVariantChoice(originalText,item,options,null):null;
        // Model can resolve unfamiliar phrases, but never replace an explicit,
        // incomplete or contradictory literal allocation with a guessed one.
        const explicitCounts=/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|pair|couple|dozen|moja|mbili|tatu|nne|tano|sita|saba|nane|tisa|kumi)\b/i.test(originalText);
        const fragments=originalText.split(/[,;&\n]+|\s+(?:and|na)\s+/i);
        const partial=fragments.some(part=>scopedVariantChoice(part,item,all,null)?.kind==='selected');
        const proposed=numberedVerified&&!literal&&!partial&&explicitCounts?agentVariantChoice(agentPlan,originalText,item,options,null):null;
        const choice=literal||proposed;
        if(choice?.kind==='selected'){
          const total=choice.variants.reduce((n,x)=>n+x.quantity,0);
          if(choice.variants.some(x=>x.variant.stockQuantity===null||x.variant.stockQuantity<x.quantity))return reply(`I can’t confirm enough stock of every selected option of ${safe(item.name)}. Nothing has been added.`);
          if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
          const ready=choice.variants.length===1||!!(await db`SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.dbk36_wa_cart_items'::regclass AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (wa_id, product_id, variant_id)') AS ready`.catch(()=>[]))[0]?.ready;
          if(!ready)return reply('I can’t add these options together right now. Nothing has been added or charged.');
          const current=await cart(waId,products);
          if(current.invalid||current.lines.some(l=>l.item.id===item.id)||current.lines.length+choice.variants.length>12)return reply('Please review your existing cart before adding these options. Nothing has been changed.\n'+cartSummary(current));
          if(!bsuidOnly)await cancelProductionQuote(waId);
          const lines=choice.variants.map(({variant,quantity})=>({variantId:variant.id,quantity}));
          const added=await db`WITH dbk204f_wanted AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(lines)}::jsonb) AS x("variantId" text,quantity int)), claimed AS (
            UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=NULL,pending_purchase_stage=NULL WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id} AND pending_purchase_stage=${String(purchase.pending_purchase_stage)} AND product_ids=${JSON.stringify(prior.ids)}::jsonb AND browse_context IS NOT DISTINCT FROM ${prior.state?JSON.stringify(prior.state):null}::jsonb AND pending_variant_product_id IS NULL AND updated_at>now()-interval '48 hours'
            AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_prod_payment_orders p WHERE p.wa_id=${waId} AND p.checkout_abandoned_at IS NULL AND p.status IN ('quoted','starting','prompt_sent','review_required'))
            AND NOT EXISTS(SELECT 1 FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId} AND c.product_id=${item.id}) AND (SELECT count(*) FROM public.dbk36_wa_cart_items c WHERE c.wa_id=${waId})+(SELECT count(*) FROM dbk204f_wanted)<=12 RETURNING wa_id
          ), inserted AS (INSERT INTO public.dbk36_wa_cart_items(wa_id,product_id,variant_id,quantity) SELECT claimed.wa_id,${item.id},wanted."variantId",wanted.quantity FROM claimed CROSS JOIN dbk204f_wanted wanted RETURNING variant_id) SELECT variant_id FROM inserted`.catch(()=>{console.warn('DBK204F_VARIANT_WRITE_UNCERTAIN');return [];});
          if(added.length!==lines.length)return reply('I couldn’t confirm the cart update. Please review your cart before trying again.');
          console.info('DBK204F_VARIANT_ALLOCATION',{source:proposed?'openai':'explicit',total,variants:lines.length});
          const updated=await cart(waId,products);
          return reply(`I've added ${total} × ${safe(item.name)} in your selected options.\n\n${cartSummary(updated)}${pairingSuggestion(item,updated.entries.map(e=>e.productId),products)}\n\nWould you like to keep shopping or place your order?`);
        }
        if((choice?.kind==='distribution'&&explicitCounts)||partial||numberedAllocation||agentPlan?.action==='variant_selection'||directVariantLiteral)return reply(`We’re choosing ${safe(item.name)}. Please confirm the quantity of each available option: ${options.map(v=>safe(v.label)).join(', ')}. Nothing has been added.`);
      }
    }
    // A numbered response to an actual catalogue list is scoped to that list.
    // Do not reinterpret a bare quantity when the customer is being asked how many.
    const numbered=menuAction?null:/^(?:option\s+)?(\d{1,2})[.!]?$/i.exec(originalText);
    if(!pending&&numbered){
      const last=await recentActionReply();
      if(/choose by name or number|reply 1 to choose it|Would you like to order it\?/i.test(last)&&new RegExp('(?:^|\\n)'+Number(numbered[1])+'\\. ').test(last)){
        const prior=await readBrowse(),chosen=products.find(p=>p.id===prior.ids[Number(numbered[1])-1]);
        if(chosen&&fresh&&browseInStock(chosen)){if(chosen.variants)return focusProduct(chosen,'purchase');if(prior.ids.length>1)return focusProduct(chosen,'identify');}
      }
    }
  }
  async function browsePage(query:string,prior:BrowseContext|null=null,photo=false,confirmed:SaleItem[]=[],colours=false,advance=false,terms:string[]=[]):Promise<Answer>{
    if(!fresh)await recoverCatalogue();
    if(!fresh){const fallback=await websiteDiscovery([query,...terms]);if(fallback)return fallback;return reply('I can’t load the catalogue right now. You can browse https://www.decorbykasiwa.co.ke/shop or try again shortly.');}
    if(!advance&&query&&!browseCandidates(query,products).exact.length)await recoverCatalogue();
    if(!advance&&!prior&&!photo&&fresh&&query&&!browseCandidates(query,products).exact.length){
      const alias=approvedSearchAlias(query,(await getPublishedKnowledge()).products,products);
      if(alias)query=alias;
    }
    const identity=!advance&&!photo?exactCatalogueIdentity(query,products):[];
    const unavailable=identity.filter(p=>p.stockQuantity===0&&(!p.variants||!(p.variantOptions||[]).some(v=>v.stockQuantity===null||v.stockQuantity>0))||p.variants&&!!p.variantOptions?.length&&p.variantOptions.every(v=>v.stockQuantity===0));
    if(identity.length===1&&unavailable.length===1){
      const p=unavailable[0];await saveEmptyBrowse({query:query.slice(0,150),category:browseCategory(query,products),seen:[],asked:false,photo:false});
      await flagReview('Stock verification');
      return {reply:`I found ${safe(p.name)} at ${money(p.price)}, but it’s currently showing as out of stock. I’ve asked our sales team to check actual shop availability. ${browseCategory(query,products)?`Reply “Other ${browseCategory(query,products)}” for similar designs.`:browseWebsite}`,images:p.imageUrl?[{url:p.imageUrl,caption:safe(p.name)+' — stock check requested'}]:[]};
    }
    const found=browseCandidates(query,products);
    if(!advance&&!photo&&identity.length===1&&!browseInStock(identity[0]))await flagReview('Stock verification');
    const state:BrowseContext=prior?{...prior,naturalRequest:undefined,photo:prior.photo||photo}:{query:query.slice(0,150),category:found.category,seen:[],asked:false,photo,...(terms.length?{terms:terms.slice(0,8)}:{})};
    const extraCandidates=photo||!found.items.length?discoveryCandidates([query,...(state.terms||[])],products,products.length):[];
    const all=[...identity.filter(p=>browseInStock(p)),...confirmed.filter(p=>browseInStock(p)&&products.some(x=>x.id===p.id)),...found.items,...extraCandidates].filter((p,i,a)=>a.findIndex(x=>x.id===p.id)===i);
    if(photo&&!confirmed.length&&!advance&&!state.seen.length)all.sort((a,b)=>Number(!!(b.imageUrl||b.variantOptions?.some(v=>v.imageUrl)))-Number(!!(a.imageUrl||a.variantOptions?.some(v=>v.imageUrl))));
    const remaining=all.filter(p=>!state.seen.includes(p.id));
    const exact=confirmed.length?confirmed:identity.length===1&&browseInStock(identity[0])?identity:found.exact;
    // A clear named item stays an exact result. Broaden only if the search is
    // ambiguous, has no exact match, or the customer explicitly asks for more.
    const initial=!advance&&photo&&confirmed.length?remaining.filter(p=>confirmed.some(x=>x.id===p.id)):!advance&&!photo&&(!found.categoryOnly||identity.length===1)&&exact.length>0?remaining.filter(p=>exact.some(x=>x.id===p.id)):remaining;
    const page=initial.slice(0,5);
    const family=!advance&&!photo&&/^(?:personal |art |imported |picture |photo )?(?:portraits?|frames?|prints?)$/i.test(cleanProductQuery(query))?cleanProductQuery(query).replace(/s$/i,''):null;
    const absent=family?products.filter(p=>explicitPaperSizes(p.name).length&&new RegExp('\\b'+family+'s?\\b','i').test(p.name)&&!browseInStock(p)&&(p.variants?!!p.variantOptions?.length&&p.variantOptions.every(v=>v.stockQuantity===0):p.stockQuantity===0)):[];
    const absentNote=absent.length?'\n\nCurrently out of stock:\n'+absent.map(p=>'• '+safe(p.name)+' — '+money(p.price)).join('\n'):'';
    if(!page.length&&absentNote){await saveEmptyBrowse({...state,asked:true});return reply('These catalogue items are currently unavailable.'+absentNote);}

    if(!page.length){
      if(advance&&state.seen.length)return reply('That is everything I can find in this category right now. '+browseWebsite);
      const asked=state.asked;
      await saveEmptyBrowse({...state,asked:true});
      if(query&&!advance){const fallback=await websiteDiscovery([query,...(state.terms||[])]);if(fallback)return fallback;}
      if(asked){await flagReview('Product search');return reply('I haven’t confirmed the exact match yet. I’ve asked our team to check the catalogue. '+browseWebsite);}
      return reply(photo?(state.category?'I couldn’t identify the exact item from the photo. Could you describe its colour, shape or design?':'I couldn’t identify the item from the photo. What type of product is it?'):NO_MATCH+' It may be listed under another name. Could you share its product name, colour or design? If you have a screenshot, send it here.');
    }
    const next={...state,seen:[...state.seen,...page.map(p=>p.id)],asked:state.asked||photo};
    const similar=photo&&!confirmed.length||page.some(p=>!exact.some(x=>x.id===p.id));
    const result=await show(page,photo,next,similar,colours);
    const more=!(identity.length===1&&!advance||photo&&confirmed.length>0&&!advance)&&all.some(p=>!next.seen.includes(p.id));
    const phrase=state.category?'Other '+state.category:'Show more';
    const extra=(identity.length===1&&!browseInStock(identity[0])?'\nI’ve asked our sales team to verify stock.': '')+(more?`\nIf not the one, reply “${phrase}” for the next options.`:'')+(photo&&!state.asked? '\nYou can also describe its colour, shape or design.':'')+(advance?'\n'+browseWebsite:'');
    return {...result,reply:(photo&&confirmed.length?'These may match the photo.\n\n':'')+result.reply+extra+absentNote};
  }
  async function showSearch(query:string):Promise<Answer>{
    if(!fresh||!groupedMatches(query,products).items.length)await recoverCatalogue();
    if(!fresh)return browsePage(query);
    const {items,missing,groups}=groupedMatches(query,products);
    if(groups.length===1&&(browseCategory(groups[0],products)||exactCatalogueIdentity(groups[0],products).length||!items.length||relevantProducts(groups[0],products,products.length).length>3)){const previous=await readBrowse();return browsePage(groups[0],!previous.ids.length&&previous.state?.query===groups[0]?previous.state:null);}
    const unavailable=groups.length>1?missing.flatMap(q=>exactCatalogueIdentity(q,products).filter(p=>!browseInStock(p))):[];
    if(unavailable.length)await flagReview('Stock verification');
    if(unavailable.length&&!items.length){await clearPending();await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply(unavailable.map(p=>safe(p.name)+' — '+money(p.price)+' (availability not confirmed)').join('\n')+'\nI’ve asked our sales team to check these items.');}
    const result=await show(items);
    if(groups.length>1&&items.length){
      // A partial or multi-product result is not consent to add any item.
      await clearPurchase();
      return {...result,reply:result.reply.replace(/Would you like to order it\?|What do you think\?/, 'Which item would you like to choose first?')+(missing.length?'\nI haven’t confirmed a match for: '+missing.map(safe).join(', ')+'. If you have a photo or another name for those, send it here and I’ll check.':'')+(unavailable.length?'\n'+unavailable.map(p=>safe(p.name)+' — '+money(p.price)+' (availability not confirmed)').join('\n')+'\nI’ve asked our sales team to verify these items.':'')};
    }
    return result;
  }
  // Product-reference enquiries update browsing focus, but do not change the
  // cart, delivery or payment quote. Use verified catalogue
  // identity, never the most recently recognised image or a guessed alternative.
  async function answerReferencedStock(item:SaleItem,referencedVariantId?:string):Promise<Answer>{
    if(!fresh){await recoverCatalogue();const updated=products.find(p=>p.id===item.id);if(!fresh||!updated)return reply('I can’t confirm current stock for that item right now. Please try again shortly.');item=updated;}
    const variants=item.variants?await variantOptions(item):[];
    const available=variants.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0);
    const confirmed=item.variants?available.length>0:item.stockQuantity!==null&&item.stockQuantity>0;
    const soldOut=item.variants?variants.length>0&&variants.every(v=>v.stockQuantity===0):item.stockQuantity===0;
    console.info('DBK204D_REFERENCED_STOCK',{result:confirmed?'available':soldOut?'out_of_stock':'unverified'});
    if(!confirmed)return reply(`${safe(item.name)} ${soldOut?'is currently showing as out of stock.':'— I can’t confirm current stock right now.'}`);
    const selected=referencedVariantId?variants.find(v=>v.id===referencedVariantId):undefined;
    const prior=await readBrowse();
    // Bind the next colour/quantity answer to this exact product, not an
    // unrelated earlier shortlist. Existing selection for this item is retained.
    if(prior.ids.length!==1||prior.ids[0]!==item.id)await show([item]);
    if(available.length)await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${item.id},pending_purchase_stage='offer',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_stage IS NULL AND pending_variant_product_id IS NULL`;
    const detail=available.length?' Available options:\n'+available.slice(0,8).map(v=>`${safe(v.label)} — ${money(v.price)}`).join('\n')+(available.length>8?'\nThere are more options; tell me what design you prefer.':''):item.variants?'':' — '+money(item.price)+'. No separate variants are listed.';
    const stockText=selected?`${safe(item.name)} (${safe(selected.label)}) ${selected.stockQuantity===null?'— I can’t confirm stock of this exact option.':selected.stockQuantity>0?'is in stock.':'is currently showing as out of stock.'}`:`Yes, ${safe(item.name)} is in stock.`;
    return reply(`${stockText}${detail}${available.length?'\nWhich option do you like?':''}`);
  }
  // Stock questions are informational, not instructions to order. Check the
  // requested attributes before offering any alternatives, even during checkout.
  async function answerNamedStock(query:string):Promise<Answer>{
    if(!fresh)await recoverCatalogue();
    if(!fresh)return reply('I can’t confirm current stock right now. Please try again shortly.');
    // Resolve legacy boolean-only variant snapshots when the product family is known.
    const family=stockAlternativeTarget(query)||query;
    const legacy=products.filter(p=>p.variants&&!p.variantOptions?.length&&shoppingGroups(query).some(q=>stockCatalogueMatches(stockAlternativeTarget(q)||q,[p]).length||stockCatalogueMatches(q,[p]).length));
    if(legacy.length){
      const updated=new Map(await Promise.all(legacy.slice(0,12).map(async p=>[p.id,await variantOptions(p).catch(()=>[])] as const)));
      products=products.map(p=>updated.has(p.id)?{...p,variantOptions:updated.get(p.id)}:p);
    }
    const groups=shoppingGroups(query);
    if(groups.length>1&&!stockCatalogueMatches(query,products).length){
      const results=groups.map(name=>({name,matches:stockCatalogueMatches(name,products)}));
      const found=[...new Map(results.flatMap(r=>r.matches.filter(m=>m.stock!==null&&m.stock>0).map(m=>[m.product.id,m.product] as const))).values()].slice(0,5);
      const status=results.map(({name,matches})=>{
        const available=matches.filter(m=>m.stock!==null&&m.stock>0);
        return available.length?'Yes, '+safe(name)+' is available.':matches.some(m=>m.stock===null)?'I can’t confirm stock for '+safe(name)+' right now.':matches.length?'Sorry, '+safe(name)+' is currently out of stock.':'I couldn’t find '+safe(name)+' in our current catalogue.';
      }).join('\n');
      if(!found.length)return reply(status);
      const result=await show(found,false,{query:query.slice(0,150),category:null,seen:found.map(p=>p.id),asked:true,photo:false});
      return {...result,reply:status+'\n\n'+result.reply};
    }
    const matches=stockCatalogueMatches(query,products);
    const available=matches.filter(m=>m.stock!==null&&m.stock>0);
    const familyMatches=stockCatalogueMatches(family,products);
    const unknown=matches.some(m=>m.stock===null)||familyMatches.some(m=>m.product.variants&&!m.variant);
    const other=familyMatches.filter(m=>m.stock!==null&&m.stock>0);
    const swahili=/^(?:mko na|mna|mnazo)\b/i.test(originalText);
    const state=available.length?'available':unknown?'unverified':matches.length?'out_of_stock':'not_listed';
    console.info('DBK204H_STOCK_ENQUIRY',{state,matchedProducts:new Set(matches.map(m=>m.product.id)).size,availableVariants:available.length});
    const selected=available.length?available:other;
    const unique=[...new Map(selected.map(m=>[m.product.id,m.product])).values()].slice(0,5);
    const prefix=available.length?(swahili?'Ndiyo, tunazo.':'Yes, we do.'):
      unknown?'I can’t confirm stock for '+safe(query)+' right now.':matches.length||familyMatches.length?'No, we don’t have '+safe(query)+' in stock right now.':'I couldn’t find '+safe(query)+' in our current catalogue.';
    const broadPaper=/^(?:personal |art |imported |picture |photo )?(?:portraits?|frames?|prints?)$/i.test(query.trim());
    const unavailablePaper=broadPaper?matches.filter(m=>m.stock===0):[];
    const unavailableNote=unavailablePaper.length?'\n\nCurrently out of stock:\n'+unavailablePaper.map(m=>'• '+safe(m.product.name)+(m.variant?' ('+safe(m.variant.label)+')':'')+' — '+money(m.variant?.price??m.product.price)).join('\n'):'';
    if(!unique.length)return reply(prefix+unavailableNote);
    const chosen=available.length&&available.length===1?available[0]:undefined;
    const variant=chosen?.variant;
    const result=await show(unique,false,{query:query.slice(0,150),category:browseCategory(family,products),seen:unique.map(p=>p.id),asked:true,photo:false,...(chosen&&variant?{visualSelection:{productId:chosen.product.id,variantId:variant.id,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS}}:{})});
    if(chosen&&variant)await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${chosen.product.id}`;
    const rows=unique.map((p,i)=>{
      const entries=selected.filter(m=>m.product.id===p.id);
      const options=entries.flatMap(m=>m.variant?[`${safe(m.variant.label)} — ${money(m.variant.price)}${offer(p,m.variant.price,m.stock)}`]:[]);
      return `${i+1}. ${safe(p.name)}${options.length?'\n'+options.slice(0,8).join('\n')+(options.length>8?'\nMore options available.':''):' — '+money(p.price)+offer(p,p.price,p.stockQuantity)}\nhttps://decorbykasiwa.co.ke/shop/${encodeURIComponent(p.slug)}`;
    });
    const images=unique.flatMap(p=>{
      const options=selected.filter(m=>m.product.id===p.id).flatMap(m=>m.variant?[m.variant]:[]);
      // Never illustrate a specifically requested colour with another variant.
      const exactImages=options.length?variantPhotos(p,options,(item,v)=>`${safe(item.name)} (${safe(v.label)}) — ${money(v.price)}`):[];
      return exactImages.length?exactImages:(!options.length||family===query&&!available.length||family===query&&stockCatalogueMatches(query,[p]).length===(p.variantOptions||[]).length)?productPhotos([p],item=>`${safe(item.name)} — ${money(item.price)}\nProduct reference photo`):[];
    }).slice(0,5);
    return {...result,images,reply:prefix+'\n'+(available.length?'Here '+(unique.length===1?'is what we have:':'are some available options:'):'But we do have these options available:')+'\n\n'+rows.join('\n\n')+'\n\n'+(available.length&&chosen&&variant?'How many would you like?':'Which would you prefer?')+unavailableNote};
  }
  if(agent&&!visual&&!quoted&&!requestedEdits&&!basketAction&&!checkoutWords&&!purchaseWords&&!trustedSlug){
    // Model can classify unfamiliar stock phrasing; its query must retain literal
    // customer evidence. Explicit names always win over the model proposal.
    const semanticStock=agentPlan?.action==='stock'&&agentPlan.query&&originalText.toLowerCase().includes(agentPlan.query.toLowerCase())&&
      !/\b(?:pay|payment|mpesa|stk|cart|checkout|delivery|refund|cancel|remove|add|not|don't|dont|instead)\b/i.test(originalText)?(stockInquiryTarget(agentPlan.query)||cleanProductQuery(agentPlan.query)):null;
    if((literalStockTarget||semanticStock)&&!portraitQuery&&!listPortraitSizes&&!broadFlowerEnquiry(originalText))return answerNamedStock((literalStockTarget||semanticStock)!);
  }
  if(agent&&!visual&&quoted?.role==='assistant'&&referencedProductInquiry(originalText)){
    const slug=trustedProductSlug(quoted.text);
    const resolve=()=>slug?products.filter(p=>p.slug===slug):products.filter(p=>p.id===quotedCatalogueProduct(quoted.text,products)?.id);
    let matches=resolve();if(!fresh||!matches.length){await recoverCatalogue();matches=resolve();}
    if(matches.length===1)return answerReferencedStock(matches[0]);
    return reply('Which exact product in that message should I check?');
  }
  if(agent&&!visual&&fresh&&agentPlan&&!['PAY','PAY_PHONE','PAY_OTHER_PHONE','PICKUP','CHECKOUT','CHECK OUT','CART','PAYMENT STATUS','CANCEL PAYMENT','CANCEL CHECKOUT','CLEAR CART'].includes(cmd)&&!requestedEdits&&!basketAction){
    const plan=agentPlan;
    const prior=await readBrowse();
    const pendingRows=(await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
    const purchase=(await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
    const known=plan.productId?products.filter(p=>p.id===plan.productId&&(prior.ids.includes(p.id)||p.id===purchase?.pending_purchase_product_id||p.id===pendingRows?.pending_variant_product_id)):exactCatalogueIdentity(plan.query,products);
    const item=known.length===1&&browseInStock(known[0])?known[0]:undefined;
    const scoped=!!item&&(!pendingRows||pendingRows.pending_variant_product_id===item.id);
    if(plan.action==='purchase_selection'&&scoped&&item&&prior.ids.includes(item.id)&&!prior.state?.naturalRequest&&!quoted&&clearInstruction(originalText)){
      console.info('DBK204B_ACTION_EXECUTION',{action:plan.action,source:'openai'});return focusProduct(item,'purchase');
    }
    if(plan.action==='purchase_quantity'&&scoped&&item&&!pendingRows&&!quoted&&!prior.state?.naturalRequest&&purchase?.pending_purchase_product_id===item.id&&purchase.pending_purchase_stage==='quantity'&&prior.ids.length===1&&prior.ids[0]===item.id&&clearInstruction(originalText)&&!/\b(?:price|bei|cost|how much|stock|available|or|ama|instead|badala|delivery|deliver|pay|payment|remove|change|refund|can|could|would)\b/i.test(originalText)&&Number.isSafeInteger(plan.quantity)&&plan.quantity!>=1&&plan.quantity!<=20){
      const literalQuantity=purchaseFollowup(originalText);
      if(literalQuantity?.kind==='reject'||literalQuantity?.kind==='quantity'&&literalQuantity.quantity!==plan.quantity)return reply(`You were choosing ${safe(item.name)}. Please confirm the quantity. Nothing has changed.`);
      const existing=await productionCustomerOrder(waId);if(existing&&['starting','prompt_sent','review_required'].includes(String(existing.status)))return paymentStatus();
      const selected=prior.state?.visualSelection;
      if(selected){if(selected.productId!==item.id||selected.expiresAt<=Date.now())return focusProduct(item,'purchase');const variant=(await variantOptions(item)).find(v=>v.id===selected.variantId);if(!variant||variant.stockQuantity===null||variant.stockQuantity<plan.quantity!)return reply(`I can’t confirm that quantity of ${safe(item.name)}. Nothing has changed.`);console.info('DBK204B_ACTION_EXECUTION',{action:plan.action,source:'openai'});return addItem(item,plan.quantity!,variant,true);}
      console.info('DBK204B_ACTION_EXECUTION',{action:plan.action,source:'openai'});return completeNaturalSelection(item,plan.quantity!,null,false);
    }
    // Do not replace a pending product or multi-product draft with a read-only lookup.
    if(['product','price','options','photo'].includes(plan.action)&&scoped&&item&&!portraitQuery&&!listPortraitSizes&&!prior.state?.naturalRequest&&!pendingRows&&!quoted&&!explicitQuantityRequest(originalText)&&!namedOrderRequest(text)&&!purchaseFollowup(originalText)){
      console.info('DBK204B_ACTION_EXECUTION',{action:plan.action,source:'openai'});const result=await focusProduct(item,plan.action==='options'?'options':plan.action==='price'?'price':'identify');return plan.action==='photo'?showProductPhotos(result,item,item.variants?(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0):[],true):result;
    }
    if(plan.action==='search'&&plan.query&&!pendingRows&&!purchase&&!prior.state?.naturalRequest&&!quoted&&!portraitQuery&&!listPortraitSizes&&!explicitQuantityRequest(originalText)&&!namedOrderRequest(text)&&!purchaseFollowup(originalText)&&groupedMatches(plan.query,products).items.length){
      console.info('DBK204B_ACTION_EXECUTION',{action:'search',source:'openai'});return showSearch(plan.query);
    }
    if((plan.action==='resume'||plan.action==='clarify')&&!portraitQuery&&!listPortraitSizes&&!quoted&&!explicitQuantityRequest(originalText)&&!purchaseFollowup(originalText)){

      const c=await cart(waId,products),o=await productionCustomerOrder(waId);
      if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();
      console.info('DBK204B_ACTION_EXECUTION',{action:plan.action,source:'openai'});
      if(pendingRows){const selected=products.find(p=>p.id===pendingRows.pending_variant_product_id);if(selected)return reply(`I still have ${Number(pendingRows.pending_variant_quantity)} × ${safe(selected.name)} selected. Which options and quantities would you like?`);}
      if(purchase){const selected=products.find(p=>p.id===purchase.pending_purchase_product_id);if(selected)return reply(`We were discussing ${safe(selected.name)}. ${purchase.pending_purchase_stage==='quantity'?'How many would you like?':'Would you like to order it?'}`);}
      if(!pendingRows&&!purchase&&o?.status==='quoted'&&fulfilmentConfirmed(o)&&Date.parse(String(o.expires_at))>Date.now()&&(!deliveryContext||o.fulfillment_mode==='delivery'&&o.delivery_location===deliveryContext.location&&o.delivery_county===deliveryContext.county))return reply(paymentQuestion(o));
      if(c.lines.length)return reply(cartSummary(c)+`\n${deliveryContext?.county?'Delivery is set to '+safe(deliveryContext.location)+'. ':''}Would you like to change anything or confirm your total?`);
      if(prior.state?.category==='personal portraits')return reply('Your portrait request is still here. Which size would you like me to check?');
      if(prior.ids.length===1){const selected=products.find(p=>p.id===prior.ids[0]);if(selected)return focusProduct(selected,'purchase');}
      if(prior.ids.length)return reply('We were looking at '+prior.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p).map(p=>safe(p.name)).join(', ')+'. Which would you prefer?');
    }
  }
  if(trustedSlug){if(!fresh)await recoverCatalogue();const matches=products.filter(p=>p.slug===trustedSlug);if(fresh&&matches.length===1)return focusProduct(matches[0],'identify');return reply('I couldn’t verify that product link in the current catalogue. Could you share the product name?');}
  if(!visual&&quoted&&pointerOnly(originalText)){
    if(quoted.role==='unknown'||!quoted.text)return reply('I can’t find the earlier message. Could you tell me which part you mean?');
    const town=quoted.role==='customer'?deliveryLocation(quoted.text,true):null;
    const county=town?knownCounty(town):undefined;
    if(town&&county){const fee=countyDeliveryFee((await getPublishedKnowledge()).delivery,county);if(fee!==null)return reply(`Delivery to ${safe(town)} (${county} County) is ${money(fee)}. Would you like delivery there?`);}
    const referenced=agent?quotedCatalogueProduct(quoted.text,products):undefined;
    if(referenced&&fresh&&quoted.role==='assistant')return focusProduct(referenced,'purchase');
    const exact=exactCatalogueIdentity(cleanProductQuery(quoted.text),products);
    if(fresh&&exact.length===1)return focusProduct(exact[0],'identify');
    const previous=await readBrowse();const options=previous.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p);
    const plan=await planShopping(originalText,options,[],await previousReply(),fresh?products:[],[],contextualPilot,undefined,quoted);
    if(plan&&['photo','price','details','search'].includes(plan.intent)&&!plan.proposal&&plan.query){const found=exactCatalogueIdentity(plan.query,products);if(fresh&&found.length===1&&exactCatalogueIdentity(cleanProductQuery(quoted.text),products).some(p=>p.id===found[0].id))return focusProduct(found[0],plan.intent==='price'?'price':'identify');}
    if(plan?.intent==='clarify'&&safeLearningQuestion(plan.message))return reply(plan.message);
    return reply('I see the earlier message. What would you like me to check about it?');
  }
  // Visual suggestions are strictly read-only. Never pass model output or an
  // image caption through the normal cart or payment command parser.
  if(listPortraitSizes){
    const sized=(p:SaleItem)=>personalPortrait(p)&&explicitPaperSizes(p.name).length>0;
    if(!fresh||!products.some(sized))await recoverCatalogue();
    if(!fresh)return reply('I can’t refresh the portrait catalogue right now. Your photo is still in this chat. Please try again shortly.');
    const available=products.filter(p=>sized(p)&&browseInStock(p)).sort((a,b)=>explicitPaperSizes(a.name)[0].localeCompare(explicitPaperSizes(b.name)[0]));
    const unavailable=products.filter(p=>sized(p)&&!browseInStock(p));
    const note=unavailable.length?'\n\nOther catalogue sizes (not currently available to order):\n'+unavailable.map(p=>safe(p.name)+' — '+money(p.price)+(p.variants?p.variantOptions?.length&&p.variantOptions.every(v=>v.stockQuantity===0)?' (out of stock)':' (availability not confirmed)':p.stockQuantity===0?' (out of stock)':' (availability not confirmed)')).join('\n'):'';
    if(!available.length)return reply('I can’t confirm any portrait sizes in stock right now. Your photo is still in this chat.'+note);
    const result=await show(available.slice(0,8),false,{query:'personal portraits',category:'personal portraits',seen:available.slice(0,8).map(p=>p.id),asked:false,photo:true});
    return {...result,reply:result.reply+note};
  }
  if(portraitQuery){
    const size=portraitSize!;
    const match=(p:SaleItem)=>personalPortrait(p)&&explicitPaperSizes(p.name).includes(size.toLowerCase());
    if(!fresh||!products.some(match))await recoverCatalogue();
    const candidates=products.filter(match);
    if(!fresh||!candidates.length){await flagReview('Stock verification');return reply(`I haven’t confirmed a ${size} personal portrait in the current catalogue. I’ve asked our team to check. Your photos are in this chat.`);}
    const available=candidates.filter(browseInStock);
    if(!available.length){await flagReview('Stock verification');return reply(`I found ${size} personal portraits, but I need our team to confirm availability.`);}
    const state:BrowseContext={query:portraitQuery,category:'personal portraits',seen:available.map(p=>p.id),asked:false,photo:true,portraitCarry:{expiresAt:Date.now()+CHECKOUT_CONTEXT_MS,size}};
    if(available.length===1){const item=available[0];await show([item],false,state);await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id}`;return reply(`${safe(item.name)} — ${money(item.price)}${item.wholesalePrice&&item.wholesaleMinQuantity?`. ${item.wholesaleMinQuantity}+ at ${money(item.wholesalePrice)} each`:''}. How many personal portraits would you like?`);}
    return show(available.slice(0,5),false,state);
  }
  if(visual){
    if(visual.visionStatus==='unavailable'&&!visual.query&&!visual.image&&!visual.imageUrl&&!visual.productSlug&&(pointerOnly(text)||productOptionsRequest(text)||productSizeRequest(text)||explicitProductChoice(text)||/^(?:do you have (?:this|that|these|those)|and this one|yes\s+a\s*[0-6])[.!?]*$/i.test(text))){await flagReview('Product search');return reply('I can’t retrieve the referenced image or product right now. I’ve asked our team to check this chat. You can also send the product name.');}
    if(!fresh||visual.image&&!visual.imageUrl)await recoverCatalogue();
    if(visual.productSlug||visual.imageUrl){
      const matches=resolvePhotoProduct(products,visual);
      if(!matches.length||matches.length>1)return reply('I can’t identify that exact product from the referenced message. Please send its name or a new photo. Nothing has been added.');
      const kind=productSizeRequest(text)?'size':productOptionsRequest(text)?'options':productCustomizationRequest(text)?'custom':explicitProductChoice(text)||/^(?:yes (?:this|that)(?: one)?|yes|ndio|hio ndio|hiyo ndio|hii ndio|nataka (?:hii|hiyo|hio)|this one|that one)[.!?]*$/i.test(text.trim())?'purchase':null;
      if(matches.length===1){
        const item=matches[0];const picked=resolvePhotoVariant(item,visual.imageUrl);
        if(agent&&referencedProductInquiry(originalText))return answerReferencedStock(item,picked?.id);
        if(picked&&kind==='purchase'){
          if(!fresh||picked.stockQuantity===null||picked.stockQuantity<=0){await flagReview('Stock verification');return reply('I can’t confirm stock of that exact option right now. Nothing has been added.');}
          await show([item],false,{query:item.name.slice(0,150),category:null,seen:[item.id],asked:true,photo:true,visualSelection:{productId:item.id,variantId:picked.id,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS}});
          await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${item.id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
          return reply(`${safe(item.name)} (${safe(picked.label)}) — ${money(picked.price)}. How many would you like?`);
        }
        if(contextualRequest(text)?.intent==='price'||/^(?:how much|bei gani|bei ngapi|hii ni bei gani)[.!?]*$/i.test(text.trim())){if(!fresh)return reply('I can’t confirm current pricing right now. Please try again shortly.');return picked?reply(`${safe(item.name)} (${safe(picked.label)}) — ${money(picked.price)} each.${offer(item,picked.price,picked.stockQuantity)}`):reply(`${safe(item.name)} — ${money(item.price)}${item.variants?' (price may vary by option)':''}.`);}
        if(kind)return focusProduct(item,kind);
      }
      if(kind)return reply('Which exact product do you mean? Please send its name so I can confirm it. Nothing has been added.');
      if(agent&&matches.length===1)return reply(`You’re referring to ${safe(matches[0].name)}. What would you like to know about it?`);
      if(visual.productSlug&&matches.length===1)return show(matches);
    }
    const previous=await readBrowse();
    const captionQuery=browseSearchText(text.replace(/\b(?:this|that|same) (?:size|design|colour|color)\b/gi,'').replace(/\b(?:this|that)\b/gi,'').trim(),products);
    const evidence=visualIdentity(visual,products);
    const query=evidence.item?.name||evidence.names[0]||visual.query||captionQuery||visual.searchTerms?.[0]||(!visual.image?previous.state?.query:'')||'';
    if(visual.visionStatus==='unavailable'&&!query&&!visual.imageUrl&&aiMessageBlocked()){await flagReview('Product search');return reply('I couldn’t check the photo right now. I’ve flagged it for our team. You can also send the product name.');}
    if(visual.visionStatus==='unavailable'&&!query&&!visual.imageUrl){await saveEmptyBrowse({query:'',category:null,seen:[],asked:true,photo:true});return reply('I couldn’t read the photo just now. What type of product is it?');}
    const terms=[...new Set([...evidence.names,...(visual.searchTerms||[]),...(visual.query?[visual.query]:[])])].slice(0,8);
    if(!fresh)return browsePage(query,null,true,[],false,false,terms);
    let matched=visual.imageUrl?products.filter(p=>p.stockQuantity!==0&&(p.imageUrl===visual.imageUrl||p.variantOptions?.some(v=>v.imageUrl===visual.imageUrl))).slice(0,3):query&&!visual.image?visualCatalogueMatches(query,products,12,false):[];
    if(visual.image&&!visual.imageUrl&&query&&!evidence.item&&!evidence.names.length){
      // Include zero-stock catalogue images for identification only. These
      // records are never added to a purchasable shortlist.
      matched=rankVisualCandidates({...visual,query:visual.query||query},products,12);
      console.info('DBK204E_RANK',{reason:evidence.reason,candidateIds:matched.map(p=>p.id),namedId:null});
    }
    if(visual.offerText&&/\b(?:offer|promo|deal|discount|still available|pcs|pieces)\b/i.test(text)){
      const found=evidence.item?[evidence.item]:visual.query?visualCatalogueMatches(visual.query,products,5,false):[];
      const base=found.length?await show(found,true):reply('I can help check the advertised product.');
      await flagReview('Advertised offer verification');
      return {...base,reply:`The screenshot appears to advertise: ${safe(visual.offerText)}. I can’t verify that this offer is still active from a screenshot alone. I’ve asked our team to check the offer.${found.length?' The catalogue prices below are current listed prices, not the advertised bundle.':''}\n\n${base.reply}`};
    }
    const possibleIdentity=visual.imageUrl?products.filter(p=>p.imageUrl===visual.imageUrl||p.variantOptions?.some(v=>v.imageUrl===visual.imageUrl)):evidence.item?[evidence.item]:evidence.reason==='visual_only'&&!visual.image?exactCatalogueIdentity(query,products):[];
    if(evidence.item&&!visual.imageUrl)console.info('DBK204E_MATCH',{source:'named_evidence',productId:evidence.item.id,available:browseInStock(evidence.item),comparisonSkipped:true});
    if(!visual.imageUrl&&possibleIdentity.length===1&&browseInStock(possibleIdentity[0]))return browsePage(query,null,true,possibleIdentity,false,false,terms);
    if(possibleIdentity.length===1&&!browseInStock(possibleIdentity[0])){
      const item=possibleIdentity[0];await flagReview('Stock verification');await saveEmptyBrowse({query:item.name.slice(0,150),category:browseCategory(item.name,products),seen:[],asked:false,photo:true});
      return {reply:`${visual.imageUrl?'This product is':'A possible match is'} ${safe(item.name)} — ${money(item.price)}. Its availability is not confirmed right now. I’ve asked our sales team to check. Reply “Show more” for other options.`,images:item.imageUrl?[{url:item.imageUrl,caption:safe(item.name)+' — stock check requested'}]:[]};
    }
    // An unresolved or conflicting readable label is not permission to silently
    // replace the named product with a visual/category approximation.
    if(evidence.names.length&&!evidence.item&&!visual.imageUrl){
      console.info('DBK204E_MATCH',{source:'unresolved_named_evidence',reason:evidence.reason,comparisonSkipped:true});
      if(evidence.reason==='ambiguous'){
        const named=products.filter(p=>evidence.names.some(n=>exactCatalogueIdentity(n,[p]).length)&&browseInStock(p));
        if(named.length){const result=await show(named.slice(0,5),true,{query:query.slice(0,150),category:null,seen:named.slice(0,5).map(p=>p.id),asked:true,photo:true},true);return {...result,reply:'I found more than one possible product name. Which of these did you mean?\n\n'+result.reply};}
        return reply('I found conflicting product names. Which item in the photo are you interested in?');
      }
      const alternatives=await browsePage(query,null,true,[],false,false,terms);
      return {...alternatives,reply:'I couldn’t confirm the product name shown or mentioned. Any suggestions below are alternatives, not a confirmed match.\n\n'+alternatives.reply};
    }
    if(visual.image)matched=await compareCataloguePhotos(visual.image,matched);
    if(visual.image)console.info('DBK204E_MATCH',{source:matched.length?'visual_comparison':'unverified_alternatives',matchedIds:matched.map(p=>p.id)});
    else matched=matched.slice(0,3);
    if(visual.image&&matched.length===1&&!browseInStock(matched[0])){
      const item=matched[0];await flagReview('Stock verification');await saveEmptyBrowse({query:item.name.slice(0,150),category:browseCategory(item.name,products),seen:[],asked:false,photo:true});
      return {reply:`This looks similar to ${safe(item.name)} — ${money(item.price)}. Its availability is not confirmed right now. I’ve asked our sales team to check. Reply “Show more” for other options.`,images:item.imageUrl?[{url:item.imageUrl,caption:safe(item.name)+' — stock check requested'}]:[]};
    }
    if(visual.image&&matched.some(p=>!browseInStock(p))){await flagReview('Stock verification');matched=matched.filter(browseInStock);}
    if(visual.imageUrl&&matched.length===1&&/^(?:yes (?:this|that)(?: one)?|yes|ndio)[.!?]*$/i.test(text.trim())){
      const item=matched[0];await show([item]);
      await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id}`;
      return reply(`Perfect, ${safe(item.name)} — ${money(item.price)}. How many would you like?`);
    }
    if(matched.length){
      if(query&&!visual.imageUrl)return browsePage(query,null,true,matched,false,false,terms);
      const result=await show(matched,true);
      return {...result,reply:'These may match the photo.\n\n'+result.reply};
    }
    // A failed visual comparison still allows category browsing, not a false exact match.
    return browsePage(query,!visual.image&&previous.state&&previous.state.query===query&&!previous.ids.length?previous.state:null,true,[],false,false,terms);
  }
  if(/^(?:do you have (?:this|that|these|those)|is this available|are these available|this is the product|and this one)[.!?]*$/i.test(text)){
    const prior=await readBrowse();
    if(prior.state?.photo){
      const choices=prior.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p);
      if(choices.length===1&&fresh&&browseInStock(choices[0]))return focusProduct(choices[0],'identify');
      if(choices.length>1)return reply('I’ve shown the closest catalogue matches above. Which one looks right, or what name is shown on your screenshot?');
      await flagReview('Product search');return reply('I have your photo. I haven’t confirmed the exact match yet, so I’ve asked our team to check it.');
    }
  }
  if(/^(?:😅|🙄|nkt+|not among (?:these|those)|none of (?:these|those)|none of them|not the one)[.!?]*$/iu.test(text.trim())){const {state}=await readBrowse();if(state)return browsePage(state.query,state,state.photo,[],false,true);}
  if(!visual&&/^(?:yes[,. ]+)?(?:show(?: me)?(?: (?:some|the))? options|options|nikushow options|nionyeshe|ni show|show me|show us|show me flowers)[.!?]*$/i.test(originalText)&&['Yes, tunazo flowers 😊 Kuna aina fulani unatafuta ama nikushow options?','Yes, we have flowers 😊 Are you looking for a particular type, or would you like to see some options?'].includes(await previousReply()))return browsePage('flowers');
  if(!visual&&(productSizeRequest(text)||productOptionsRequest(text)||productCustomizationRequest(text)||explicitProductChoice(text))){
    const {ids}=await readBrowse();
    const choices=ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p);
    const sizes=explicitPaperSizes(text);
    const price=/@\s*(\d+(?:\.\d+)?)\b/.exec(text);
    const target=/\b(?:size|dimensions?|measurements?) (?:of|for) (?:the )?(.+?)[.!?]*$/i.exec(text)?.[1];
    const namedTarget=target&&!/^(?:this|that|it|this one|that one|the product|the item)$/i.test(target)?target:null;
    const pool=namedTarget?relevantProducts(namedTarget,products,products.length):choices;
    const narrowed=pool.filter(p=>(!sizes.length||sizes.every(s=>explicitPaperSizes(p.name).includes(s)))&&(!price||p.price===Number(price[1])));
    const kind=productSizeRequest(text)?'size':productOptionsRequest(text)?'options':productCustomizationRequest(text)?'custom':'purchase';
    if(narrowed.length===1&&(namedTarget||choices.length===ids.length))return focusProduct(narrowed[0],kind);
    if(choices.length>1&&kind==='options'&&colourRequest(text)&&/\b(?:pillows?|cushions?|vases?|wrappers?)\b/i.test(text))return show(choices,false,(await readBrowse()).state,false,true);
    if(choices.length>1&&kind!=='purchase')return reply('Which product do you mean? Reply to its photo or tell me its name.');
    if(choices.length>1&&kind==='purchase')return reply('Which product would you like to order? '+choices.map((p,i)=>`${i+1}. ${safe(p.name)}`).join('\n')+'\nReply with its name or number.');
    if(kind==='size'||kind==='options'||kind==='custom')return reply('Which product would you like to know about? Please send its name or reply to its photo.');
  }
  if(moreProducts(text)||browseFollowup(text)){
    const {state,ids}=await readBrowse();
    if(state){
      if(!fresh)return reply('Our catalogue is refreshing. Please try again shortly.');
      if(moreProducts(text)){
        const requested=browseCategory(text,products);
        return requested&&requested!==state.category?browsePage(requested):browsePage(state.query,state,state.photo,[],false,true);
      }
      const page=ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p&&(browseInStock(p)||p.stockQuantity===null));
      if(page.length){
        if(page.length!==ids.length)return reply('Some of those products have changed availability. Reply “'+(state.category?'Other '+state.category:'Show more')+'” to see more current options, or send the product name.');
        const exact=browseCandidates(state.query,products).exact;
        const result=await show(page,false,state,state.photo||page.some(p=>!exact.some(x=>x.id===p.id)),colourRequest(text));
        return {...result,reply:result.reply+(state.category?`\nFor more options, reply “Other ${state.category}”.`:'')};
      }
      return reply('I haven’t confirmed availability for that item yet. '+browseWebsite);
    }
    if(moreProducts(text)&&browseCategory(text,products))return browsePage(browseCategory(text,products)!);
    if(moreProducts(text))return reply('Which product category would you like to browse?');
  }

  async function completeNaturalSelection(item:SaleItem,qty:number,colour:string|null,swahili:boolean):Promise<Answer>{
    if(item.variants){
      const options=colourOptions(item,await variantOptions(item),colour).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=(agent?1:qty));
      if(!options.length||options.reduce((n,v)=>n+(v.stockQuantity??0),0)<qty){await clearPending();await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply(swahili?`Sijathibitisha stock ya ${qty} ${safe(item.name)}${colour?' ('+colour+')':''}.`:`I can't confirm stock for ${qty} ${safe(item.name)}${colour?' ('+colour+')':''}. Nothing has been added.`);}
      await show([item]);
      if(options.length===1&&(!agent||colour)){const result=await addItem(item,qty,options[0],true);return showProductPhotos(result,item,[options[0]]);}
      await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=${item.id},pending_variant_quantity=${qty},pending_variant_ids=${JSON.stringify(options.slice(0,8).map(v=>v.id))}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
      await clearPurchase();return describe(item,options.slice(0,8),qty);
    }
    await show([item]);const result=await addItem(item,qty,undefined,true);return showProductPhotos(result,item);
  }
  async function naturalPriceOptions(items:SaleItem[],qty:number,colour:string|null){
    const lines:string[]=[];
    for(const item of items){
      const options=item.variants?colourOptions(item,await variantOptions(item),colour).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=qty):(!colour||matchesColour(item.name,colour))&&item.stockQuantity!==null&&item.stockQuantity>=qty?[{label:'',price:item.price}]:[];
      if(!options.length){lines.push(`${safe(item.name)}: stock for ${qty} not confirmed`);continue;}
      for(const v of options.slice(0,4)){
        const unit=whatsappQuantityUnitPrice(item,qty,v.price);
        lines.push(`${safe(item.name)}${v.label?' ('+safe(v.label)+')':''}: ${qty} × ${money(unit)} = ${money(Math.round(unit*100)*qty/100)}${unit<v.price?' (wholesale)':''}`);
      }
    }
    return lines.join('\n');
  }
  // Reuse the existing shortlist JSON; no schema change. An ambiguous request
  // expires after 48 hours and cannot alter an active payment or infer consent.
  if(!visual){
    const qtyQuestion=referencedQuantityPrice(originalText);
    const pendingSelection=purchaseFollowup(text);
    const possiblySelecting=pendingSelection!==null||purchaseWords||/^SELECT \d{1,2}$|^ADD(?: |$)/.test(cmd);
    const prior=qtyQuestion!==null||possiblySelecting||/^[\p{L}\p{N} .'-]{4,100}$/u.test(originalText)?await readBrowse():null;
    const n=prior?.state?.naturalRequest;
    const pending=n&&n.expiresAt>Date.now()&&n.expiresAt<=Date.now()+CHECKOUT_CONTEXT_MS&&prior&&(prior.ids.length>1&&prior.ids.length<=4||prior.ids.length===1&&n.proposedId===prior.ids[0])?n:null;
    const items=pending&&prior?prior.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p):[];
    const proposed=pending?.proposedId?items.find(p=>p.id===pending.proposedId):undefined;
    const proposalText=proposed?`Would you like me to add ${pending!.quantity} × ${safe(proposed.name)}${pending!.colour?' ('+pending!.colour+')':''} to your cart?`:'';
    const priorReply=pending?await recentActionReply():'';
    const proposalActive=!!proposed&&priorReply===proposalText;
    const recentClarification=pending&&(proposalActive||/^(?:Sawa, unataka|You'd like|Kwa hizo|For those|Which design did you mean\?)/i.test(priorReply));
    if(qtyQuestion!==null){
      if(!fresh)return reply('I need to check current prices and stock first. Nothing has changed.');
      if(qtyQuestion<1||qtyQuestion>20)return reply('Please choose a quantity between 1 and 20.');
      if(pending&&recentClarification){
        if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. No payment has been requested.');
        if(qtyQuestion!==pending.quantity)return reply(`You asked for ${pending.quantity} earlier. Please confirm the design and new quantity together so I don’t change your order by mistake.`);
        if(!prior||items.length!==prior.ids.length)return reply('Some options have changed. Please tell me which design you want so I can recheck it.');
        return reply((pending.swahili?`Kwa hizo ${qtyQuestion}:`:`For those ${qtyQuestion}:`)+`\n${await naturalPriceOptions(items,qtyQuestion,pending.colour)}\n${pending.swahili?'Unaprefer design gani?':'Which design would you prefer?'} Nothing has been added.`);
      }
      const current=await cart(waId,products);
      // A product can now have multiple cart rows. Quote the selected product,
      // not an unrelated line or the entire basket.
      const lines=prior?.ids.length===1?current.lines.filter(l=>l.item.id===prior.ids[0]):[];
      if(!current.invalid&&lines.length&&lines.reduce((n,l)=>n+l.quantity,0)===qtyQuestion){
        const subtotal=lines.reduce((n,l)=>n+l.subtotalMinor,0);
        if(lines.length===1&&subtotal===current.totalMinor){const line=lines[0];return reply(`${line.label}: ${qtyQuestion} × ${money(subtotal/100/qtyQuestion)} = ${money(subtotal/100)}. Would you like to order these?`);}
        return reply(`For those ${qtyQuestion} ${safe(lines[0].item.name)}:\n${lines.map(l=>`${l.quantity} × ${l.label} — ${money(l.subtotalMinor/100)}`).join('\n')}\nItem total: ${money(subtotal/100)}${current.totalMinor!==subtotal?`\nYour cart including other items: ${money(current.totalMinor/100)}`:''}. Would you like to order these?`);
      }
      return reply(`Which product do you mean? I’ll check the price for ${qtyQuestion}.`);
    }
    if(pending&&recentClarification&&prior&&items.length===prior.ids.length){
      const chosen=proposalActive&&/^(?:yes|yes please|sawa|ndio|ndiyo|exactly|correct|that one|hiyo ndio)[.!]*$/i.test(originalText)?proposed:pending.proposedId?null:chosenNaturalDesign(originalText,items);
      if(chosen){
        if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. No payment has been requested.');
        if(!fresh)return reply('I need to check current stock first. Nothing has been added.');
        if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
        return completeNaturalSelection(chosen,pending.quantity,pending.colour,pending.swahili);
      }
      // Use the language model to interpret paraphrases against only the offered
      // options. Its proposal is read-only until a fresh explicit confirmation.
      // Never pass a generated command into the transaction state machine.
      if(contextualPilot&&fresh&&!explicitQuantityRequest(originalText)&&!possiblySelecting&&!/[?]|\b(?:no|not|instead|cancel|remove|pay|payment|mpesa|stk|checkout|delivery|order|refund|sio|hapana|badala|change|other|another|more|new|different)\b/i.test(originalText)){
        const plan=await planShopping(originalText,items,[],priorReply,[],[],true);
        const candidate=plan&&['details','price','photo'].includes(plan.intent)&&plan.option>0&&plan.option<=items.length&&!plan.query?items[plan.option-1]:undefined;
        if(candidate&&!plan?.proposal&&prior.state){
          const next={...prior.state,naturalRequest:{...pending,proposedId:candidate.id}};
          await db`INSERT INTO public.dbk155_wa_shortlists(wa_id,product_ids,browse_context) VALUES(${waId},${JSON.stringify(prior.ids)}::jsonb,${JSON.stringify(next)}::jsonb) ON CONFLICT(wa_id) DO UPDATE SET product_ids=excluded.product_ids,browse_context=excluded.browse_context,updated_at=now()`;
          return showProductPhotos(reply(`Would you like me to add ${pending.quantity} × ${safe(candidate.name)}${pending.colour?' ('+pending.colour+')':''} to your cart?`),candidate,candidate.variants?colourOptions(candidate,await variantOptions(candidate),pending.colour).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=pending.quantity):[]);
        }
        // Do not discard a pending purchase for an ambiguous short answer.
        return reply(`Which design did you mean? I’ll keep your requested ${pending.quantity} items${pending.colour?' in '+pending.colour:''}.`);
      }
    }
    // Never fall through to the old ADD/SELECT flow for an unresolved named
    // quantity request. Its implicit quantity of one would lose the customer’s
    // original quantity and could select a different colour.
    const staleNamedChoice=n&&prior?.ids.length&&chosenNaturalDesign(originalText,prior.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p));
    if(n&&(possiblySelecting||staleNamedChoice||!!n.proposedId&&!!pending&&recentClarification)&&!explicitQuantityRequest(originalText)&&!/[?]|\b(?:instead|other|another|new|different|badala)\b/i.test(originalText)){
      if(pendingSelection?.kind==='reject'){await clearPending();await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply('No problem. What would you prefer instead?');}
      return reply(pending&&recentClarification?`Which design did you mean? Please tell me its name so I keep your requested ${pending.quantity} items.`:'Please confirm the product name, colour and quantity again so I can check the current options.');
    }
  }
  const explicitOrder=!visual?explicitQuantityRequest(originalText):null;
  const namedOrder=['CHECKOUT','CHECK OUT','PICKUP','PAY','PAY_PHONE','PAY_OTHER_PHONE','ADD'].includes(cmd)||/^ADD \d+$/.test(cmd)?null:namedOrderRequest(text);
  const wholesaleReview=(!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry');
  if(!visual&&(wholesaleReview||agent)&&(/^(?:retail|retail please|i want retail|buy at retail|i prefer retail)$/i.test(text)||agent&&agentPlan?.action==='retail'&&clearInstruction(originalText))){
    await db`UPDATE public.dbk36_wa_conversations SET staff_review_reason=NULL,updated_at=now() WHERE wa_id=${waId} AND staff_review_reason='Wholesale enquiry'`;
    if(agent){const prior=await readBrowse();const selected=prior.ids.length===1?products.find(p=>p.id===prior.ids[0]):undefined;if(selected&&fresh)return focusProduct(selected,'purchase');const c=await cart(waId,products);if(c.lines.length)return reply(cartSummary(c)+'\nWould you like to place your order?');}
    return reply('Retail pricing confirmed. What would you like to order?');
  }
  if(wholesaleReview&&!visual&&(explicitOrder||namedOrder||['PAY','PAY_PHONE','PICKUP','CHECKOUT','CHECK OUT'].includes(cmd)||/^ADD(?: |$)/.test(cmd)||purchaseFollowup(text)?.kind==='quantity'||purchaseFollowup(text)?.kind==='accept'))return reply('Our team needs to confirm your wholesale rate and quantities first. I can still show catalogue products at retail prices. If you want to order at retail instead, tell me “retail please”. No payment has been requested.');
  // Explicit new product + quantity outranks the old shortlist, but never
  // payment or support. Resolve only verified, unambiguous catalogue identities.
  if(explicitOrder){
    if(!fresh)await recoverCatalogue();
    if(!fresh)return reply('I need to check current stock first. Nothing has been added.');
    const {query,quantity:qty,colour,swahili}=explicitOrder;
    if(qty<1||qty>20)return reply(swahili?'Chagua quantity kati ya 1 na 20.':'Please choose a quantity between 1 and 20.');
    let candidates=namedOrderCandidates(query,products);
    const byColour=(p:SaleItem)=>!colour||matchesColour(p.name,colour)||(p.variantOptions||[]).some(v=>matchesColour(v.label,colour));
    let matching=candidates.filter(byColour);
    if(agent&&colour&&!matching.length&&candidates.length===1){
      await recoverCatalogue();candidates=namedOrderCandidates(query,products);matching=candidates.filter(byColour);
    }
    // The immediately preceding flower browse narrows an unqualified request;
    // do not exclude explicitly requested lights, vines or other product forms.
    const prior=await readBrowse();
    if(prior.state?.category==='flowers'&&/flowers|maua/i.test(await recentActionReply())&&!/\b(?:lights?|led|vines?|rattan|vases?|wrappers?|diffusers?)\b/i.test(query)){
      const flowerIds=new Set(browseCandidates('flowers',products).items.map(p=>p.id));
      // A product-family filter alone is not permission to choose a design.
      // If multiple true matches remain, keep asking rather than guessing.
      matching=matching.filter(p=>flowerIds.has(p.id));
    }
    if(matching.length!==1){
      const label=safe((colour?colour+' ':'')+query);
      if(matching.length>1){
        const shown=matching.slice(0,4);
        await show(shown,false,{query,category:prior.state?.category==='flowers'?'flowers':null,seen:shown.map(p=>p.id),asked:true,photo:false,naturalRequest:{quantity:qty,colour,swahili,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS}},false,false,true);
        return withPhotos(reply(swahili?`Sawa, unataka ${label} ${qty}. Unaprefer ${shown.map(p=>safe(p.name)).join(' ama ')}?`:`You'd like ${qty} ${label}. Which design: ${shown.map(p=>safe(p.name)).join(' or ')}?`),productPhotos(shown,productCaption));
      }
      await clearPending();await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
      return reply(swahili?`Nimekuelewa, unataka ${label} ${qty}. Sijaweza kuthibitisha hiyo option. Unaweza nitumia picha yake?`:`You'd like ${qty} ${label}. I couldn't verify that exact option. Could you send a photo?`);
    }
    return completeNaturalSelection(matching[0],qty,colour,swahili);
  }
  if(!visual&&fresh&&broadFlowerEnquiry(originalText)&&browseCandidates('flowers',products).items.some(browseInStock)){
    const guidance=await getLearnedGuidance();
    if(guidance.some(g=>g.cue==='clarify')){
      await clearPending();await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;
      return reply(/^(?:mko|mna)/i.test(originalText)?'Yes, tunazo flowers 😊 Kuna aina fulani unatafuta ama nikushow options?':'Yes, we have flowers 😊 Are you looking for a particular type, or would you like to see some options?');
    }
  }
  const namedAdd=/^(?:please )?add (?:the |a |an )?(.+?) to (?:my |the )?cart[.!]?$/i.exec(text);
  if(namedAdd&&!visual){
    if(wholesaleReview)return reply('Our team needs to confirm wholesale pricing first. Reply “retail please” if you want retail prices.');
    if(!fresh)return reply('I need to refresh the catalogue before adding items.');
    const candidates=relevantProducts(namedAdd[1],products,products.length);
    if(candidates.length!==1)return showSearch(namedAdd[1]);
    const selected=await show(candidates);
    await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${candidates[0].id}`;
    return {...selected,reply:`How many ${safe(candidates[0].name)} would you like?`};
  }
  if(namedOrder){
    if(!fresh)return reply('I need to refresh the catalogue before confirming your order. No payment has been requested.');
    const matches=namedOrderCandidates(namedOrder.query,products);
    if(matches.length!==1)return showSearch(namedOrder.query);
    const item=matches[0];
    const qty=namedOrder.quantity;
    if(qty!==undefined&&(!Number.isSafeInteger(qty)||qty<1||qty>20))return reply('Please choose a quantity between 1 and 20.');
    const result=await show([item]);
    if(qty===undefined){
      await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id}`;
      return {reply:`${safe(item.name)} — ${money(item.price)}. How many would you like?`,images:result.images};
    }
    if(item.variants){
      const options=(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=(agent?1:qty)).slice(0,8);
      if(!options.length||options.reduce((n,v)=>n+(v.stockQuantity??0),0)<qty){await flagReview('Stock verification');return reply('I can’t confirm stock for the requested option and quantity. I’ve asked our sales team to check it for you.');}
      await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=${item.id},pending_variant_quantity=${qty},pending_variant_ids=${JSON.stringify(options.map(v=>v.id))}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
      await clearPurchase();
      return describe(item,options,qty);
    }
    return addItem(item,qty);
  }
  // A named payment request is a purchase enquiry, not permission to charge
  // an existing quote for an unrelated item.
  const namedPayment=/^(?:i (?:want|would like|need) to|i['’]d like to|let me) pay for (?:the |a |an )?(.+?)[.!]?$/i.exec(text);
  if(namedPayment&&!['PAY','CHECKOUT'].includes(cmd)&&!text.includes('?')){
    if(!fresh)return reply('I’m refreshing the catalogue before confirming your order. No payment has been requested.');
    const matched=relevantProducts(namedPayment[1],products);
    if(matched.length!==1)return show(matched);
    const result=await show(matched);
    await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${matched[0].id}`;
    return {reply:`${safe(matched[0].name)} — ${money(matched[0].price)}. How many would you like? I’ll confirm the order total before requesting payment.`,images:result.images};
  }
  const gluePage=visual?null:glueSearchPage(text);
  if(gluePage!==null){
    if(!fresh)return reply('Our catalogue is refreshing. Please try again shortly.');
    const all=relevantProducts('glue sticks',products,products.length).filter(p=>p.variants?(p.variantOptions||[]).some(v=>v.stockQuantity!==null&&v.stockQuantity>0):p.stockQuantity!==null&&p.stockQuantity>0);
    const size=10,pages=Math.max(1,Math.ceil(all.length/size));
    if(gluePage>pages)return reply(`There are ${pages} page(s) of glue sticks. Reply “glue sticks” to start again.`);
    const result=await show(all.slice((gluePage-1)*size,gluePage*size));
    if(all.length<=1)console.info('DBK177_GLUE_CATALOGUE_COVERAGE',{matching:all.length,cached:products.length});
    return all.length?{...result,reply:`Available glue sticks (${all.length} catalogue products, page ${gluePage}/${pages}):\n\n`+result.reply+(all.length===1?'\nThis is the only matching in-stock item in my current shopping catalogue. Our team can check other stock.':'')+(gluePage<pages?`\nReply “glue sticks page ${gluePage+1}” for more.`:'')}:result;
  }
  // Explicit catalogue and budget lookups are read-only, not payment commands.
  const sku=catalogueSku(text);
  const budget=shoppingBudget(text);
  const directQuery=/^(?:what (?:of|about)|i(?:'|’)d like to (?:purchase|buy)|id like to (?:purchase|buy)|i (?:want|would like) to (?:purchase|buy)|do you have|i(?:'m| am) looking for|search for|find)\s+(.+)$/i.exec(text)?.[1];
  if(sku||budget){
    if(sku)return browsePage(sku);
    if(!fresh)return reply('Our catalogue is refreshing. Please try again shortly.');
    if(budget){
      // A named category in a budget request must not return unrelated products.
      const subject=text.split(/\b(?:under|below|less than|up to|at most|within|maximum)\b/i)[0].replace(/\b(?:what|are|can|you|show|me|i|would|like|to|buy|purchase|find|looking|for|some|any|the|a|cheap|cheapest|affordable|products?|items?|options?|anything|something|have|do|budget|please|is|there)\b/gi,' ').replace(/[^a-z0-9 ]/gi,' ').trim();
      const candidates=subject?relevantProducts(subject,products,products.length):products;
      const found=budgetProducts(candidates,budget);
      if(!found.length){await clearPending();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply('I couldn’t find a confirmed in-stock item matching that budget. Would you like to try another amount or product?');}
      return show(found);
    }
  }
  // Exact paper sizes are never dropped by the language model.
  if(fresh&&!visual&&explicitPaperSizes(text).length&&!/\b(?:pay|payment|mpesa|stk|cart|checkout|order|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except)\b/i.test(text)){
    const query=(directQuery||text).replace(/^(?:show me|show|search|find|i want|i need|nataka|do you have)\s+/i,'').replace(/\b(?:please|ones?)\b/gi,' ').trim();
    return showSearch(query);
  }
  // Size-specific glue stick requests must never substitute an unrelated size.
  if(fresh&&!visual&&/\b\d+(?:\.\d+)?\s*mm\b/i.test(text)&&/\bglue\s*sticks?\b/i.test(text)&&!/\b(?:pay|payment|mpesa|stk|cart|checkout|order|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except)\b/i.test(text))return showSearch(directQuery||text.replace(/^search\s+/i,''));
  if(directQuery&&fresh&&/^(?:what (?:of|about)|i(?:['’])?d like to (?:purchase|buy)|i (?:want|would like) to (?:purchase|buy))\s+/i.test(text)){
    const matched=relevantProducts(directQuery,products);if(matched.length)return show(matched);
  }
  if(fresh&&!visual&&/\bvases?\b/i.test(text)&&/\bpamp(?:as|ers) grass\b/i.test(text)&&/\b(?:with|and|na)\b/i.test(text)&&!/\b(?:pay|cart|order|remove|cancel|not|don.t|no|except|delivery|add)\b/i.test(text)&&/\b(?:this|that|earlier|shared|how much|price)\b/i.test(text)){
    const {state,ids}=await readBrowse();
    const selected=state?.category==='vases'?ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p&&browseInStock(p)):[];
    const vases=(selected.length?selected:browseCandidates('vases',products).items).slice(0,3);
    const grass=relevantProducts('pampas grass',products,2);
    const result=await show([...vases,...grass]);
    await clearPurchase();
    if(!vases.length||!grass.length)return {...result,reply:result.reply+'\nI still need to confirm '+(!vases.length?'the vase':'the pampas grass')+' before giving you a combined total.'};
    return {...result,reply:result.reply+'\nChoose a vase and pampas grass separately, and I can confirm the combined price. I haven’t added anything yet.'};
  }
  // An unresolved action is allowed to use the existing verified search path;
  // supported product lookups and state recovery have already been routed above.
  if(agent&&!visual&&fresh&&agentPlan?.action==='search'&&!quoted&&!explicitOrder&&!namedOrder&&!purchaseFollowup(originalText)&&!['PAY','PAY_PHONE','PAY_OTHER_PHONE','PICKUP','CHECKOUT','CHECK OUT','CART','PAYMENT STATUS','CANCEL PAYMENT','CANCEL CHECKOUT','CLEAR CART'].includes(cmd)&&agentPlan.query&&groupedMatches(agentPlan.query,products).items.length)return showSearch(agentPlan.query);
  let firstContextPlan:Awaited<ReturnType<typeof planShopping>>|undefined;
  // DBK197: context-aware planning precedes generic keyword browsing. Exact
  // catalogue, payment, delivery, image and cart state machines above remain authoritative.
  if(contextualPilot&&fresh&&!visual&&!requestedEdits&&!purchaseWords&&!checkoutWords&&!purchaseFollowup(text)&&!pointerOnly(text)&&!browseFollowup(text)&&!moreProducts(text)&&!contextualRequest(text)&&!/^SEARCH(?: |$)|^SELECT |^ADD(?: |$)|^(?:CART|PAY|PICKUP|CHECKOUT|CHECK OUT|CLEAR CART|PAY_PHONE|PAY_OTHER_PHONE|DELIVERY QUOTE|PAYMENT STATUS|CANCEL CHECKOUT|CANCEL PAYMENT)$/.test(cmd)&&originalText.length>=4&&!/\b(?:pay|payment|mpesa|m-pesa|stk|checkout|order status|cart|basket|remove|cancel|delivery|deliver|refund|receipt|wholesale|discount|price|bei|how much|stock|available|size|colour|color|lipa|malipo|agiza|futa|namba|simu|not|don't|dont|instead|sio|hapana|badala)\b/i.test(originalText)){
    const previous=await readBrowse();
    if(!previous.state?.naturalRequest){
      const recent=await db`SELECT message_text,created_at FROM public.dbk36_wa_messages WHERE wa_id=${waId} AND direction='in' AND status='done' AND created_at>now()-interval '48 hours' ORDER BY created_at DESC LIMIT 8`.catch(()=>[]);
      const sent=await db`SELECT message_text,created_at FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 8`.catch(()=>[]);
      const dialogue=currentShoppingDialogue([...recent.map(r=>({role:'customer',text:String(r.message_text||''),at:String(r.created_at||'')})),...sent.map(r=>({role:'assistant',text:String(r.message_text||''),at:String(r.created_at||'')}))].filter(r=>r.text).sort((a,b)=>a.at.localeCompare(b.at)).map(({role,text})=>({role,text})));
      const options=previous.ids.map(id=>products.find(p=>p.id===id)).filter((p):p is SaleItem=>!!p&&browseInStock(p));
      const state=dynamicPilot?{cart:(await cart(waId,products)).lines.map(l=>({label:l.label,quantity:l.quantity})),pendingQuantity:previous.state?.naturalRequest?.quantity??null,pendingColour:previous.state?.naturalRequest?.colour??null,...(deliveryContext?{delivery:{location:deliveryContext.location,county:deliveryContext.county,awaitingLocation:!!deliveryContext.awaitingLocationUntil}}:{})}:undefined;
      const plan=firstContextPlan=await planShopping(originalText,options,dialogue.filter(r=>r.role==='customer').map(r=>r.text),await previousReply(),products,dialogue,true,state,quoted);
      if(plan?.proposal&&plan.intent==='details'&&!originalText.includes('?')&&(agent||conversation[0]?.staff_review_reason!=='Wholesale enquiry')){
        const {quantity,colour}=plan.proposal;
        const matches=namedOrderCandidates(plan.query,products).filter(p=>!colour||matchesColour(p.name,colour)||(p.variantOptions||[]).some(v=>matchesColour(v.label,colour)));
        if(matches.length===1){
          const item=matches[0];const inStock=item.variants?colourOptions(item,await variantOptions(item),colour).some(v=>v.stockQuantity!==null&&v.stockQuantity>=quantity):item.stockQuantity!==null&&item.stockQuantity>=quantity;
          if(!inStock)return reply(`I can’t confirm stock for ${quantity} × ${safe(item.name)}${colour?' ('+colour+')':''}. Nothing has been added.`);
          const state:BrowseContext={query:plan.query,category:browseCategory(plan.query,products),seen:[item.id],asked:true,photo:false,naturalRequest:{quantity,colour,swahili:/\b(?:nataka|naomba|nipe|ninaomba|ningependa)\b/i.test(originalText),expiresAt:Date.now()+CHECKOUT_CONTEXT_MS,proposedId:item.id}};
          await show([item],false,state,false,false,true);
          return showProductPhotos(reply(`Would you like me to add ${quantity} × ${safe(item.name)}${colour?' ('+colour+')':''} to your cart?`),item,item.variants?colourOptions(item,await variantOptions(item),colour).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=quantity):[]);
        }
        if(matches.length>1)return reply(`I found several designs matching ${safe(plan.query)}. Which one do you mean: ${matches.slice(0,4).map(p=>safe(p.name)).join(' or ')}? Nothing has been added.`);
      }
      if(dynamicPilot&&plan&&!plan.proposal&&['photo','price','details'].includes(plan.intent)){
        // Use an explicit uniquely grounded model reference before generic search.
        // Never accept an implicit option, model price, stock claim or cart mutation.
        const chosen=plan.option>0&&!plan.query?options[plan.option-1]:plan.query&&!plan.option?exactCatalogueIdentity(plan.query,products).filter(browseInStock):[];
        const item=Array.isArray(chosen)?chosen.length===1?chosen[0]:undefined:chosen;
        if(item&&browseInStock(item)){
          if(plan.intent==='photo'){const result=await focusProduct(item,'price');return showProductPhotos(result,item,item.variants?(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0):[],true);}
          return focusProduct(item,plan.intent==='price'?'price':productSizeRequest(text)?'size':productOptionsRequest(text)?'options':'identify');
        }
      }
      if(plan?.intent==='clarify'&&safeLearningQuestion(plan.message))return reply(plan.message);
      if(plan?.intent==='search'&&plan.query&&groupedMatches(plan.query,products).items.length)return showSearch(plan.query);
      // Other outputs continue through the original, verified shopping flows.
    }
  }
  const browseQuery=browseSearchText(text,products)|| (cleanProductQuery(text)!==text.toLowerCase().trim()&&!/\b(?:pay|payment|cart|checkout|order|cancel|delivery|refund|remove|add|not|no|futa|malipo|lipa|agiza|bei|how much)\b/i.test(text)?browseSearchText(cleanProductQuery(text),products):null);
  if(browseQuery&&!purchaseFollowup(text)&&!['CHECKOUT','PICKUP','PAY','ADD','PAY_PHONE','PAY_OTHER_PHONE'].includes(cmd)){
    const previous=await readBrowse();
    const same=previous.state?.query===browseQuery;
    if(same&&!colourRequest(text)&&previous.ids.length&&previous.state?.category&&fresh&&/Here are a few options|I found this for you|Which of these |Here are a few alternatives/.test(await previousReply())&&previous.ids.every(id=>products.some(p=>p.id===id&&browseInStock(p))))return reply(previous.ids.length===1?`${safe(products.find(p=>p.id===previous.ids[0])!.name)} is the item I just showed you. Would you like to order it?`:`Which of these ${safe(previous.state.category)} would you like? ${previous.ids.map((id,i)=>`${i+1}. ${safe(products.find(p=>p.id===id)!.name)}`).join("; ")}. Reply with its name or number, or say “Other ${safe(previous.state.category)}” to see more.`);
    const refining=!!previous.state?.photo&&previous.state.asked&&/describe its colour|another type of product|what type of product/i.test(await previousReply());
    const prior=previous.state&&!previous.ids.length&&same?previous.state:refining&&previous.state?{...previous.state,query:browseQuery,category:browseCategory(browseQuery,products),seen:[]}:null;
    return browsePage(browseQuery,prior,!!prior?.photo,[],colourRequest(text));
  }
  // A short description following a failed photo is combined with the existing
  // product type; it is never interpreted as a payment or cart action.
  if(fresh&&/^(?:it is |its |it’s |it was |ni |ile |hii |the )?[a-z][a-z ,'-]{1,70}[.!?]*$/i.test(text)&&/\b(?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange|ceramic|glass|wooden|metal|velvet|round|square|knot|knotted|shell|small|large|big|striped|plain|fluffy)\b/i.test(text)&&! /\b(?:pay|cart|order|deliver|add|remove|cancel|not|no)\b/i.test(text)){
    const previous=await readBrowse();
    if(previous.state?.asked&&/describe its colour|another type of product|what type of product/i.test(await previousReply())){const query=((previous.state.category?previous.state.category+' ':'')+text.slice(0,75)).slice(0,150);return browsePage(query,{...previous.state,query,category:browseCategory(query,products),seen:[]},previous.state.photo);}
  }
  if(fresh&&!purchaseFollowup(text)&&!/\b(?:pay|payment|mpesa|stk|cart|checkout|order|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except)\b/i.test(text)){
    const {items,groups}=groupedMatches(text,products);
    if(/^(?:nitumie|nitumieni|tuma)\s+(?:hizo |hizi |hiyo |hii )?(?:dummy|faux|decorative|display) books?[.!?]*$/i.test(text)||/^(?:dummy|faux|decorative|display) books?[.!?]*$/i.test(text))return showSearch(text);
    if(items.length&&(groups.length>1||/\b(?:dummy books?|decorative books?|faux books?|vace|vaces|donate|knotted|ni how much|bei gani|bei ngapi)\b/i.test(text)||/^(?:need|nataka|naomba|nitumie|nitumieni|tuma)\s+/i.test(text)))return showSearch(text);
  }
  if(/^(SEARCH\s+.+|PRODUCTS|SHOP)$/.test(cmd)){
    if(!fresh)await recoverCatalogue();
    if(!fresh&&cmd!=='PRODUCTS'&&cmd!=='SHOP')return browsePage(cmd.replace(/^SEARCH\s+/i,''));
    if(!fresh)return reply('Our catalogue is refreshing. Please try again shortly.');
    return cmd==='PRODUCTS'||cmd==='SHOP'?show(products.filter(p=>p.stockQuantity!==0).slice(0,3)):showSearch(cmd.replace(/^SEARCH\s+/i,''));
  }
  // Resolve selection against the last displayed shortlist only, not an LLM guess.
  const shortlist=async()=>{const rows=await db`SELECT product_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND updated_at>now()-interval '48 hours'`;
    const ids=rows[0]?.product_ids;
    return Array.isArray(ids)?ids.map(id=>products.find(p=>p.id===id)) as Array<SaleItem|undefined>:[];};
  const pendingRows=await db`SELECT pending_variant_product_id,pending_variant_quantity,pending_variant_ids FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_variant_product_id IS NOT NULL AND updated_at>now()-interval '48 hours'`;
  const pending=pendingRows[0];
  if(pending){
    const item=products.find(p=>p.id===pending.pending_variant_product_id);
    const qty=Number(pending.pending_variant_quantity);
    if(!fresh||!item||!item.variants||!Number.isInteger(qty)||qty<1||qty>20){await clearPending();return reply('I need to refresh the product options. Please search for the item again.');}
    const all=await variantOptions(item);
    const ids:unknown[]=Array.isArray(pending.pending_variant_ids)?pending.pending_variant_ids:[];
    const shown=ids.map(id=>all.find(v=>v.id===id));
    if(!shown.length||shown.some(v=>!v||v.stockQuantity===null||v.stockQuantity<(agent?1:qty))){await clearPending();await flagReview('Stock verification');return reply('The available options have changed. I’ve asked our sales team to check current stock. Please choose the product again if you want another option.');}
    const options=shown as SalesVariant[];
    if(/^(?:CANCEL|NEVER MIND|NO THANKS|CLEAR CART|CANCEL CHECKOUT)$/.test(cmd)){await clearPending();if(!['CLEAR CART','CANCEL CHECKOUT'].includes(cmd))return reply('No problem. What else can I help you find?');}
    else if(/^(?:SEARCH\s+.+|PRODUCTS|SHOP)$/.test(cmd)||/^(?:do you have|i(?:'m| am) looking for|search for|find)\b/i.test(text)){await clearPending();}
    else if(!['CART','BASKET','MY CART','PAYMENT STATUS','MY ORDERS'].includes(cmd)){
      if(['PAY','PAY_PHONE','CHECKOUT','CHECK OUT','PICKUP'].includes(cmd))return reply('Please choose the product option first. No payment has been requested.');
      const chosen=selectVariant(text,options);
      if(chosen){
        // Atomically consume the selection to avoid adding the same pending choice twice.
        const claimed=await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=NULL,pending_variant_quantity=NULL,pending_variant_ids=NULL WHERE wa_id=${waId} AND pending_variant_product_id=${item.id} AND pending_variant_quantity=${qty} AND pending_variant_ids=${JSON.stringify(ids)}::jsonb AND updated_at>now()-interval '48 hours' RETURNING wa_id`;
        if(!claimed.length)return reply('That option is no longer pending. Please choose the product again.');
        return addItem(item,qty,chosen);
      }
      const unavailable=!/^\d{1,2}$/.test(text.trim())?selectVariant(text,all):undefined;
      if(unavailable&&(unavailable.stockQuantity===null||unavailable.stockQuantity<qty)){await flagReview('Stock verification');return reply(`${safe(item.name)} (${safe(unavailable.label)}) is not confirmed in stock for that quantity. I’ve asked our sales team to check. You can choose another available option meanwhile.`);}
      if(/\b(?:why|confirm|staff|team)\b/i.test(text))return reply('I just need to know which option you prefer so I can check the right price and stock. '+(await describe(item,options)).reply);
      return describe(item,options);
    }
  }
  // DBK204: a customer can choose a colour first, then give the quantity.
  if(agent&&!visual&&!quoted&&!pending&&fresh&&clearInstruction(originalText)&&!requestedEdits&&!/^\d+$/.test(originalText)&&!['PAY','CHECKOUT','CHECK OUT','PICKUP','CART','PAYMENT STATUS'].includes(cmd)){
    const prior=await readBrowse();const state=(await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`)[0];
    if(state&&prior.ids.length===1){const item=products.find(p=>p.id===prior.ids[0]&&p.id===state.pending_purchase_product_id);if(item?.variants){const available=(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0);const chosen=selectVariant(originalText,available);if(chosen){await show([item],false,{query:item.name.slice(0,150),category:null,seen:[item.id],asked:true,photo:false,visualSelection:{productId:item.id,variantId:chosen.id,expiresAt:Date.now()+CHECKOUT_CONTEXT_MS}});await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id}`;return reply(`${safe(item.name)} (${safe(chosen.label)}) — ${money(chosen.price)}. How many would you like?`);}}}
  }
  // Confirmation and quantity are separate states, scoped to the last displayed product.
  // An affirmative response never enters checkout or PAY.
  if(purchaseWords&&cmd!=='PAY'){
    const c=await cart(waId,products);
    const options=(await shortlist()).filter((p):p is SaleItem=>!!p&&p.stockQuantity!==0);
    if(c.lines.length&&(/^(?:i (?:want|need|would like) to|i'd like to|let me) (?:buy|purchase|get|take)[.!?]*$/i.test(text)||!options.length||options.length===1&&c.lines.some(l=>l.item.id===options[0].id))){cmd='CHECKOUT';}
    else if(options.length===1&&fresh){
      await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${options[0].id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
      return reply(`How many ${safe(options[0].name)} would you like?`);
    }
    else if(options.length>1)return reply('Which product would you like to buy? Reply with its number or name.');
    else if(c.lines.length)cmd='CHECKOUT';
    else return reply('Tell me the product you would like to buy and the quantity.');
  }
  const purchase=['PAY','CHECKOUT','CHECK OUT','PICKUP'].includes(cmd)?null:purchaseFollowup(text);
  if(purchase){
    const rows=await db`SELECT pending_purchase_product_id,pending_purchase_stage FROM public.dbk155_wa_shortlists WHERE wa_id=${waId} AND pending_purchase_stage IS NOT NULL AND updated_at>now()-interval '48 hours'`;
    const state=rows[0];
    if(state){
      const item=products.find(p=>p.id===state.pending_purchase_product_id);
      if(purchase.kind==='reject'){await clearPurchase();await db`DELETE FROM public.dbk155_wa_shortlists WHERE wa_id=${waId}`;return reply('No problem. What would you prefer instead?');}
      if(!fresh||!item||item.stockQuantity===0){await clearPurchase();if(item&&item.stockQuantity===0){await flagReview('Stock verification');return reply(`${safe(item.name)} is showing as out of stock. I’ve asked our sales team to check.`);}return reply('Let me check the current catalogue first. Could you tell me the product again?');}
      if(purchase.kind==='accept'){
        await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId} AND pending_purchase_product_id=${item.id}`;
        return reply('Perfect! How many would you like?');
      }
      // Bare numbers at the offer stage still select a listed option (legacy UI).
      if(state.pending_purchase_stage==='quantity'||!/^[0-9]{1,2}$/.test(text)){
        const qty=purchase.quantity!;
        if(!Number.isSafeInteger(qty)||qty<1||qty>20)return reply('How many would you like? Please choose a quantity between 1 and 20.');
        const options=await shortlist();
        if(options.length!==1||options[0]?.id!==item.id){await clearPurchase();return reply('Which product would you like?');}
        const selected=(await readBrowse()).state?.visualSelection;
        if(selected&&selected.productId===item.id){
          if(selected.expiresAt<=Date.now()||selected.expiresAt>Date.now()+CHECKOUT_CONTEXT_MS){await clearPurchase();return reply('That photo selection has expired. Please choose the product again. Nothing has been added.');}
          if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm your wholesale rate first. Nothing has been added.');
          if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
          const variant=(await variantOptions(item)).find(v=>v.id===selected.variantId);
          if(!variant||variant.stockQuantity===null||variant.stockQuantity<qty){await flagReview('Stock verification');return reply('I can’t confirm that quantity of the selected option. Nothing has been added.');}
          return addItem(item,qty,variant,true);
        }
        await db`UPDATE public.dbk36_wa_carts SET last_viewed_product_id=${item.id},updated_at=now() WHERE wa_id=${waId}`;
        cmd='ADD '+qty;
      }
    }else if(purchase.kind==='reject'){return reply('No problem. What would you prefer instead?');}
    else if(purchase.kind==='accept'||(purchase.kind==='quantity'&&!/^SELECT \d{1,2}$/.test(cmd)&&!/^ADD(?: \d+)?$/.test(cmd))){
      const current=await cart(waId,products);
      const last=await previousReply();
      const order=bsuidOnly?null:await productionCustomerOrder(waId);
      if(order&&['starting','prompt_sent','review_required'].includes(String(order.status)))return reply(`Payment for ${order.reference} is awaiting confirmation. Please do not pay again. You can still ask me about other products.`);
      if(current.lines.length){
        if(order?.status==='quoted'&&fulfilmentConfirmed(order)&&last===paymentQuestion(order as FulfilmentOrder)){
          if(Date.parse(String(order.expires_at))>Date.now()&&(!deliveryContext||order.fulfillment_mode==='delivery'&&order.delivery_location===deliveryContext.location&&order.delivery_county===deliveryContext.county))return reply(paymentQuestion(order as FulfilmentOrder));
          // Expired delivery payment question: refresh quote only, never charge.
          if(purchase.kind==='accept'&&deliveryContext?.county&&order.fulfillment_mode==='delivery'&&order.delivery_location===deliveryContext.location&&order.delivery_county===deliveryContext.county&&Date.parse(String(order.expires_at))>Date.now()-CHECKOUT_CONTEXT_MS)cmd='CHECKOUT';
        }
        if(cmd!=='CHECKOUT'){
          const next=deliveryContext?.county?`Your delivery destination is ${safe(deliveryContext.location)}, ${safe(deliveryContext.county)} County. Would you like to confirm the current total or change your order?`:deliveryContext?.location&&deliveryContext.location!=='Delivery address pending'?`Which county is ${safe(deliveryContext.location)} in?`:'Would you like to continue shopping or confirm your order for delivery or collection?';
          return reply(cartSummary(current)+'\n\n'+next+' No payment has been requested.');
        }
      }else{
        const choices=(await shortlist()).filter((p):p is SaleItem=>!!p&&p.stockQuantity!==0);
        return reply(choices.length?`Did you mean ${choices.map(p=>safe(p.name)).join(', ')}? Please confirm the product and quantity.`:'Which product did you mean? You can tell me its name or send me a photo.');
      }
    }
  }
  const select=/^SELECT (\d{1,2})$/.exec(cmd);
  const named=/^(?:I WANT|I'LL TAKE|ADD|NATAKA) (.+)$/.exec(cmd);
  if(select||named&&!/^ADD \d+$/.test(cmd)&&!['ADD','CHECKOUT','DELIVERY QUOTE'].includes(cmd)){
    const options=await shortlist();const chosen=select?options[Number(select[1])-1]:options.find(p=>p?.name.toUpperCase()===named?.[1]);
    if(chosen){await db`UPDATE public.dbk36_wa_carts SET last_viewed_product_id=${chosen.id},updated_at=now() WHERE wa_id=${waId}`;cmd='ADD';}
    else if(select)return reply('Which product did you mean? Please choose one of the options I showed you.');
  }

  if(cmd==='CART'||cmd==='BASKET'||cmd==='MY CART'){
    const current=await cart(waId,products);
    if(!current.entries.length)return reply('Your cart is empty. What would you like to shop for?');
    return reply(cartSummary(current)+'\n\n'+CART_MENU+await paymentCartWarning());
  }
  if(/^ADD(?:\s+\d+)?$/.test(cmd)){
    if(!fresh){await recoverCatalogue();if(!fresh)return reply('I can’t confirm current stock yet. You can browse our website or try again shortly. Nothing has been added.');}
    const qty=Number(cmd.split(' ')[1]||1);if(!Number.isSafeInteger(qty)||qty<1||qty>20)return reply('Quantity must be between 1 and 20.');
    const options=await shortlist();
    if(!options.length)return reply('Please tell me which product you would like to add.');
    if(options.length>1&&!select&&!(named&&options.some(p=>p?.name.toUpperCase()===named[1])))return reply('Which of the options would you like? Please tell me its number or name.');
    const viewed=await db`SELECT last_viewed_product_id FROM public.dbk36_wa_carts WHERE wa_id=${waId}`;
    const item=products.find(x=>x.id===viewed[0]?.last_viewed_product_id);
    if(item&&options.some(p=>p?.id===item.id)&&item.stockQuantity===0){await flagReview('Stock verification');return reply(`${safe(item.name)} is currently showing as out of stock. I’ve asked our team to verify shop availability.`);}
    if(!item||!options.some(p=>p?.id===item.id))return reply('Which available product would you like?');
    if(item.variants){
      const options=(await variantOptions(item)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>=(agent?1:qty)).slice(0,8);
      if(!options.length||options.reduce((n,v)=>n+(v.stockQuantity??0),0)<qty){await flagReview('Stock verification');return reply(`I can’t verify stock for ${safe(item.name)} in that quantity. I’ve asked our sales team to check. Would you like another option meanwhile?`);}
      await db`UPDATE public.dbk155_wa_shortlists SET pending_variant_product_id=${item.id},pending_variant_quantity=${qty},pending_variant_ids=${JSON.stringify(options.map(v=>v.id))}::jsonb,updated_at=now() WHERE wa_id=${waId}`;
      await clearPurchase();
      return describe(item,options,qty);
    }
    return addItem(item,qty);
  }
  try{
    if(deliveryContext&&!expectedPayment&&['PAY','PAY_PHONE','CHECKOUT','CHECK OUT'].includes(cmd)){
      if(!bsuidOnly){const o=await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();}
      const c=await cart(waId,products),knowledge=await getPublishedKnowledge();
      const fee=deliveryContext.method&&/rider/i.test(deliveryContext.method)?null:countyDeliveryFee(knowledge.delivery,deliveryContext.county);
      if(!deliveryContext.county)return reply(agent&&deliveryContext.locationKind==='ambiguous'&&deliveryContext.countyConfirmation&&deliveryContext.countyConfirmation.expiresAt>Date.now()?deliveryContext.countyConfirmation.prompt:deliveryQuestion);
      if(agent&&!specificDeliveryLocation(deliveryContext))return reply('Which town or area in '+safe(deliveryContext.county)+' County should we deliver to? You can send just the name.');
      if(fee===null){await flagReview('Delivery quote');return reply(`Our team needs to confirm the delivery cost and final total for ${safe(deliveryContext.location)}. You can still shop or choose collection. No new payment has been requested.`);}
      if(!fresh||!c.entries.length)return reply('Please confirm the products and quantities first. Your delivery destination is saved. No payment has been requested.');
      if(c.invalid)return reply(checkoutCartBlocker(c,products,true));
      if(deliveryPaymentsEnabled()&&!bsuidOnly){
        if(!specificDeliveryLocation(deliveryContext))return reply('Please share your specific town or area in '+safe(deliveryContext.county)+' County first.');
        if((!agent&&conversation[0]?.staff_review_reason==='Wholesale enquiry'))return reply('Our team needs to confirm the requested wholesale rate first. No payment has been requested.');
        const active=await productionCustomerOrder(waId);
        if(active?.status==='quoted'&&(active.fulfillment_mode!=='delivery'||active.delivery_location!==deliveryContext.location||active.delivery_county!==deliveryContext.county||Number(active.delivery_fee_kes)!==fee||!active.delivery_confirmed_at))await cancelProductionQuote(waId);
        const order=await createProductionCheckout({reference:'DBKWA'+randomUUID().replace(/-/g,'').slice(0,7).toUpperCase(),waId,amountKes:c.totalMinor/100+fee,cart:c.lines.map(l=>({productId:l.item.id,variantId:l.variantId,quantity:l.quantity,subtotalMinor:l.subtotalMinor})),fulfillment:'delivery',delivery:{feeKes:fee,location:deliveryContext.location,county:deliveryContext.county}});
        if(order.status!=='quoted')return paymentStatus();
        const confirmed=await productionCustomerOrder(waId);
        if(!confirmed||confirmed.reference!==order.reference||!fulfilmentConfirmed(confirmed))return reply('I couldn’t confirm the delivery quote. No payment has been requested. Please try checkout again.');
        return reply(paymentQuestion(confirmed));
      }
      const estimate=`\nProducts: ${money(c.totalMinor/100)}\nDelivery: ${money(fee)}\nEstimated total: ${money(c.totalMinor/100+fee)}`;
      return reply(`Your delivery request is for ${safe(deliveryContext.location)}${deliveryContext.county?' ('+safe(deliveryContext.county)+')':''}.${estimate}\n\n${cartSummary(c)}\n\nFor delivery payment, please use our website checkout: https://www.decorbykasiwa.co.ke/shop. Your WhatsApp cart does not transfer automatically. You can also choose store collection here. No new payment has been requested.`);
    }
    if(cmd==='PAY_PHONE'){
      const o=await productionCustomerOrder(waId);
      if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return reply('Your payment is still being checked. Please don’t pay again.');
      if(o?.status==='quoted'&&fulfilmentConfirmed(o)&&new Date(String(o.expires_at)).getTime()>Date.now())return reply(paymentQuestion(o as {reference:unknown;amount_kes:unknown}));
      if(o?.status==='quoted'&&new Date(String(o.expires_at)).getTime()>Date.now())return reply(`Your order total is ${money(Number(o.amount_kes))} (${o.reference}). Will you collect from our store, or would you prefer delivery?`);
      const c=await cart(waId,products);
      if(c.lines.length)return reply('Thanks! I’ll use your WhatsApp number. Would you like to place your order so I can confirm the total?');
      const options=await shortlist();
      if(fresh&&options.length===1&&options[0]){
        await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${options[0].id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
        return reply(`Thanks! I’ll use your WhatsApp number. How many ${safe(options[0].name)} would you like?`);
      }
      return reply('Thanks! I’ll use your WhatsApp number once we confirm your order. What would you like to buy?');
    }
    if(cmd==='PAY'){
      const order=await productionCustomerOrder(waId);
      if(order&&['starting','prompt_sent','review_required'].includes(String(order.status)))return reply(`Payment for ${order.reference} is awaiting confirmation. Please do not pay again.`);
      if(order?.status==='paid')return reply(`Payment for ${order.reference} has already been verified. Please don’t pay again. If you want a new order, tell me what you would like to buy.`);
      if(!order||order.status!=='quoted'||new Date(String(order.expires_at)).getTime()<=Date.now()){
        const c=await cart(waId,products);
        if(!c.lines.length){
          const options=await shortlist();
          if(options.length===1&&options[0]&&fresh){
            await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${options[0].id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;
            return reply(`How many ${safe(options[0].name)} would you like? I’ll confirm your total before requesting payment.`);
          }
          return reply('What would you like to buy? I’ll confirm your order and total before requesting payment.');
        }
        cmd='CHECKOUT'; // create a quote, never send STK from this branch
      }else if(!fulfilmentConfirmed(order)){
        return reply(`Your order total is ${money(Number(order.amount_kes))} (${order.reference}). Will you collect from our store, or would you prefer delivery? No payment has been requested.`);
      }
    }
    if(['CHECKOUT','CHECK OUT','PICKUP'].includes(cmd)){
      if(bsuidOnly)return reply('Checkout and M-PESA require phone verification. Reply STAFF and our team will assist you.');
      if(checkoutWords){
        const o=await productionCustomerOrder(waId);
        if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();
        if(o?.status==='quoted'&&fulfilmentConfirmed(o)&&new Date(String(o.expires_at)).getTime()>Date.now())return reply(paymentQuestion(o as {reference:unknown;amount_kes:unknown}));
        const c=await cart(waId,products);
        if(!c.lines.length){if(c.invalid)return reply(checkoutCartBlocker(c,products));const options=(await shortlist()).filter((p):p is SaleItem=>!!p&&p.stockQuantity!==0);if(fresh&&options.length===1){await db`UPDATE public.dbk155_wa_shortlists SET pending_purchase_product_id=${options[0].id},pending_purchase_stage='quantity',updated_at=now() WHERE wa_id=${waId}`;return reply(`How many ${safe(options[0].name)} would you like? I’ll confirm your order before payment.`);}return reply('What would you like to buy? Tell me the product and quantity first.');}
      }
      await clearPurchase();
      if(!fresh)return reply('Checkout is paused until the product catalogue refreshes. No payment requested.');
      const c=await cart(waId,products);
      if(c.invalid)return reply(checkoutCartBlocker(c,products));
      if(!c.lines.length||c.totalMinor%100!==0||c.totalMinor<100||!Number.isSafeInteger(c.totalMinor))
        return reply('I need to verify these items before checkout. No payment has been requested. Your cart is unchanged.\n\n'+cartSummary(c)+'\n\n'+CART_MENU);
      const latest=cmd==='PICKUP'?await productionCustomerOrder(waId):null;
      if(latest?.status==='quoted'&&latest.fulfillment_mode==='delivery')await cancelProductionQuote(waId);
      if(latest&&['starting','prompt_sent','review_required'].includes(String(latest.status)))return reply('Your payment is still being checked. Please do not pay again.');
      // The payment backend validates the complete cart identity before reusing a
      // quote. Do not infer that a matching total means the same items.
      const ref='DBKWA'+randomUUID().replace(/-/g,'').slice(0,7).toUpperCase();
      const order=await createProductionCheckout({reference:ref,waId,amountKes:c.totalMinor/100,
        cart:c.lines.map(l=>({productId:l.item.id,variantId:l.variantId,quantity:l.quantity,subtotalMinor:l.subtotalMinor})),
        fulfillment:'pickup'});
      if(order.status!=='quoted'){await flagReview('Payment initiation');return reply(`Payment for ${order.reference} is awaiting confirmation. Please do not pay again. Reply PAYMENT STATUS for the latest recorded status. I’ve flagged this for our team.`);}
      if(cmd!=='PICKUP')return reply(`Your order total is ${money(Number(order.amountKes))} (${order.reference}). Would you like to collect from our store? If you prefer delivery, ${agent?'just send your town or area (county optional).':'tell me your town or area and county (e.g. Kikuyu, Kiambu).'} I’ll calculate the delivery fee and confirm your total before payment.\n\n${cartSummary(c)}`);
      const o=await confirmProductionPickup(waId,String(order.reference));
      if(!o)return reply('Your cart or quote has changed. Please review your cart and check out again. No payment has been requested.');
      await clearDelivery();
      return reply(paymentQuestion(o));
    }
    if(cmd==='PAY'){
      if(!expectedPayment){
        const current=await productionCustomerOrder(waId);
        if(current?.status==='quoted'&&fulfilmentConfirmed(current))return reply(paymentQuestion(current as {reference:unknown;amount_kes:unknown;payer_phone?:unknown}));
        return reply('Please confirm your order and payment number first.');
      }
      const o=await payProductionCheckout(waId,expectedPayment);
      return reply(`I've requested an M-PESA prompt for ${money(o.amountKes)}. Please check your phone and enter your PIN only in the official M-PESA prompt. I'll only confirm payment once Safaricom verifies it.`);
    }

  }catch(e){
    const code=cleanError(e);
    if(code.includes('ABANDONED_CART_REVIEW_REQUIRED'))return reply('This basket matches your earlier unresolved payment. Our team must verify it before you pay for the same items again. You can shop for a different order.');
    if(code.includes('ACTIVE_QUOTE_MISMATCH')){await cancelProductionQuote(waId);return reply('Your cart or promotion price has changed since the earlier quote. Please review your cart and place the order again. No new payment has been requested.');}
    if(e instanceof CheckoutValidationError||['LIVE_STOCK_CHANGED_NO_CHARGE','LIVE_STORE_PRICE_OR_STOCK_NOT_VERIFIED'].includes(code)){
      await cancelProductionQuote(waId);
      const issues=e instanceof CheckoutValidationError?e.issues:[];
      const details=issues.map(issue=>{const p=products.find(x=>x.id===issue.productId),v=p?.variantOptions?.find(x=>x.id===issue.variantId);const label=p?safe(p.name)+(v?' ('+safe(v.label)+')':''):'A cart item';
        if(issue.reason==='variant_missing'&&!issue.variantId)return `${label}: a colour or option must be selected before checkout. Tell me the quantity, colour and product name, or remove the unselected cart line.`;
        if(issue.reason==='price_changed')return `${label}: current line price is ${money(issue.expectedSubtotal!)}.`;
        if(issue.reason==='stock_insufficient')return `${label}: ${issue.available===0?'out of stock at the fulfilment store':`only ${issue.available} available at the fulfilment store`}.`;
        return `${label}: current availability or price could not be verified.`;});
      console.warn('DBK204J_CHECKOUT_RECOVERY',{code,reasons:issues.map(x=>x.reason)});
      let updated='';try{const refresh=await refreshForDiscovery();const snap=await catalogue();if(refresh&&snap.fresh){const c=await cart(waId,snap.products);updated=c.entries.length?'\n\n'+cartSummary(c):'';}}catch{console.warn('DBK204J_REFRESH_UNAVAILABLE');}
      const pricesOnly=issues.length>0&&issues.every(x=>x.reason==='price_changed');
      if(!pricesOnly&&!issues.every(x=>x.reason==='variant_missing'&&!x.variantId))await flagReview('Stock verification');
      return reply((details.length?details.join('\n'):'I couldn’t verify the current price or stock for your cart.')+'\nNo payment prompt was sent. Your cart items have not been removed.'+updated+'\n'+(pricesOnly?'Please review the current prices before placing your order again.':'You can change quantities, remove an unavailable item, or keep shopping. I’ll need verified stock before payment.')+'\n\n'+CART_MENU);
    }
    if(['DELIVERY_PAYMENT_DISABLED','DELIVERY_SETTLEMENT_NOT_READY','DELIVERY_LOCATION_INVALID','DELIVERY_RATE_CHANGED_NO_CHARGE'].includes(code)){await cancelProductionQuote(waId);console.warn('DBK204J_CHECKOUT_RECOVERY',{code});return reply('I couldn’t verify the delivery details. No payment prompt was sent. Your cart is unchanged. Would you like to collect from our store or confirm a different delivery location?');}
    if(code==='DARAJA_AUTH_NOT_READY_NO_STK'){await flagReview('Payment initiation');return reply('M-PESA is temporarily unavailable. No payment prompt was sent for this attempt. Your order is saved; you can ask me to send the prompt again when ready.');}
    if(code.includes('OUTCOME_UNCERTAIN')||code.includes('ALREADY_IN_PROGRESS')){await flagReview('Payment initiation');return reply('I couldn’t confirm whether M-PESA received the request. I’ve flagged this for our team. Please do not pay again until we verify it. You can still ask me about other products.');}
    console.warn('DBK155_CHECKOUT_REVIEW',code);
    return reply('I couldn’t complete that step safely. Please do not send another payment request until our team checks it.');
  }
  if(/\b(?:m[ -]?pesa|stk|payment prompt|pay now|place (?:my |the )?order)\b/i.test(text)&&/\b(?:send|prompt|push|place|request|pay now)\b/i.test(text))return reply('I can help you complete your order. Please confirm your cart and collection first, then request the M-PESA prompt for your confirmed total. No payment has been requested.');
  if(!visual&&/\b(?:pay|payment|mpesa|m-pesa|stk)\b/i.test(text)&&/\b(?:want|need|ready|proceed|send|how|can|may)\b/i.test(text))return reply('You can pay via an M-PESA prompt here. Say “show my cart” to review your items, then “I want to pay” to confirm your order and receive a prompt on your phone after confirming the total. No payment has been requested.');
  if(pointerOnly(text)){
    const options=(await shortlist()).filter((p):p is SaleItem=>!!p&&p.stockQuantity!==0);
    if(options.length&&fresh)return reply(options.length===1?`Do you mean ${safe(options[0].name)}?`:`Which of these did you mean: ${options.map(p=>safe(p.name)).join(', ')}?`);
    if(previousMiss(await previousReply())){await flagReview('Product search');return reply('I haven’t confirmed an exact match yet. I’ve asked our team to check. '+browseWebsite);}
    return reply('Which item do you mean? I can’t identify it from that message alone. Could you send its name or a photo?');
  }
  if(/\b(?:place|make|confirm)\s+(?:an? |my |the |this )?order\b/i.test(text))return reply('Please tell me the exact product and quantity you want to order. I’ll confirm the selected options and cart total before payment.');
  if(/\b(?:cart|basket)\b/i.test(text)&&/\b(?:remove|delete|cancel|clear|empty|display|view|show|keep|leave)\b/i.test(text))return reply('To change your cart, reply CLEAR CART, CART, or REMOVE ITEM followed by its number.');
  const local=contextualRequest(text);
  if(local||process.env.DBK100_WA_AI_ENABLED==='YES'){
    const stored=await shortlist();
    // Do not renumber a stale shortlist. A missing entry invalidates the old selection.
    const options=stored.every(p=>p&&p.stockQuantity!==0)?stored as SaleItem[]:[];
    // The model receives a short history of customer utterances and verified shortlist names, never credentials or payment records.
    const recent=local?[]:await db`SELECT message_text,created_at FROM public.dbk36_wa_messages WHERE wa_id=${waId} AND direction='in' AND status='done' AND created_at>now()-interval '48 hours' ORDER BY created_at DESC LIMIT 20`;
    const sent=local?[]:await db`SELECT message_text,created_at FROM public.dbk159_wa_outbound WHERE wa_id=${waId} AND actor_id='AI' AND status='accepted' AND image_url IS NULL AND created_at>now()-interval '48 hours' ORDER BY created_at DESC,request_id DESC LIMIT 20`.catch(()=>[]);
    const dialogue=currentShoppingDialogue([...recent.map(r=>({role:'customer',text:String(r.message_text||''),at:String(r.created_at||'')})),...sent.map(r=>({role:'assistant',text:String(r.message_text||''),at:String(r.created_at||'')}))].filter(r=>r.text).sort((a,b)=>a.at.localeCompare(b.at)).slice(-30).map(({role,text})=>({role,text})));
    const plan=local||(firstContextPlan!==undefined?firstContextPlan:await planShopping(text,options,dialogue.filter(r=>r.role==='customer').map(r=>r.text),await previousReply(),fresh?products:[],dialogue,contextualPilot,{cart:(await cart(waId,products)).lines.map(l=>({label:l.label,quantity:l.quantity})),pendingQuantity:null,pendingColour:null,...(deliveryContext?{delivery:{location:deliveryContext.location,county:deliveryContext.county,awaitingLocation:!!deliveryContext.awaitingLocationUntil}}:{})},quoted));
    if(plan?.intent==='search'){
      if(!plan.query)return reply('What kind of item are you looking for?');
      const candidate=groupedMatches(plan.query,products);
      return showSearch(candidate.items.length?plan.query:directQuery||plan.query);
    }
    if(plan&&['photo','price','details'].includes(plan.intent)){
      if(!fresh&&plan.query&&!plan.option)return showSearch(plan.query);
      if(!fresh)return reply('I need to refresh the catalogue before confirming that. Please try again shortly.');
      const chosen=resolveShoppingProduct(options,{...plan,query:cleanProductQuery(plan.query)})||(!plan.option&&plan.query?resolveShoppingProduct(products,{...plan,query:cleanProductQuery(plan.query)}):undefined);
      if(!chosen){
        if(plan.query&&!plan.option)return showSearch(plan.query);
        if(plan.intent==='photo'&&!plan.query&&!plan.option&&options.length>1)return show(options);
        return reply(options.length?`Which one did you mean — ${options.map(p=>safe(p.name)).join(', ')}?`:'Which product would you like to know more about?');
      }
      // Narrow the shortlist to the explicitly resolved product so the next "it"/"one" refers to the same item.
      if(plan.intent==='photo'){const result=await focusProduct(chosen,'price');if(!browseInStock(chosen))return result;return showProductPhotos(result,chosen,chosen.variants?(await variantOptions(chosen)).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0):[],true);}
      if(plan.intent==='details')return focusProduct(chosen,productSizeRequest(text)?'size':productOptionsRequest(text)?'options':'identify');
      const result=await focusProduct(chosen,'price');return result;
    }
    if(fresh&&!/\b(?:pay|payment|mpesa|stk|cart|checkout|order|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except)\b/i.test(text)&&(!plan||plan.intent==='clarify')){const matched=groupedMatches(text,products);if(matched.items.length)return showSearch(text);}
    if(directQuery&&(!plan||plan.intent==='clarify'||plan.intent==='information')&&!/\b(?:pay|payment|cart|checkout|order|cancel|deliver|refund|remove|add|not|no)\b/i.test(text))return showSearch(directQuery);
    if(plan?.intent==='clarify'&&(/\?\s*$/.test(await previousReply())&&recent.length>0&&cleanProductQuery(String(recent[0].message_text||''))===cleanProductQuery(text)||previousMiss(await previousReply()))){
      await flagReview('Product search');return reply('I haven’t confirmed the exact match yet. I’ve asked our team to check. '+browseWebsite);
    }
    if(plan?.intent==='clarify'||plan?.intent==='information'){
      // Informational answers are model-generated from approved knowledge, not authoritative transaction results.
      if(plan.message&&!/\b(?:i|we)(?:’|')?(?:ll| will| am going to)?\s+(?:arrange|proceed with|process|confirm|complete|prepare|dispatch|deliver)\b.{0,70}\b(?:order|delivery|payment|checkout|payment details)\b|\b(?:delivery|order|payment) (?:will be|has been|is being) (?:arranged|confirmed|processed|completed|dispatched)\b/i.test(plan.message)&&!/\b(?:sales team|staff|human agent|representative)\b.{0,65}\b(?:contact|connect|forward|hand over|assist|help|check)\b|\b(?:contact|connect|forward|hand over|refer|ask)\b.{0,65}\b(?:sales team|staff|human agent|representative)\b/i.test(plan.message)&&!/\b(?:send|share|upload|provide|submit)\b.{0,60}\b(?:screenshot|proof|receipt|confirmation message)\b|\b(?:screenshot|proof|receipt)\b.{0,60}\b(?:payment|mpesa|m-pesa)\b/i.test(plan.message)&&!/\b(?:black friday|cyber monday|discounts?|promotions?|sale today|percent off)\b|\d+\s*%/i.test(plan.message)&&!/\b(?:send|request|initiate|trigger)\b.{0,60}\b(?:prompt|stk|push)\b|\b(?:provide|enter|share|confirm|type)\b.{0,60}\b(?:phone|mobile|m[ -]?pesa|payment|whatsapp) number\b|\b(?:cannot|can.t|unable to)\b.{0,45}\b(?:prompt|stk|push)\b/i.test(plan.message)&&!/https?:|\b(?:pin|otp|password|paid|charged|refunded|reserved|added to|payment confirmed)\b|\b(?:KES|KSH)\s*\d/i.test(plan.message))return reply(plan.message);
    }
    // No arbitrary keyword search after a failed/ambiguous plan. Explicit search phrases may use a safe deterministic fallback.
    if(!plan&&/^(?:do you have|i(?:'m| am) looking for|show me|find|search for|nataka|mnazo)\b/i.test(text))return showSearch(directQuery||text);
    if(!plan&&aiMessageBlocked()&&!agent){await flagReview('Customer needs assistance');return reply('I’m having trouble checking that right now. I’ve flagged your enquiry for our team so they can help you continue.');}
    if(agent){const c=await cart(waId,products);if(c.lines.length){const o=bsuidOnly?null:await productionCustomerOrder(waId);if(o&&['starting','prompt_sent','review_required'].includes(String(o.status)))return paymentStatus();return reply(`I still have ${c.lines.map(l=>`${l.quantity} × ${safe(l.label)}`).join(' and ')} in your cart. ${deliveryContext?.county?`Delivery is currently set to ${safe(deliveryContext.location)}. `:''}Would you like to change anything or continue to payment?`);}if(options.length===1)return reply(`We were looking at ${safe(options[0].name)}. Would you like to order it or ask about an option?`);}
    const last=await previousReply();
    if(last==='What would you like to find? A product name or photo is enough.'||/^Are you asking about .+Tell me how many you want/.test(last)){
      await flagReview('Customer needs assistance');
      return reply('Sorry, I’m not getting that right. I’ve flagged this chat for our team to help without making you repeat yourself.');
    }
    return reply(options.length===1?`Are you asking about ${safe(options[0].name)}? Tell me how many you want, or ask about a different product.`:'What would you like to find? A product name or photo is enough.');
  }
  return reply("What are you looking for? Send me a name or photo and I’ll help you find it.");
}
