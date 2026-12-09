import {purchaseFollowup,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
import {cleanProductQuery} from './dbk166-sales-recovery';
const colours=/\b(?:white|black|cream|beige|brown|grey|gray|gold|silver|red|pink|green|blue|yellow|purple|orange)\b/gi;
// Require a named product and explicit separate quantity instruction. This is
// intentionally not a general-purpose command interpreter or payment parser.
export function explicitQuantityRequest(text:string){
 if(/[?]|\b(?:not|no|don't|dont|instead|if|or|and|na|cancel|remove|pay|payment|mpesa|m-pesa|stk|cart|checkout|deliver|delivery|refund|order status|sio|si|usinipe)\b/i.test(text))return null;
 const m=/^(?:nataka|naomba|i want|i need|i would like)\s+([^.!?,;\n]{3,100})[.!;,\n]+\s*((?:nipee?|give me|i'll take|make it)\s+[^.!?,;\n]+)[.!]*$/i.exec(text.trim());
 if(!m)return null;
 const quantity=purchaseFollowup(m[2])?.quantity;
 if(!Number.isSafeInteger(quantity))return null;
 const requested=[...new Set((m[1].match(colours)||[]).map(s=>s.toLowerCase()))];
 if(requested.length>1)return null;
 const query=cleanProductQuery(m[1].replace(colours,' '));
 if(!query||/^(?:it|this|that|them|one|these|those|hii|hiyo|hizi|hizo|hio|moja|mbili|tano)$/i.test(query)||!/[a-z]{3}/i.test(query))return null;
 return {query,quantity:quantity!,colour:requested[0]||null,swahili:/^(?:nataka|naomba)/i.test(text)};
}
export function matchesColour(label:string,colour:string){return label.toLowerCase().split(/[^a-z]+/).includes(colour);}
export function colourOptions(item:SalesProduct,options:SalesVariant[],colour:string|null){
 return options.filter(v=>!colour||matchesColour(v.label,colour)||(matchesColour(item.name,colour)&&!(v.label.match(colours)||[]).length));
}
export function broadFlowerEnquiry(text:string){return /^(?:mko na|mna|mnazo|do you (?:have|sell))\s+(?:artificial\s+)?(?:flowers|maua)(?:\s+please)?[.!?]*$/i.test(text.trim());}
