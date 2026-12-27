import {purchaseFollowup,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
import {cleanProductQuery} from './dbk166-sales-recovery';
const colours=/\b(?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)\b/gi;
// Require a named product and explicit quantity instruction. This is
// intentionally not a general-purpose command interpreter or payment parser.
export function explicitQuantityRequest(text:string){
 if(/[?]|\b(?:not|no|don't|dont|instead|if|or|and|na|cancel|remove|pay|payment|mpesa|m-pesa|stk|cart|checkout|deliver|delivery|refund|order status|sio|si|usinipe)\b/i.test(text))return null;
 const m=/^(?:nataka|naomba|i want|i need|i would like)\s+([^.!?,;\n]{3,100})[.!;,\n]+\s*((?:nipee?|give me|i'll take|make it)\s+[^.!?,;\n]+)[.!]*$/i.exec(text.trim());
 const prefix=/^(?:nataka|naomba|i want|i need|i would like|give me)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano)\s+(?:units? of |pieces? of )?([^.!?,;\n]{3,100})[.!]*$/i.exec(text.trim());
 // A bare count + explicit colour + named product is also a purchase
 // instruction. Require colour to avoid treating size/model numbers as counts.
 const bare=!m&&!prefix?/^(\d{1,2})\s+((?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)\s+[^.!?,;\n]{3,100})[.!]*$/i.exec(text.trim()):null;
 if(!m&&!prefix&&!bare)return null;
 const product=m?m[1]:(prefix||bare)![2];
 // A count referring to an already discussed item is not a new product name.
 // Let the existing contextual quantity handler retain the selected product.
 if(prefix&&/^(?:(?:of\s+)?(?:it|this|that|them|these|those|hii|hiyo|hizi|hizo|hio)|(?:pcs?|pieces?|units?|items?)(?:\s+(?:please|tafadhali|tu))?|please|tafadhali|tu)$/i.test(product.trim()))return null;
 const quantity=purchaseFollowup(m?m[2]:(prefix||bare)![1])?.quantity;
 if(!Number.isSafeInteger(quantity))return null;
 const requested=[...new Set((product.match(colours)||[]).map(s=>s.toLowerCase()))];
 if(requested.length>1)return null;
 const query=cleanProductQuery(product.replace(colours,' '));
 if(!query||/^(?:it|this|that|them|one|these|those|hii|hiyo|hizi|hizo|hio|moja|mbili|tano)$/i.test(query)||!/[a-z]{3}/i.test(query))return null;
 return {query,quantity:quantity!,colour:requested[0]||null,swahili:/^(?:nataka|naomba)/i.test(text)};
}
export function matchesColour(label:string,colour:string){return label.toLowerCase().split(/[^a-z]+/).includes(colour);}
export function colourOptions(item:SalesProduct,options:SalesVariant[],colour:string|null){
 return options.filter(v=>!colour||matchesColour(v.label,colour)||(matchesColour(item.name,colour)&&!(v.label.match(colours)||[]).length));
}
export function broadFlowerEnquiry(text:string){return /^(?:mko na|mna|mnazo|do you (?:have|sell))\s+(?:artificial\s+)?(?:flowers|maua)(?:\s+please)?[.!?]*$/i.test(text.trim());}

// A social-media reference without a known product identity is an identification
// enquiry, not a generic catalogue search or an instruction to change a cart.
export function unidentifiedSocialProduct(text:string){
 return /\b(?:instagram|ig|tiktok|facebook)\b/i.test(text)&&/\b(?:sijui\s+jina|(?:don't know|dont know|do not know|not sure|can't remember|cannot remember)\s+(?:the name|its name|what (?:it is|it's) called|what it was called))\b/i.test(text)&&!/\b(?:payment|pay|mpesa|m-pesa|stk|receipt|refund|order|delivery)\b/i.test(text);
}
export function referencedQuantityPrice(text:string){
 const t=text.trim().replace(/[.!?]+$/,'').trim();
 const m=/^(?:hizo|hizi|those|these|the)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano|sita|saba|nane|tisa|kumi)\s+(?:ni\s+)?(?:how much|bei gani|ni ngapi|cost how much)$/i.exec(t)||/^how much (?:for|are) (?:the |these |those )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano|sita|saba|nane|tisa|kumi)$/i.exec(t);
 return m?purchaseFollowup(m[1])?.quantity??null:null;
}
// Match a unique whole-word fragment of an already offered option, normalising
// ordinary singular/plural spellings. Never use a fuzzy match to mutate a cart.
export function chosenNaturalDesign(text:string,items:SalesProduct[]){
 if(/[?]|\b(?:not|no|instead|except|or|and|pay|checkout|cancel|remove|sio|hapana)\b/i.test(text))return null;
 const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).map(w=>w.length>4?w.replace(/ies$/,'y').replace(/(ch|sh|ss|x)es$/,'$1').replace(/([^s])s$/,'$1'):w).join(' ');
 const query=norm(text.replace(/^(?:nataka|naomba|i want|i'll take|the)\s+/i,''));
 if(query.length<4||/^(?:yes|sawa|okay|hizo|hizi|this|that|both|them|those|these|more|options|flowers?|maua|colour|color|white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)$/.test(query))return null;
 const matching=items.filter(p=>(' '+norm(p.name)+' ').includes(' '+query+' '));
 return matching.length===1?matching[0]:null;
}
