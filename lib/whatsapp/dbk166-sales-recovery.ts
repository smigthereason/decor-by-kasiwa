import {relevantProducts,explicitPaperSizes,catalogueImage,type SalesProduct} from './dbk155-sales-core';

// Read-only shopping interpretation. Never produces cart or payment commands.
export function wantsHuman(text:string){
  const t=text.toLowerCase().replace(/[’‘]/g,"'");
  if(/\b(?:don't|dont|do not|no need to|not looking to)\b.{0,35}\b(?:talk|speak|chat|human|staff)\b/.test(t))return false;
  return /\b(?:waulize|uliza|waambie)\s+(?:wenye duka|watu wa duka|staff|wahudumu)\b/i.test(t)||/\b(?:talk|speak|chat|connect|transfer)\b.{0,40}\b(?:human(?: being)?|real person|staff|sales (?:agent|person|team|rep)|customer care|someone|representative)\b/.test(t)||/\b(?:human being|real person|human agent|sales representative)\b.{0,25}\b(?:please|now|tomorrow)\b/.test(t)||/\b(?:nataka|naomba|ningependa|wacha)\b.{0,45}\b(?:mtu|mhudumu|binadamu)\b/.test(t)||/^(?:human being|real person|sales team|customer care|agent)(?: please)?[.!?]*$/.test(t);
}
export const frustratedAutomation=(t:string)=>/\b(?:it seems|looks like|i think|i feel like)\b.{0,35}\b(?:talking|chatting|speaking)\s+(?:to|with)\s+(?:an?\s+)?(?:ai|bot|robot)\b/i.test(t);
export const wholesaleEnquiry=(t:string)=>/\b(?:wholesalers?|wholesale|resale|resell|re-sale|bei ya jumla|bei za jumla|kuuza tena)\b/i.test(t)&&!/\b(?:not wholesale|no wholesale|don't want wholesale|dont want wholesale)\b/i.test(t);
export const pointerOnly=(t:string)=>/^(?:this|that|these|those|this one|that one|hii|hizi|hiyo|hizo|nataka (?:hii|hizi|hiyo|hizo)|(?:hii|hizi|hiyo|hizo) ziko)(?: please| pia)?[.!?]*$/i.test(t.trim());
export const NO_MATCH='I couldn’t find that item in our catalogue.';
export const previousMiss=(t:string)=>t.startsWith(NO_MATCH)||t.startsWith('I couldn’t find a confirmed catalogue match.')||/^I couldn't find a matching item in our catalogue\./.test(t);
export function cleanProductQuery(query:string){
  return query.toLowerCase().replace(/\b(?:donate|donut|donuts|doughnut|doughnuts)\s+(?:vace|vaces|vase|vases)\b/g,'donut vase')
    .replace(/\bvaces?\b/g,'vase').replace(/\bknotted\b/g,'knot')
    .replace(/\b(?:ni how much|how much(?: is| are)?|bei (?:yake|gani|ngapi)|ni bei gani|price of)\b/g,' ')
    .replace(/^(?:need|nataka|naomba|nitumie|nitumieni|tuma|nionyeshe|mnazo|mna|show me|send me|looking for|i need|i want|i would like)\s+/,'')
    .replace(/\b(?:hizo|hizi|hiyo|hii|hio)\b/g,' ').replace(/[?!.]+$/,'').replace(/\s+/g,' ').trim();
}
// Multi-product searches are read-only and bounded, never used to choose a cart item.
export function shoppingGroups(query:string){
  return query.split(/\s+(?:and|na|pamoja na)\s+|\s*,\s*|\s*\n\s*/i).map(cleanProductQuery).filter(Boolean).slice(0,3);
}
export function groupedMatches(query:string,products:SalesProduct[]){
  const groups=shoppingGroups(query);
  if(groups.length>1){
    const full=relevantProducts(cleanProductQuery(query),products,3);
    if(full.length)return {items:full,missing:[],groups:[cleanProductQuery(query)]};
  }
  const results=groups.map(q=>({query:q,matches:relevantProducts(q,products,3)}));
  const items:SalesProduct[]=[];
  // Round-robin so one category cannot hide the other category.
  for(let i=0;i<3;i++)for(const group of results){const p=group.matches[i];if(p&&!items.some(x=>x.id===p.id)&&items.length<3)items.push(p);}
  return {items,missing:results.filter(x=>!x.matches.length).map(x=>x.query),groups};
}

// For visual descriptors only: try an exact query first, then remove common
// colour/material adjectives while preserving the product type and design.
export function visualCatalogueMatches(query:string,products:SalesProduct[],limit=3,broaden=false){
  const cleaned=shoppingGroups(query);
  const items:SalesProduct[]=[];
  for(const group of cleaned){
    const exact=relevantProducts(group,products,limit);
    const simpler=group.replace(/\b(?:white|black|cream|beige|brown|grey|gray|gold|golden|silver|red|pink|green|blue|yellow|purple|orange|ceramic|glass|wooden|metal|plastic|velvet|fabric|cotton|shaped)\b/g,' ').replace(/\s+/g,' ').trim();
    const direct=exact.length?exact:simpler.split(' ').filter(Boolean).length>=2?relevantProducts(simpler,products,limit):[];
    const types=group.match(/\b(?:books?|vases?|mirrors?|clocks?|planters?|pots?|pillows?|cushions?|curtains?|rugs?|carpets?|baskets?|lamps?|flowers?|frames?|candles?|trays?|statues?|petals?|glue sticks?)\b/g)||[];
    const broad=types.flatMap(type=>relevantProducts(type,products,limit));
    const tokens=group.split(/[^a-z0-9]+/).filter(w=>w.length>2);
    const metadata=products.filter(p=>p.stockQuantity!==0&&types.some(type=>{
      const singular=type.replace(/s$/,'');return [p.category,...(p.searchTags||[])].some(value=>value?.toLowerCase().split(/[^a-z0-9]+/).some(w=>w.replace(/s$/,'')===singular));
    })).map(p=>({p,score:tokens.filter(w=>[p.name,p.description,p.category,...(p.searchTags||[]),...(p.variantOptions||[]).map(v=>v.label)].join(' ').toLowerCase().includes(w)).length})).sort((a,b)=>b.score-a.score||a.p.id.localeCompare(b.p.id)).map(x=>x.p);
    const paperSizes=explicitPaperSizes(group);
    const explicitDimensions=(value:string)=>(value.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:mm|cm)\b/g)||[]).map(x=>x.replace(/\s/g,''));
    const dimensions=explicitDimensions(group);
    const candidates=broaden?[...direct,...metadata,...broad].filter(p=>{
      if(!catalogueImage(p.imageUrl)&&!p.variantOptions?.some(v=>catalogueImage(v.imageUrl)))return false;
      const names=[p.name,...(p.variantOptions||[]).map(v=>v.label)].join(' ');
      if(paperSizes.length&&!paperSizes.some(size=>explicitPaperSizes(names).includes(size)))return false;
      return !dimensions.length||dimensions.every(size=>explicitDimensions(names).includes(size));
    }):direct;
    for(const item of candidates)if(!items.some(x=>x.id===item.id)&&items.length<limit)items.push(item);
  }
  return items;
}

// These are business enquiries, not model-generated commands or wholesale orders.
export function websiteRequest(text:string){
  return /^(?:(?:just |kindly |please )*(?:(?:share|send|give)(?: me| us)? (?:the |your |a )?(?:link to (?:your |the )?website|website(?: link| url)?|(?:online )?shop link)|(?:what(?:'s| is)|where is) (?:your |the )?website(?: link)?|(?:your |the )?website(?: link| url)?|(?:do you have|mna) (?:a |your )?website|(?:nitumie|naomba|tuma) (?:link (?:ya )?)?(?:website|tovuti)(?: link)?)(?: please| kindly)?)[.!?]*$/i.test(text.trim());
}
export function wholesaleGroupRequest(text:string){
  return /\b(?:wholesalers?|wholesale|jumla)\b/i.test(text)&&/\b(?:group|grupu|kikundi)\b/i.test(text)&&!/\b(?:leave|exit|remove|not|don't|dont|no)\b/i.test(text)&&/\b(?:join|add|link|invite|invitation|group|grupu|kikundi)\b/i.test(text);
}
export function reviewFollowup(text:string,reason:unknown){
  return ['Wholesale group','Wholesale enquiry','Product search','Photo matching','Customer needs assistance'].includes(String(reason))&&/^(?:waiting|still waiting|i(?:'m| am) waiting|any update|update please|give me (?:info|infor|information)|okay|ok|sawa|asante|thanks|thank you|nangoja|nasubiri)[.!?]*$/i.test(text.trim());
}

// Read-only browsing. Category alternatives are never treated as exact matches
// or passed to the automatic order/quantity resolver.
const browseTypes: [string,RegExp][]=[
  ['pillows',/\b(?:pillows?|cushions?)\b/i],['vases',/\bvases?\b/i],
  ['decorative books',/\b(?:dummy|decorative|faux|fake|display|decor)\s+books?\b/i],
  ['mirrors',/\bmirrors?\b/i],['clocks',/\b(?:clocks?|wall watch(?:es)?)\b/i],
  ['planters',/\b(?:planters?|(?:plant|flower) pots?)\b/i],['curtains',/\bcurtains?\b/i],
  ['rugs',/\b(?:rugs?|carpets?)\b/i],['baskets',/\bbaskets?\b/i],['lamps',/\blamps?\b/i],
  ['flowers',/\bflowers?\b/i],['frames',/\bframes?\b/i],['candles',/\bcandles?\b/i],
  ['trays',/\btrays?\b/i],['statues',/\b(?:statues?|figurines?)\b/i],['books',/\bbooks?\b/i]
];
export function browseCategory(query:string):string|null{
  const types=browseTypes.filter(([,pattern])=>pattern.test(query)).map(([name])=>name);
  if(types.includes('decorative books')){const i=types.indexOf('books');if(i>=0)types.splice(i,1)};
  if(types.includes('planters')){const i=types.indexOf('flowers');if(i>=0)types.splice(i,1);}
  return types.length===1?types[0]:null;
}
const browseWords=(s:string)=>s.toLowerCase().replace(/\b(?:cushions?|pillows?)\b/g,'pillow').replace(/\b(?:knotted|knots)\b/g,'knot').replace(/\b(?:colour|color)s?\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).filter(Boolean).map(w=>w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w);
export const browseInStock=(p:SalesProduct)=>p.variants?(p.variantOptions||[]).some(v=>v.stockQuantity!==null&&v.stockQuantity>0):p.stockQuantity!==null&&p.stockQuantity>0;
export function browseCandidates(query:string,products:SalesProduct[]){
  const clean=cleanProductQuery(query).replace(/\b(?:throw|scatter|decorative) (?=pillows?\b|cushions?\b)/g,'');
  const category=browseCategory(clean);
  const scoped=products.filter(p=>browseInStock(p)||(p.variants?!(p.variantOptions||[]).length||(p.variantOptions||[]).some(v=>v.stockQuantity===null):p.stockQuantity===null));
  const dimensions=(s:string)=>(s.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|inch(?:es)?)\b/g)||[]).map(v=>v.replace(/\s/g,'').replace(/inches$/,'inch'));
  const requestedDimensions=dimensions(clean);
  const exact=relevantProducts(clean,scoped,scoped.length).filter(p=>requestedDimensions.every(d=>dimensions([p.name,...(p.variantOptions||[]).map(v=>v.label)].join(' ')).includes(d)));
  if(!category||explicitPaperSizes(clean).length||requestedDimensions.length||catalogueSkuForBrowse(clean))return {category,categoryOnly:false,exact,items:exact};
  const pattern=browseTypes.find(([name])=>name===category)![1];
  const categoryOnly=!clean.replace(pattern,'').replace(/\b(?:the|a|an|some|all|other|more|please)\b/gi,'').trim();
  const stop=new Set(['the','a','an','do','you','have','are','is','there','available','availability','share','show','me','send','please','want','need','order','looking','for','in','about','what','of','how','much','price','ones','these','those','i','can','to','and','colour','color','style','design','inguir','inquiring','enquiring','like','buy','purchase','some','other','more']);
  const terms=browseWords(clean).filter(w=>!stop.has(w));
  const categories=(p:SalesProduct)=>[p.category,...(p.searchTags||[])].join(' ');
  const ranked=scoped.filter(p=>pattern.test(p.name)||pattern.test(categories(p))).filter(p=>category!=='mirrors'||! /\b(?:clocks?|stickers?|letters?|decals?)\b/i.test(p.name)).map(p=>{
    const tokens=new Set(browseWords([p.name,categories(p),p.description,...(p.variantOptions||[]).map(v=>v.label)].join(' ')));
    return {p,score:terms.filter(w=>tokens.has(w)).length+(pattern.test(p.name)?1:0)+(browseInStock(p)?1:0)};
  }).sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name)||a.p.id.localeCompare(b.p.id));
  return {category,categoryOnly,exact,items:[...exact,...ranked.map(x=>x.p)].filter((p,i,a)=>a.findIndex(x=>x.id===p.id)===i)};
}
const catalogueSkuForBrowse=(s:string)=>/\bDBK-[A-Z0-9]+(?:-[A-Z0-9]+)+\b/i.test(s);
export type BrowseContext={query:string;category:string|null;seen:string[];asked:boolean;photo:boolean};
export function parseBrowseContext(raw:unknown):BrowseContext|null{
  if(!raw||typeof raw!=='object')return null;
  const v=raw as BrowseContext;
  if(typeof v.query!=='string'||v.query.length>150||!(v.category===null||browseTypes.some(([name])=>name===v.category))||!Array.isArray(v.seen)||v.seen.length>20000||!v.seen.every(id=>typeof id==='string'&&id.length<=180)||typeof v.asked!=='boolean'||typeof v.photo!=='boolean')return null;
  return v;
}
export const moreProducts=(t:string)=>/^(?:(?:show|send|give) (?:me )?)?(?:other|more|next)(?: (?:ones|options|products|items|page|[a-z ]{1,60}))?[.!?]*$/i.test(t.trim());
export const browseFollowup=(t:string)=>/^(?:yes )?(?:(?:are|is) (?:they|it|these|those) available|availability|available|what (?:colours?|colors?|designs?|styles?) (?:do you have|are available)|(?:share|show|send)(?: me)? (?:the )?(?:colours?|colors?|designs?|styles?)(?: you have)?|(?:colours?|colors?)|i (?:want|would like) to order|i am (?:inquiring|enquiring|inguireing) about (?:them|these|those)|ziko|ziko available)[.!?]*$/i.test(t.trim());
export const colourRequest=(t:string)=>/\b(?:colours?|colors?)\b/i.test(t);
export function browseSearchText(t:string):string|null{
  if(t.length>150||/\b(?:pay|payment|mpesa|stk|cart|checkout|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except|under|below|budget|wholesale|group|price of)\b/i.test(t)||/\b(?:and|na|or)\b|,/.test(t.replace(/,?\s*(?:to order|share the colours you have i order)\b/gi,' ').replace(/,\s*,/g,' ')))return null;
  if(!browseCategory(t))return null;
  // Explicit product phrase, not a policy or arbitrary conversation about the category.
  if(/\b(?:return|exchange|broken|damaged|where|when|why|complaint|refund|warranty|how to|care for|cleaning)\b/i.test(t))return null;
  return cleanProductQuery(t.replace(/^(?:i am (?:inquiring|enquiring|inguireing) about|i(?:'m| am) looking for|do you have|can i see|the)\s+/i,'').replace(/,?\s*(?:to order|share the colours you have i order)\b/gi,' ').replace(/\b(?:available|availability|are they|are available|please|share the colours you have|i order)\b/gi,' ').replace(/\s+/g,' ').trim()).slice(0,150);
}
export const browseWebsite='If you still can’t find it, visit https://www.decorbykasiwa.co.ke/shop and send me the product name or screenshot. I can also connect you to our sales team.';
