export type SalesVariant={id:string;label:string;price:number;stockQuantity:number|null;imageUrl?:string};
export type SalesProduct={id:string;name:string;slug:string;sku?:string;price:number;wholesalePrice?:number;wholesaleMinQuantity?:number;stockQuantity:number|null;variants:boolean;variantOptions?:SalesVariant[];imageUrl?:string;description?:string;dimensions?:string;category?:string;searchTags?:string[];pairingIds?:string[];merchandisedSampleIds?:string[]};
const stop=new Set('hi hello hey kasiwa do you have any is are there some available please could would can i me my want need looking for to buy purchase get show find see photos photo pictures picture images image of the a an in on with what your sell stock bei gani mna mnazo nataka tafuta na ya za bedroom living room bathroom house home decorative decor beautiful nice modern like nitumie nitumieni tumia tuma nionyeshe hizo hizi hiyo hii hio naomba niko nazo ziko'.split(' '));
const normalize=(s:string)=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ').trim();
const stem=(s:string)=>['donuts','doughnut','doughnuts'].includes(s)?'donut':s==='vace'||s==='vaces'?'vase':s==='knotted'?'knot':s.length>4&&s.endsWith('ies')?s.slice(0,-3)+'y':s.length>4&&s.endsWith('s')&&!s.endsWith('ss')?s.slice(0,-1):s;
// Join dimensions before tokenization so 7mm and 7 mm match, but 7mm and 11mm do not.
const productAliases=(s:string)=>s.replace(/\borganizers?\b/gi,m=>m.replace(/z/i,'s')).replace(/\b(?:gift[- ]?wrapping paper|gift[- ]?wrap(?:ping)?|wrapping papers?|flower wrapping papers?|bouquet wrapping papers?)\b/gi,'wrappers').replace(/\b(?:trow|thow)\b/gi,'throw').replace(/\bseramic\b/gi,'ceramic').replace(/\bwooven\b/gi,'woven').replace(/\bpampers\s+grass\b/gi,'pampas grass').replace(/\blong cone vase\b/gi,'long corn vase').replace(/\bcushions?\b/gi,'pillow').replace(/\b(?:dummy|faux|fake|display|decorative|decor)\s+books?\b/gi,'decorbook').replace(/\bbooks?\s+(?:for display|for decor|for decoration)\b/gi,'decorbook').replace(/\b(?:wall watch(?:es)?|wall clocks?)\b/gi,'wall clock').replace(/\b(?:flower pots?|plant pots?|planters?)\b/gi,'planter');
const searchText=(s:string)=>normalize(productAliases(s).replace(/\b(?:[AaBb][0-9]|[AB]\s+[- ]?[0-9]|[AaBb]-[0-9])\b(?![.\d])/g,m=>m.replace(/[^a-z0-9]/gi,'')).toLowerCase().replace(/\bgluesticks?\b/g,m=>m.endsWith('s')?'glue sticks':'glue stick').replace(/\b(\d+(?:\.\d+)?)\s*(mm|cm)\b/g,(_,n,u)=>` ${n.replace('.','point')}${u} `));
const words=(s:string)=>searchText(s).split(' ').filter(Boolean).map(stem);
export function catalogueSku(query:string):string|undefined{
  const match=query.match(/\bDBK-[A-Z0-9]+(?:-[A-Z0-9]+)+\b/i);
  return match?.[0].toUpperCase();
}
export function shoppingBudget(text:string):{maximum:number;inclusive:boolean}|undefined{
  if(!/\b(?:products?|items?|options?|anything|something|cheap|affordable|budget|batter(?:y|ies)|show|find|looking|buy|purchase)\b/i.test(text))return;
  if(/\b(?:payment|pay|refund|delivery|balance|discount|not|except)\b/i.test(text))return;
  const m=/\b(under|below|less than|up to|at most|within|maximum(?: of)?)\s*(?:KES|KSHS?\.?|SHS?\.?)?\s*(\d{1,9}(?:,\d{3})*(?:\.\d{1,2})?)(?![\d,.])(?:\s*(?:KES|KSHS?\.?|SHS?\.?))?/i.exec(text);
  if(!m)return;
  const maximum=Number(m[2].replace(/,/g,''));
  if(!Number.isSafeInteger(Math.round(maximum*100))||maximum<=0)return;
  return {maximum,inclusive:!['under','below','less than'].includes(m[1].toLowerCase())};
}
export function budgetProducts(products:SalesProduct[],budget:{maximum:number;inclusive:boolean}){
  const within=(price:number)=>Number.isFinite(price)&&price>0&&(budget.inclusive?price<=budget.maximum:price<budget.maximum);
  return products.filter(p=>p.stockQuantity!==null&&p.stockQuantity>0&&within(p.price)&&(!p.variants||((p.variantOptions||[]).some(v=>v.stockQuantity!==null&&v.stockQuantity>0)&& (p.variantOptions||[]).filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).every(v=>within(v.price)))))
    .sort((a,b)=>a.price-b.price||a.name.localeCompare(b.name)).slice(0,3);
}
export function explicitPaperSizes(text:string):string[]{return [...new Set((text.match(/\b(?:[AaBb][0-9]|[AB]\s+[- ]?[0-9]|[AaBb]-[0-9])\b(?![.\d])/g)||[]).map(x=>x.toLowerCase().replace(/[^a-z0-9]/g,'')))];}
// Exact identity lookup is independent of availability; never use this to add to cart.
export function exactCatalogueIdentity(query:string,products:SalesProduct[]){
  const sku=catalogueSku(query);
  const terms=words(query).filter(w=>!stop.has(w)).join(' ');
  return products.filter(p=>sku?p.sku?.toUpperCase()===sku:!!terms&&words(p.name).filter(w=>!stop.has(w)).join(' ')===terms);
}
// Read-only stock evidence must satisfy all named attributes on the same SKU.
// No fuzzy/category substitutions, and zero or unknown quantities remain visible.
export function stockCatalogueMatches(query:string,products:SalesProduct[]):Array<{product:SalesProduct;variant:SalesVariant|null;stock:number|null}>{
  const sku=catalogueSku(query);
  const terms=[...new Set(words(query).filter(w=>!stop.has(w)||['bathroom','bedroom','living','room'].includes(w)))];
  if(!terms.length)return [];
  const colours=new Set('white black cream beige brown grey gray gold golden silver red pink green blue yellow purple orange ivory violet maroon turquoise navy'.split(' '));
  const requestedColours=terms.filter(w=>colours.has(w));
  const matches=(name:string)=>terms.every(w=>words(name).includes(w));
  return products.flatMap<{product:SalesProduct;variant:SalesVariant|null;stock:number|null}>(product=>{
    const parentMatch=sku?product.sku?.toUpperCase()===sku:matches(product.name);
    if(!product.variants)return parentMatch?[{product,variant:null as SalesVariant|null,stock:product.stockQuantity}]:[];
    const options=product.variantOptions||[];
    if(!options.length)return parentMatch?[{product,variant:null as SalesVariant|null,stock:null}]:[];
    return options.filter(v=>{
      if(sku)return parentMatch;
      const explicitColours=words(v.label).filter(w=>colours.has(w));
      return matches(product.name+' '+v.label)&&(!explicitColours.length||requestedColours.every(c=>explicitColours.includes(c)));
    }).map(variant=>({product,variant,stock:variant.stockQuantity}));
  });
}
export function relevantProducts(query:string,products:SalesProduct[],limit=3){
  const sku=catalogueSku(query);
  if(sku)return products.filter(p=>p.stockQuantity!==0&&p.sku?.toUpperCase()===sku).slice(0,limit);
  const terms=[...new Set(searchText(query).split(' ').filter(w=>(w.length>2||/^[ab][0-9]$/.test(w))&&!stop.has(w)).map(stem))];
  if(!terms.length)return [];
  const queryIsMirror=terms.includes('mirror')&&!terms.some(w=>['clock','sticker','letter','acrylic','decal'].includes(w));
  return products.filter(p=>p.stockQuantity===null||p.stockQuantity>0).map(p=>{
    const name=words(p.name),slug=words(p.slug);
    if(queryIsMirror&&name.some(w=>['clock','sticker','letter','decal'].includes(w)))return {p,score:0};
    // Names are authoritative: a legacy/mismatched slug cannot make an unrelated product a match.
    if(!terms.every(w=>name.includes(w)))return {p,score:0};
    const exact=name.join(' ')===terms.join(' ');
    return {p,score:(exact?100:0)+terms.length*4+terms.filter(w=>slug.includes(w)).length-(name.length-terms.length)*0.1};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name)).slice(0,limit).map(x=>x.p);
}
export function catalogueImage(value:unknown):string|undefined{
  if(typeof value!=='string'||value.length>1500)return;
  try{const u=new URL(value);if(u.protocol==='https:'&&u.hostname==='cdn.sanity.io'&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith('/images/'))return u.toString();}catch{}
}
export function productImage(raw:Record<string,unknown>,project='',dataset=''):string|undefined{
  const validProject=/^[a-z0-9]+$/i.test(project)&&/^[a-z0-9_-]+$/i.test(dataset);
  function read(v:unknown,depth:number):string|undefined{
    if(depth>3)return;
    const direct=catalogueImage(v);if(direct)return direct;
    if(typeof v==='string'&&validProject){const m=/^image-([a-f0-9]{16,64})-(\d+x\d+)-(jpg|jpeg|png|webp)$/i.exec(v);if(m)return catalogueImage(`https://cdn.sanity.io/images/${project}/${dataset}/${m[1]}-${m[2]}.${m[3]}`);}
    if(Array.isArray(v)){for(const item of v.slice(0,8)){const found=read(item,depth+1);if(found)return found;}return;}
    if(v&&typeof v==='object'){const obj=v as Record<string,unknown>;for(const k of ['url','imageUrl','asset','_ref','image','src']){const found=read(obj[k],depth+1);if(found)return found;}}
  }
  for(const k of ['imageUrl','images','image','heroImage','mainImage','thumbnailUrl','thumbnail','imageUrls','featuredImage','image_url']){const found=read(raw[k],0);if(found)return found;}
}
export type ShoppingIntent='search'|'photo'|'price'|'details'|'clarify'|'information';
export type ShoppingPlan={intent:ShoppingIntent;query:string;option:number;message:string};
export function parseShoppingPlan(raw:string):ShoppingPlan|null{
  try{const x=JSON.parse(raw);if(!x||!['search','photo','price','details','clarify','information'].includes(x.intent)||typeof x.query!=='string'||x.query.length>120||!Number.isInteger(x.option)||x.option<0||x.option>5||typeof x.message!=='string'||x.message.length>400)return null;
    return {intent:x.intent,query:x.query.trim(),option:x.option,message:x.message.trim()};}catch{return null;}
}
export function resolveShoppingProduct(options:SalesProduct[],plan:ShoppingPlan):SalesProduct|undefined{
  if(plan.query){const exact=options.filter(p=>p.stockQuantity!==0&&words(p.name).join(' ')===words(plan.query).join(' '));if(exact.length===1)return exact[0];const matched=relevantProducts(plan.query,options);return matched.length===1?matched[0]:undefined;}
  if(plan.option>0)return options[plan.option-1];
  return options.length===1?options[0]:undefined;
}
export function contextualRequest(text:string):ShoppingPlan|null{
  const t=normalize(text);const plan=(intent:ShoppingIntent,query=''):ShoppingPlan=>({intent,query,option:0,message:''});
  if(/^(?:can i see|could i see|show(?: me)?|send me|may i see|i want to see) (?:a |the |some )?(?:picture|pictures|photo|photos|image|images)(?: of (?:the )?(.+))?$/.test(t)){const match=t.match(/ of (?:the )?(.+)$/);return plan('photo',match?.[1]||'');}
  if(/^(?:how much(?: is| does)? (?:it|that|this|that one|this one)(?: cost)?|what is the price|price|bei gani|bei yake)$/.test(t))return plan('price');
  if(/^(?:can i see it|can i see them|show me the photo|show me the picture)$/.test(t))return plan('photo');
  return null;
}
export function naturalCommand(text:string):string{
  const t=text.trim().replace(/[’‘]/g,"'").replace(/[.!?]+$/,'').replace(/\s+/g,' ').toUpperCase();
  if(/^(HI|HELLO|HEY|HABARI|MAMBO|SASA)( KASIWA)?$/.test(t))return 'HI';
  if(/^(SHOW (ME )?(MY )?(CART|BASKET)|WHAT IS IN MY CART|WHAT IS MY TOTAL|MY TOTAL|NIONYESHE CART)$/.test(t))return 'CART';
  if(/^(I WANT TO (CHECK OUT|CHECKOUT|PLACE MY ORDER)|LET.S CHECK OUT|I.M READY TO (BUY|CHECK OUT)|PROCEED TO CHECKOUT|NATAKA KUAGIZA|PLACE MY ORDER|I WANT TO PLACE THE ORDER|LET.S ORDER)$/.test(t))return 'CHECKOUT';
  if(/^(I( WILL|'LL) (COLLECT( IT)?|PICK (IT )?UP)|I PREFER (PICKUP|COLLECTION)|COLLECTION|NITACHUKUA|CONFIRM PICKUP|PICKUP PLEASE|I WILL COLLECT IT|I WANT TO COLLECT)$/.test(t))return 'PICKUP';
  if(/^(YES[, ]+PLEASE SEND (ME )?(THE |AN? )?(M-?PESA|STK)( PAYMENT)? (PROMPT|REQUEST)|SEND (ME )?(THE |AN? )?(M-?PESA|STK)( PAYMENT)? (PROMPT|REQUEST|PUSH)|I CONFIRM (THE )?PAYMENT|PAY NOW|TUMA (M-?PESA|STK)( PROMPT)?)$/.test(t))return 'PAY';
  if(/^(DELIVERY|I( WOULD|'D) LIKE DELIVERY|PLEASE DELIVER|NATAKA DELIVERY)$/.test(t))return 'DELIVERY QUOTE';
  if(/^(TALK TO (A )?(HUMAN|STAFF|PERSON)|CONNECT ME TO STAFF|HUMAN HELP|NATAKA KUONGEA NA MTU)$/.test(t))return 'STAFF';
  if(/^(DID MY PAYMENT GO THROUGH|HAVE I PAID|CHECK MY PAYMENT|PAYMENT STATUS|HAS MY PAYMENT GONE THROUGH)$/.test(t))return 'PAYMENT STATUS';
  if(/^(CANCEL (MY )?(ORDER|CHECKOUT)|CANCEL MY QUOTE)$/.test(t))return 'CANCEL CHECKOUT';
  if(/^(CLEAR (MY )?CART|EMPTY (MY )?CART)$/.test(t))return 'CLEAR CART';
  if(/^\d{1,2}$/.test(t))return 'SELECT '+t;
  const selected=/^(?:I (?:WANT|LIKE|CHOOSE|WILL TAKE)|I'LL TAKE|NATAKA|SELECT|CHOOSE|ADD) (?:OPTION |NUMBER |ITEM )?(\d{1,2})(?: PLEASE)?$/.exec(t);
  if(selected&&!/^ADD \d+$/.test(t))return 'SELECT '+selected[1];
  if(/^(I WANT (IT|ONE|THIS ONE)|I WANT TO BUY (IT|ONE|THIS ONE)|I'LL TAKE (IT|ONE)|I'D LIKE TO BUY (ONE|IT|THIS ONE)|I WOULD LIKE TO BUY (ONE|IT|THIS ONE)|I'D LIKE (ONE|IT)|I WOULD LIKE (ONE|IT)|YES,? I WANT ONE|NATAKA MOJA|ADD IT|ADD THIS)$/.test(t))return 'ADD';
  if(/^(I WANT TWO|I'LL TAKE TWO|NATAKA MBILI)$/.test(t))return 'ADD 2';
  return t;
}
export const knowledgeSections=['tone','business','delivery','returns','payments','products','examples','handover'] as const;
export type KnowledgeSection=typeof knowledgeSections[number];
export function validKnowledge(value:unknown):value is Record<KnowledgeSection,string>{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).length===knowledgeSections.length&&knowledgeSections.every(k=>typeof v[k]==='string'&&(v[k] as string).length<=3000);
}
export const defaultKnowledge:Record<KnowledgeSection,string>={tone:'Friendly, concise Kenyan English. Match Kiswahili or mixed language when appropriate. Introduce yourself as Kasiwa when greeting; no command menus.',business:'Decor By Kasiwa sells home decor. Store addresses, hours and contacts require owner confirmation.',delivery:'Delivery requires a staff quote. Collection availability and location must be confirmed; do not invent fees or timings.',returns:'Refer returns, refunds and exchanges to staff until policy is approved.',payments:'M-PESA requires explicit customer approval and verified provider settlement. Never request PIN or OTP in chat.',products:'Use actual catalogue names, images, prices and stock. Never invent items or discounts.',examples:'Customer: Do you have mirrors? Kasiwa: Yes, here are the matching options. Which one would you like?',handover:'When facts are missing, offer to flag the conversation for the team. Do not promise a response time.'};

// Only explicit, unambiguous choices from the previously displayed options.
export function selectVariant(text:string,options:SalesVariant[]):SalesVariant|undefined{
  const t=normalize(text).replace(/^(?:i would like|i d like|i want|i ll take|i will take|choose|select|nataka) (?:the )?/, '').replace(/^(?:the|option|number) /,'').replace(/ (?:one|please)$/,'').trim();
  if(/^\d{1,2}$/.test(t))return options[Number(t)-1];
  const exact=options.filter(v=>normalize(v.label)===t);
  if(exact.length===1)return exact[0];
  if(exact.length)return undefined;
  const aliases=options.filter(v=>v.label.split('/').some(part=>normalize(part)===t));
  if(aliases.length===1)return aliases[0];
  if(aliases.length)return undefined;
  // Language mapping is scoped to offered variant labels only, never catalogue
  // discovery. Ambiguous translated colours (e.g. rose/pink) must clarify.
  const swahili:Record<string,string[]>={waridi:['pink','rose'],zambarau:['purple','violet'],nyekundu:['red'],nyeupe:['white'],nyeusi:['black'],kijani:['green'],bluu:['blue'],manjano:['yellow'],njano:['yellow'],machungwa:['orange'],kijivu:['grey','gray'],kahawia:['brown']};
  const colourKey=t.replace(/^rangi ya /,'');
  if(!Object.prototype.hasOwnProperty.call(swahili,colourKey))return undefined;
  const terms=swahili[colourKey];
  const translated=options.filter(v=>normalize(v.label).split(' ').some(w=>terms.includes(w)));
  return translated.length===1?translated[0]:undefined;
}

// Only used while a specific, recently displayed product is awaiting confirmation.
export function purchaseFollowup(text:string):{kind:'accept'|'reject'|'quantity';quantity?:number}|null{
  const t=text.trim().toLowerCase().replace(/[’‘]/g,"'").replace(/[.!?]+$/,'').replace(/[,]+/g,' ').replace(/\s+/g,' ');
  if(/^(?:no(?: thanks| thank you| it is not| it's not| its not| that's not it| that's not what i want| this is not what i want| not what i want)?|not this one|not these|not what i want|never mind|hapana)$/.test(t))return {kind:'reject'};
  if(/^(?:add to (?:my |the )?(?:cart|art)|yes(?: i would(?: like to(?: order)?)?| i want to order(?: (?:it|this|that|them))?| please| this(?: one)?| that(?: one)?| i want (?:these|those|it|this|that|this one)| (?:this|that|it) (?:is|s) what i want| (?:these|those) are (?:the ones|what i want)| that's what i want| that's it| this is what i was looking for)?|yeah|yep|correct|that's it|this is what i want|i want these|i want this|i(?:'d| would) like to buy|id like to buy|i want to buy|i want to order (?:it|this|that|them)|ndio|ndiyo)$/.test(t))return {kind:'accept'};
  // A quantity-only reply is not a product search; support common Kenyan chat units.
  const m=/^(?:(?:please |tafadhali )?(?:just|only|i want|i need|give me|make it|i'll take|i'd like|nataka|nipee?|naomba) )?(\d{1,3}|one|ome|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano|sita|saba|nane|tisa|kumi)(?:(?:\s*(?:pcs?|pieces?|units?|items?))|(?: (?:of (?:them|these|those)|batteries|please)))?(?: (?:please|tafadhali|tu))?$/.exec(t);
  if(!m)return null;
  const words:Record<string,number>={one:1,ome:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,moja:1,mbili:2,tatu:3,nne:4,tano:5,sita:6,saba:7,nane:8,tisa:9,kumi:10};
  return {kind:'quantity',quantity:words[m[1]]??Number(m[1])};
}
