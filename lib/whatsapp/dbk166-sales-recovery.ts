import {relevantProducts,exactCatalogueIdentity,explicitPaperSizes,catalogueImage,type SalesProduct} from './dbk155-sales-core';

// Read-only shopping interpretation. Never produces cart or payment commands.
export function wantsHuman(text:string){
  const t=text.toLowerCase().replace(/[’‘]/g,"'");
  if(/\b(?:don't|dont|do not|no need to|not looking to)\b.{0,35}\b(?:talk|speak|chat|human|staff)\b/.test(t))return false;
  return /\b(?:waulize|uliza|waambie)\s+(?:wenye duka|watu wa duka|staff|wahudumu)\b/i.test(t)||/\b(?:talk|speak|chat|connect|transfer|refer|handover|hand over)\b.{0,40}\b(?:agent|human(?: being)?|real person|staff|sales (?:agent|person|team|rep)|customer care|someone|representative)\b/.test(t)||/\b(?:human being|real person|human agent|sales representative)\b.{0,25}\b(?:please|now|tomorrow)\b/.test(t)||/\b(?:nataka|naomba|ningependa|wacha)\b.{0,45}\b(?:mtu|mhudumu|binadamu)\b/.test(t)||/^(?:human being|real person|sales team|customer care|agent)(?: please)?[.!?]*$/.test(t);
}
// A question about a referenced item's stock/options is a read-only inquiry,
// not a request to find a visually similar product or to place an order.
export function referencedProductInquiry(text:string){
  const t=text.trim();
  return !/\b(?:add|remove|replace|swap|cancel|checkout|pay|mpesa|m-pesa|stk|order now)\b/i.test(t)&&
    /\b(?:in stock|out of stock|stock availability|availability|available|different colou?rs?|different designs?|different styles?|rangi gani|rangi zingine|mnazo|mko nazo|ziko)\b/i.test(t)&&
    (/[?]/.test(t)||/\b(?:do you|have you|is it|are there|any|which|what|check|different|available|mnazo|ziko)\b/i.test(t));
}
// A request to send a reference photo is not a request to resume checkout.
export function awaitingCustomerPhoto(text:string){
  return /\b(?:send|share|upload|forward|tuma|nitume|kutuma)\b.{0,55}\b(?:photos?|pictures?|images?|screenshots?|picha)\b/i.test(text)&&
    /\b(?:let me|i(?:'ll| will| want to| can)|can i|may i|before|acha|wacha|nataka|naweza|nitume|nikutumie)\b/i.test(text)&&
    !/\b(?:don't|do not|dont|not send|send me|send us|send payment|mpesa|m-pesa|stk|cancel|remove)\b/i.test(text);
}
export const frustratedAutomation=(t:string)=>/\b(?:it seems|looks like|i think|i feel like)\b.{0,35}\b(?:talking|chatting|speaking)\s+(?:to|with)\s+(?:an?\s+)?(?:ai|bot|robot)\b/i.test(t);
export const wholesaleEnquiry=(t:string)=>/\b(?:wholesalers?|wholesale|resale|resell|re-sale|bei ya jumla|bei za jumla|kuuza tena)\b/i.test(t)&&!/\b(?:not wholesale|no wholesale|don't want wholesale|dont want wholesale)\b/i.test(t);
export const pointerOnly=(t:string)=>/^(?:this|that|these|those|this one|that one|hii|hizi|hiyo|hizo|nataka (?:hii|hizi|hiyo|hizo)|(?:hii|hizi|hiyo|hizo) ziko)(?: please| pia)?[.!?]*$/i.test(t.trim());
export const NO_MATCH='I couldn’t find a confirmed catalogue match.';
export const previousMiss=(t:string)=>t.startsWith(NO_MATCH)||t.startsWith('I couldn’t find that item in our catalogue.')||/^I couldn't find a matching item in our catalogue\./.test(t);
export function cleanProductQuery(query:string){
  return query.toLowerCase().replace(/^(?:please\s+)?(?:i(?:'m| am) (?:searching|looking) for|i(?:'d| would) like to see|can (?:i|we) (?:get|see)|do you (?:stock|sell)|have you got|do you have anything like|do you have)\s+/i,'').replace(/\b(?:gift[- ]?wrapping paper|gift[- ]?wrap(?:ping)?|wrapping papers?|flower wrapping papers?|bouquet wrapping papers?)\b/g,'wrappers').replace(/\b(?:donate|donut|donuts|doughnut|doughnuts)\s+(?:vace|vaces|vase|vases)\b/g,'donut vase')
    .replace(/\b(?:trow|thow)\b/g,'throw').replace(/\bseramic\b/g,'ceramic').replace(/\bwooven\b/g,'woven').replace(/\bpampers\s+grass\b/g,'pampas grass').replace(/\blong cone vase\b/g,'long corn vase').replace(/\bvaces?\b/g,'vase').replace(/\bknotted\b/g,'knot')
    .replace(/\b(?:mataa|taa) (?:za|ya) (?:keja|nyumba)\b/g,'lights').replace(/\b(?:mataa|taa)\b/g,'lights').replace(/\b(?:vioo|kioo)\b/g,'mirror').replace(/\b(?:mito|mto)\b/g,'pillow').replace(/\b(?:mapazia|pazia)\b/g,'curtains').replace(/\b(?:zulia|mazulia)\b/g,'rug').replace(/\b(?:vikapu|kikapu)\b/g,'basket').replace(/\b(?:mishumaa|mshumaa)\b/g,'candles').replace(/\b(?:maua ya bandia|maua bandia)\b/g,'artificial flowers').replace(/\b(?:mimea ya bandia|mimea bandia)\b/g,'artificial plants').replace(/\b(?:picha za ukutani|picha ya ukutani)\b/g,'wall art')
    .replace(/\b(?:ni how much|how much(?: is| are)?|bei (?:yake|gani|ngapi)|ni bei gani|price of)\b/g,' ')
    .replace(/^(?:need|nataka|naomba|nitumie|nitumieni|tuma|nionyeshe|onyesha|mnazo|mko na|mna|mnapata|show me|send me|looking for|i need|i want|i would like)\s+/,'')
    .replace(/\b(?:will do|would do|works?) as (?:an? |the )?alternative\b/g,' ').replace(/\b(?:hizo|hizi|hiyo|hii|hio)\b/g,' ').replace(/[?!.]+$/,'').replace(/\s+/g,' ').trim();
}
// Extract the named target without discarding colour, size or design. Business
// enquiries and deictic/quoted questions stay with their dedicated handlers.
// Strip conversational framing only at the boundaries of availability questions.
const stockQuestionText=(text:string)=>text.trim().replace(/[.!?]+$/,'').replace(/\bstcok\b/gi,'stock').replace(/\s+/g,' ').replace(/^(?:(?:good )?(?:morning|afternoon|evening)|hi|hello|hey)[,\s]+/i,'').replace(/^(?:please|kindly)\s+/i,'').replace(/,?\s+(?:please|kindly|tafadhali)$/i,'').trim();
const stockStatusTail= /\s+(?:(?:still|currently)\s+)?(?:in stock|available|ziko stock|iko stock)(?:\s+(?:still|right now|currently|today|at the moment))?$/i;
const stockName=(text:string)=>text.replace(stockStatusTail,'').replace(/\s+(?:currently|right now|today|at the moment)$/i,'').replace(/^(?:any|some|the)\s+/i,'').replace(/\s+(?:please|tafadhali)$/i,'').trim();
export function stockInquiryTarget(text:string):string|null{
  if(/\b(?:delivery|deliver|shipping|payment|pay|mpesa|m-pesa|stk|refund|return|order status|cart|basket|checkout|wholesale|discount|price|cost|how much|bei|website|tovuti|shop location|opening hours|staff|human|team|not|don't|dont|except|instead|or|ama|and|na)\b/i.test(text))return null;
  const t=stockQuestionText(text);
  const match=/^(?:do you (?:still )?(?:have|stock|sell)|have you got|have you|are there|mko na|mna|mnazo)\s+(.+)$/i.exec(t);
  const status=stockStatusTail.test(t);
  if(!match&&!status)return null;
  const q=cleanProductQuery(stockName(match?match[1]:t.replace(/^(?:is|are)\s+/i,'')));
  if(!q||q.length>150||/^(?:this|that|these|those|it|them|any|other|others|options?|colou?rs?|designs?|styles?|sizes?|anything|something|hii|hizi|hiyo|hizo|more)(?: ones?)?$/i.test(q)||/\b(?:another|other|more|options|colou?rs|designs|sizes|styles)\b/i.test(q))return null;
  return q;
}
// Explicit availability questions can name several independent products.
export function multipleStockTarget(text:string):string|null{
  if(/\b(?:delivery|payment|pay|cart|checkout|refund|cancel|remove|instead|except|not)\b/i.test(text))return null;
  const t=stockQuestionText(text);
  const m=/^(?:i(?:'m| am) interested in|i(?:'m| am) looking for)\s+(.+?)\s+are (?:(?:they|these) )?(?:(?:still|currently) )?(?:available|in stock)$/i.exec(t)
    ||/^(?:do you (?:still )?(?:have|stock|sell)|have you got|mko na|mna|mnazo)\s+(.+)$/i.exec(t);
  if(!m&&!stockStatusTail.test(t))return null;
  const q=stockName(m?m[1]:t.replace(/^are\s+/i,'')).replace(/\s+(?:are they|are these)$/i,'').trim();
  const groups=shoppingGroups(q);
  return q.length<=150&&groups.length>1&&groups.every(g=>g.length>=3&&!/^(?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange|other|more|options?)$/i.test(g))?q:null;
}
// Broaden only to the same named product family, not unrelated categories.
export function stockAlternativeTarget(query:string){
  return query.replace(/\b(?:white|black|cream|beige|brown|grey|gray|gold|golden|silver|red|pink|green|blue|yellow|purple|orange|ivory|violet|maroon|turquoise|navy)\b/gi,' ').replace(/\s+/g,' ').trim();
}
// Multi-product searches are read-only and bounded, never used to choose a cart item.
export function shoppingGroups(query:string){
  return query.replace(/\b(vases?)\s+with\s+(?=(?:[a-z0-9]+\s+){0,3}pampas grass\b)/gi,'$1 and ').split(/\s+(?:and|na|pamoja na)\s+|\s*,\s*|\s*\n\s*/i).map(cleanProductQuery).filter(Boolean).slice(0,3);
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
    const paperSizes=explicitPaperSizes(group);
    const explicitDimensions=(value:string)=>(value.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:mm|cm)\b/g)||[]).map(x=>x.replace(/\s/g,''));
    const dimensions=explicitDimensions(group);
    const candidates=broaden?[...direct,...discoveryCandidates([group],products,limit)].filter(p=>{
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
  return ['Wholesale group','Wholesale enquiry','Product search','Photo matching','Customer needs assistance','Stock verification'].includes(String(reason))&&/^(?:waiting|still waiting|i(?:'m| am) waiting|any update|update please|give me (?:info|infor|information)|okay|ok|sawa|asante|thanks|thank you|nangoja|nasubiri)[.!?]*$/i.test(text.trim());
}

// Read-only browsing. Category alternatives are never treated as exact matches
// or passed to the automatic order/quantity resolver.
const browseTypes: [string,RegExp][]=[
  ['photo mounting hooks',/\b(?:photo|picture|portrait) mounting hooks?\b/i],
  ['wrappers',/\b(?:wrappers?|wrapping papers?|gift wrap(?:ping)?)\b/i],['laminated',/\blaminat(?:ed|ion|ing)\b/i],
  ['pillows',/\b(?:pillows?|cushions?)\b/i],['vases',/\bvases?\b/i],
  ['decorative books',/\b(?:dummy|decorative|faux|fake|display|decor)\s+books?\b/i],
  ['mirrors',/\bmirrors?\b/i],['clocks',/\b(?:clocks?|wall watch(?:es)?)\b/i],
  ['planters',/\b(?:planters?|(?:plant|flower) pots?)\b/i],['curtains',/\bcurtains?\b/i],
  ['rugs',/\b(?:rugs?|carpets?)\b/i],['baskets',/\bbaskets?\b/i],['lamps',/\blamps?\b/i],['lighting',/\b(?:lights?|lighting|bulbs?|mataa|taa)\b/i],['humidifiers',/\bhumidifiers?\b/i],
  ['plants',/\b(?:artificial plants?|indoor plants?|plants?|artificial trees?|palm trees?|banana trees?|foliage)\b/i],['flowers',/\bflowers?\b/i],['frames',/\bframes?\b/i],['candles',/\bcandles?\b/i],
  ['trays',/\btrays?\b/i],['statues',/\b(?:statues?|figurines?)\b/i],['books',/\bbooks?\b/i]
];
export function browseCategory(query:string,products:SalesProduct[]=[]):string|null{
  if(/\b(?:wrappers?|wrapping papers?|gift wrap(?:ping)?)\b/i.test(query))return 'wrappers';
  if(/\blaminat(?:ed|ion|ing)\b/i.test(query))return 'laminated';
  const types=browseTypes.filter(([,pattern])=>pattern.test(query)).map(([name])=>name);
  if(types.includes('humidifiers')){for(const type of ['lighting','lamps']){const i=types.indexOf(type);if(i>=0)types.splice(i,1);}}
  if(types.includes('decorative books')){const i=types.indexOf('books');if(i>=0)types.splice(i,1)};
  if(types.includes('planters')){for(const type of ['flowers','plants']){const i=types.indexOf(type);if(i>=0)types.splice(i,1);}}
  if(types.length===1)return types[0];
  if(types.length>1)return null;
  const terms=discoveryWords(query);
  if(!terms.length)return null;
  const categories=[...new Set(products.flatMap(p=>[p.category,...(p.searchTags||[])].filter((v):v is string=>!!v)))];
  const matched=categories.filter(c=>validCategory(c)&&discoveryWords(c).some(w=>!descriptorWords.has(w)&&!/\d/.test(w))&&discoveryWords(c).every(w=>terms.includes(w))).sort((a,b)=>discoveryWords(b).length-discoveryWords(a).length||a.localeCompare(b));
  if(matched.length)return matched[0].toLowerCase();
  // For an uncategorised catalogue, infer a product type only from words actually
  // appearing in product names. Descriptors alone cannot open a broad category.
  const noun=terms.at(-1);if(!noun||descriptorWords.has(noun))return null;
  if(products.some(p=>discoveryWords(p.name).includes(noun)))return noun;
  const typos=[...new Set(products.flatMap(p=>discoveryWords(p.name)))].filter(w=>!descriptorWords.has(w)&&nearWord(noun,w));
  return typos.length===1?typos[0]:null;
}
const browseWords=(s:string)=>s.toLowerCase().replace(/\b(?:cushions?|pillows?)\b/g,'pillow').replace(/\b(?:knotted|knots)\b/g,'knot').replace(/\b(?:colour|color)s?\b/g,' ').replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).filter(Boolean).map(w=>w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w);

const descriptorWords=new Set('white black cream beige brown grey gray gold golden silver red pink green blue yellow purple orange ceramic glass wooden metal plastic velvet fabric cotton shaped small medium large big long tall short round square artificial decorative indoor outdoor beautiful modern new assorted'.split(' '));
const discoveryStop=new Set('the a an some all other more please show send give me want need looking for do you have is are they it these those this that available availability price how much what which of in on with and or can i to buy order product products item items design designs colour color style size like'.split(' '));
function discoveryWords(value:string){return browseWords(value).filter(w=>w.length>2&&!discoveryStop.has(w));}
// Conservative one-edit typo tolerance for discovery only. A fuzzy result is
// never used as a payment or automatic cart identity.
function nearWord(a:string,b:string){
  if(a===b||Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1||/\d/.test(a+b))return false;
  if(a.length===b.length){const diff=[...a].map((v,i)=>v===b[i]?-1:i).filter(i=>i>=0);return diff.length===1||diff.length===2&&diff[1]===diff[0]+1&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]];}
  const [short,long]=a.length<b.length?[a,b]:[b,a];let i=0;while(i<short.length&&short[i]===long[i])i++;return short.slice(i)===long.slice(i+1);
}
function validCategory(value:string){return value.length>0&&value.length<=60&&/^[\p{L}\p{N}][\p{L}\p{N} &'-]*$/u.test(value)&&!/^(?:uncategorised|uncategorized|all products|home decor|general|other|miscellaneous)$/i.test(value);}
function categoryMatches(category:string,p:SalesProduct){
  // Specific product families must match the title, not broad wall-decor metadata.
  if(category==='photo mounting hooks')return /\b(?:photo|picture|portrait) mounting hooks?\b|\b(?:big|small) invisible hooks?\b/i.test(p.name);
  if(category==='flowers')return !/\b(?:vases?|wrappers?|wrapping|pots?|planters?|stands?|lights?|led|diffusers?|fragrance|perfume)\b/i.test(p.name)&&/\b(?:flowers?|blossoms?|roses?|tulips?|orchids?|delphinium|eucalyptus|peonies|hydrangeas?)\b/i.test(p.name);
  if(category==='humidifiers')return /\bhumidifiers?\b/i.test(p.name);
  if(category==='lighting')return !/\b(?:humidifiers?|diffusers?|fragrance|perfume|batteries|chargers?)\b/i.test(p.name)&&/\b(?:lights?|lighting|lamps?|bulbs?|chandeliers?|lanterns?)\b/i.test(p.name);
  if(category==='wrappers')return /\b(?:wrappers?|wrapping papers?|gift wrap(?:ping)?)\b/i.test(p.name);
  if(category==='laminated')return /\blaminat(?:ed|ion|ing)\b/i.test(p.name);
  const alias=browseTypes.find(([name])=>name===category)?.[1];
  const labels=[p.category,...(p.searchTags||[])].join(' ');
  if(alias)return alias.test(p.name)||alias.test(labels);
  const terms=discoveryWords(category);return terms.length>0&&terms.every(w=>discoveryWords(p.name+' '+labels).includes(w));
}
const dimensions=(s:string)=>(s.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|inch(?:es)?)\b/g)||[]).map(v=>v.replace(/\s/g,'').replace(/inches$/,'inch'));
export function sameSize(query:string,p:SalesProduct){const name=[p.name,...(p.variantOptions||[]).map(v=>v.label)].join(' ');return explicitPaperSizes(query).every(v=>explicitPaperSizes(name).includes(v))&&dimensions(query).every(v=>dimensions(name).includes(v));}
// Read-only semantic candidate retrieval, never used to add to cart or charge.
// Independent queries let the vision model supply product types and synonyms.
export function discoveryCandidates(queries:string[],products:SalesProduct[],limit=40,includeUnavailable=false){
  const ranked=new Map<string,{p:SalesProduct;score:number}>();
  const primaryFamily=browseCategory(cleanProductQuery(queries[0]||''),products);
  for(const raw of queries.slice(0,8)){
    const query=cleanProductQuery(raw);if(!query||query.length>150)continue;
    const terms=discoveryWords(query),category=browseCategory(query,products);
    const exact=new Set(relevantProducts(query,products,products.length).map(p=>p.id));
    const identities=new Set(exactCatalogueIdentity(query,products).map(p=>p.id));
    for(const p of products){
      if(primaryFamily&&browseTypes.some(([family])=>family===primaryFamily)&&!categoryMatches(primaryFamily,p))continue;
      if(!sameSize(queries[0]||query,p)||!sameSize(query,p)||!includeUnavailable&&!browseInStock(p)&&p.stockQuantity!==null)continue;
      const names=discoveryWords(p.name),meta=discoveryWords([p.category,p.description,...(p.searchTags||[]),...(p.variantOptions||[]).map(v=>v.label)].filter(Boolean).join(' '));
      const typed=category?categoryMatches(category,p):false;
      const nounMatch=terms.some(w=>!descriptorWords.has(w)&&names.some(n=>n===w||nearWord(w,n)));
      if(!identities.has(p.id)&&!exact.has(p.id)&&!typed&&!nounMatch)continue;
      // A known category is a type constraint, not a licence to match colour alone.
      if(category&&!typed&&!exact.has(p.id)&&!identities.has(p.id))continue;
      const score=(exact.has(p.id)?100:0)+(identities.has(p.id)?100:0)+(typed?20:0)+terms.reduce((n,w)=>n+(names.includes(w)?5:names.some(n=>nearWord(w,n))?3:meta.includes(w)?2:0),0)+(p.imageUrl?2:0);
      const previous=ranked.get(p.id);if(!previous||score>previous.score)ranked.set(p.id,{p,score});
    }
  }
  return [...ranked.values()].sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name)||a.p.id.localeCompare(b.p.id)).slice(0,limit).map(x=>x.p);
}
export const browseInStock=(p:SalesProduct)=>p.variants?(p.variantOptions||[]).some(v=>v.stockQuantity!==null&&v.stockQuantity>0):p.stockQuantity!==null&&p.stockQuantity>0;
export function browseCandidates(query:string,products:SalesProduct[]){
  const clean=cleanProductQuery(query).replace(/\b(?:throw|scatter|decorative) (?=pillows?\b|cushions?\b)/g,'');
  const category=browseCategory(clean,products);
  const scoped=products.filter(p=>browseInStock(p)||(p.variants?!(p.variantOptions||[]).length||(p.variantOptions||[]).some(v=>v.stockQuantity===null):p.stockQuantity===null));
  const dimensions=(s:string)=>(s.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|inch(?:es)?)\b/g)||[]).map(v=>v.replace(/\s/g,'').replace(/inches$/,'inch'));
  const requestedDimensions=dimensions(clean);
  const exact=relevantProducts(clean,scoped,scoped.length).filter(p=>!category||!['flowers','wrappers','laminated','photo mounting hooks','lighting'].includes(category)||categoryMatches(category,p)).filter(p=>requestedDimensions.every(d=>dimensions([p.name,...(p.variantOptions||[]).map(v=>v.label)].join(' ')).includes(d)));
  if(!category||explicitPaperSizes(clean).length||requestedDimensions.length||catalogueSkuForBrowse(clean))return {category,categoryOnly:false,exact,items:exact};
  const pattern=browseTypes.find(([name])=>name===category)?.[1];
  const categoryOnly=pattern?!clean.replace(pattern,'').replace(/\b(?:the|a|an|some|all|other|more|please)\b/gi,'').trim():discoveryWords(clean).every(w=>discoveryWords(category).includes(w));
  const stop=new Set(['the','a','an','do','you','have','are','is','there','available','availability','share','show','me','send','please','want','need','order','looking','for','in','about','what','of','how','much','price','ones','these','those','i','can','to','and','colour','color','style','design','inguir','inquiring','enquiring','like','buy','purchase','some','other','more']);
  const terms=browseWords(clean).filter(w=>!stop.has(w));
  const categories=(p:SalesProduct)=>[p.category,...(p.searchTags||[])].join(' ');
  const ranked=scoped.filter(p=>categoryMatches(category,p)).filter(p=>category!=='mirrors'||! /\b(?:clocks?|stickers?|letters?|decals?)\b/i.test(p.name)).map(p=>{
    const tokens=new Set(browseWords([p.name,categories(p),p.description,...(p.variantOptions||[]).map(v=>v.label)].join(' ')));
    return {p,score:terms.filter(w=>tokens.has(w)).length+(pattern?.test(p.name)?1:0)+(browseInStock(p)?1:0)};
  }).sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name)||a.p.id.localeCompare(b.p.id));
  return {category,categoryOnly,exact,items:[...exact,...ranked.map(x=>x.p)].filter((p,i,a)=>a.findIndex(x=>x.id===p.id)===i)};
}
const catalogueSkuForBrowse=(s:string)=>/\bDBK-[A-Z0-9]+(?:-[A-Z0-9]+)+\b/i.test(s);
export type BrowseContext={query:string;category:string|null;seen:string[];asked:boolean;photo:boolean;portraitCarry?:{expiresAt:number;size?:string};terms?:string[];visualSelection?:{productId:string;variantId:string;expiresAt:number};naturalRequest?:{quantity:number;colour:string|null;swahili:boolean;expiresAt:number;proposedId?:string}};
export function parseBrowseContext(raw:unknown):BrowseContext|null{
  if(!raw||typeof raw!=='object')return null;
  const v=raw as BrowseContext;
  if(typeof v.query!=='string'||v.query.length>150||!(v.category===null||typeof v.category==='string'&&validCategory(v.category))||!Array.isArray(v.seen)||v.seen.length>20000||!v.seen.every(id=>typeof id==='string'&&id.length<=180)||typeof v.asked!=='boolean'||typeof v.photo!=='boolean'||v.terms!==undefined&&(!Array.isArray(v.terms)||v.terms.length>8||!v.terms.every(t=>typeof t==='string'&&t.length<=150)))return null;
  if(v.portraitCarry!==undefined&&(!v.portraitCarry||!Number.isSafeInteger(v.portraitCarry.expiresAt)||v.portraitCarry.size!==undefined&&!/^A[0-6]$/.test(v.portraitCarry.size)))return null;
  const selected=v.visualSelection;
  if(selected!==undefined&&(!selected||typeof selected.productId!=='string'||!selected.productId||selected.productId.length>180||typeof selected.variantId!=='string'||!selected.variantId||selected.variantId.length>180||!Number.isSafeInteger(selected.expiresAt)))return null;
  const n=v.naturalRequest;
  if(n!==undefined&&(!n||!Number.isSafeInteger(n.quantity)||n.quantity<1||n.quantity>20||!(n.colour===null||typeof n.colour==='string'&&/^(?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)$/.test(n.colour))||typeof n.swahili!=='boolean'||!Number.isSafeInteger(n.expiresAt)||n.proposedId!==undefined&&(typeof n.proposedId!=='string'||!n.proposedId||n.proposedId.length>180)))return null;
  return v;
}
export const moreProducts=(t:string)=>/^(?:(?:show|send|give) (?:me )?)?(?:other|more|next)(?: (?:ones|options|products|items|page|[\p{L}\p{N} &'-]{1,60}))?[.!?]*$/iu.test(t.trim());
export const browseFollowup=(t:string)=>/^(?:yes )?(?:(?:are|is) (?:they|it|these|those) available|availability|available|what (?:colours?|colors?|designs?|styles?) (?:do you have|are available)|(?:share|show|send)(?: me)? (?:the )?(?:colours?|colors?|designs?|styles?)(?: you have)?|(?:colours?|colors?)|i am (?:inquiring|enquiring|inguireing) about (?:them|these|those)|ziko|ziko available)[.!?]*$/i.test(t.trim());
export const colourRequest=(t:string)=>/\b(?:colours?|colors?)\b/i.test(t);
export function browseSearchText(t:string,products:SalesProduct[]=[]):string|null{
  if(t.length>150||/\b(?:pay|payment|mpesa|stk|cart|checkout|cancel|deliver|delivery|refund|remove|add|not|don't|dont|no|except|under|below|budget|wholesale|group|price of)\b/i.test(t)||/\b(?:and|na|or)\b|,/.test(t.replace(/,?\s*(?:to order|share the colours you have i order)\b/gi,' ').replace(/,\s*,/g,' ')))return null;
  if(!browseCategory(t,products))return null;
  // Explicit product phrase, not a policy or arbitrary conversation about the category.
  if(/\b(?:return|exchange|broken|damaged|where|when|why|complaint|refund|warranty|how to|care for|cleaning)\b/i.test(t))return null;
  return cleanProductQuery(t.replace(/^(?:i am (?:inquiring|enquiring|inguireing) about|i(?:'m| am) looking for|do you have|can i see|the)\s+/i,'').replace(/,?\s*(?:to order|share the colours you have i order)\b/gi,' ').replace(/\b(?:available|availability|are they|are available|please|share the colours you have|i order)\b/gi,' ').replace(/\s+/g,' ').trim()).slice(0,150);
}
export const browseWebsite='You can also browse https://www.decorbykasiwa.co.ke/shop. Send me the product name or a screenshot if you spot what you like.';

// DBK183L: only customer text, never model-generated actions.
export const sharedProductLink=(t:string)=>/https?:\/\/|\b(?:www\.|vt\.tiktok\.com\/|vm\.tiktok\.com\/|instagram\.com\/|tiktok\.com\/)/i.test(t);
export const linkAvailabilityFollowup=(t:string)=>/^(?:are|is) (?:this|these|that|those|it|they|the items?) available[.!?]*$/i.test(t.trim());
export const productOptionsRequest=(t:string)=>/\b(?:what (?:are|is) (?:the |its |your )?(?:options?|variants?|colou?rs?|designs?|styles?)|(?:which|what) (?:colou?rs?|designs?|styles?|options?|variants?) (?:do you have|are available)|(?:show|send|share)(?: me)? (?:the )?(?:options?|variants?|colou?rs?|designs?|styles?)|(?:available|other) (?:options?|variants?|colou?rs?|designs?)|rangi gani|(?:nionyeshe|onyesha|nitumie) (?:colou?rs?|rangi) (?:ziko|zilizopo))\b/i.test(t)||/^(?:options?|variants?|colou?rs?|designs?)[.!?]*$/i.test(t.trim());
export const productSizeRequest=(t:string)=>/^(?:size|sizes|dimensions?|measurements?|height|width|length)[.!?]*$/i.test(t.trim())||/\b(?:inatoshana aje|inatoshana vipi|zinatoshana aje|ni size gani|size yake|ukubwa gani|ina ukubwa gani|iko size gani|how (?:big|large|tall|wide|long) (?:is|are)|what (?:is|are) (?:the |its )?(?:size|dimensions?|measurements?|height|width|length)|what sizes? (?:do you have|is available|are available)|(?:size|dimensions?|measurements?) (?:of|for) (?:this|that|it|the))\b/i.test(t);
export const productCustomizationRequest=(t:string)=>/\b(?:customi[sz](?:e|ed|ation|able)|personali[sz](?:e|ed|ation|able)|custom (?:design|print|size)|my own (?:design|photo|picture))\b/i.test(t);
export const explicitProductChoice=(t:string)=>/^(?:i (?:choose|select|want|will take) (?:this|that)(?: one| product)?|this is the product|that is the product|yes i (?:want|would like) to order(?: (?:it|this|that|them))?|yes i would(?: like to(?: order)?)?|i (?:want|would like) to order(?: (?:it|this|that|them))?)[.!?]*$/i.test(t.trim());

// Staff publish reusable search corrections in Kasiwa Knowledge > Products.
// Exact phrase only, no regex, no prices or commands, no customer data.
export function approvedSearchAlias(query:string,knowledge:string,products:SalesProduct[]):string|null{
  const clean=cleanProductQuery(query);
  if(!clean||clean.length>120||/\b(?:pay|payment|cart|checkout|cancel|deliver|refund|order|add|remove|pin|otp)\b/i.test(clean))return null;
  const targets=new Set<string>();
  for(const line of knowledge.split(/\r?\n/).slice(0,200)){
    const m=/^\s*(?:[-*]\s*)?Search alias:\s*([^=>]{1,120})\s*=>\s*([^=>]{1,120})\s*$/i.exec(line);
    if(!m||cleanProductQuery(m[1])!==clean)continue;
    const target=cleanProductQuery(m[2]);
    if(target&&target!==clean&&/^[\p{L}\p{N} .,'-]+$/u.test(target)&&relevantProducts(target,products,products.length).some(p=>sameSize(clean,p)))targets.add(target);
  }
  return targets.size===1?[...targets][0]:null;
}
