import {cartIntent} from './dbk176-cart-intent';
import {selectVariant,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const singular=(s:string)=>s.split(' ').map(w=>w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w).join(' ');
export type VariantChoice={kind:'selected';variants:Array<{variant:SalesVariant;quantity:number}>}|{kind:'distribution';variants:SalesVariant[]};
/** Resolve against the actual offered options only. No new catalogue search or inferred purchase. */
export function scopedVariantChoice(text:string,item:SalesProduct,options:SalesVariant[],quantity:number|null):VariantChoice|null{
 if(quantity!==null&&(!Number.isSafeInteger(quantity)||quantity<1||quantity>20)||/[?]|\b(?:not|don't|dont|no|except|instead|badala|sio|cancel|remove|pay|payment|delivery|price|bei|how much|or|ama)\b/i.test(text))return null;
 let t=norm(text.trim().replace(/(?:[,;&]|\r?\n)+\s*(?:(?:and|na)\s+)?/gi,' and ')).replace(/^(?:(?:i )?meant|i mean|i want|i will take|i would like|nataka|naomba|give me|nipe)\s+/,'').replace(/^the /,'');
 const name=norm(item.name),parts=name.split(' ').length;
 const prefix=t.split(' ').slice(0,parts).join(' ');
 if(singular(prefix)===singular(name))t=t.split(' ').slice(parts).join(' ');
 t=t.replace(/\s+(?:both(?: options| colours| colors)?|zote|please|tafadhali)$/,'').trim();
 if(!t)return null;
 if(/^(?:both(?: options| colours| colors)?|zote)$/.test(t)&&options.length===2){if(quantity===null)return {kind:'distribution',variants:options};return quantity===2?{kind:'selected',variants:options.map(variant=>({variant,quantity:1}))}:{kind:'distribution',variants:options};}
 const list=t.split(/\s+(?:and|na)\s+/).filter(Boolean);
 const selections=list.map(part=>{const m=/^(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|moja|mbili|tatu|nne|tano)\s+(.+)$/.exec(part);const amounts:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,moja:1,mbili:2,tatu:3,nne:4,tano:5};return {variant:selectVariant(m?m[2].replace(/^of\s+(?=(?:option |number )?\d{1,2}$)/,''):part,options),quantity:m?(amounts[m[1]]??Number(m[1])):null};});
 if(selections.some(x=>!x.variant)||new Set(selections.map(x=>x.variant!.id)).size!==selections.length)return null;
 const variants=selections.map(x=>x.variant!);
 // No earlier total is required when each offered variant has an explicit
 // quantity. Never infer missing quantities or accept an incomplete allocation.
 if(quantity===null){
  const total=selections.reduce((n,x)=>n+(x.quantity??0),0);
  if(selections.every(x=>x.quantity!==null&&Number.isSafeInteger(x.quantity)&&x.quantity>0)&&total<=20)return {kind:'selected',variants:selections.map(x=>({variant:x.variant!,quantity:x.quantity!}))};
  return {kind:'distribution',variants};
 }
 if(selections.length===1){if(selections[0].quantity!==null&&selections[0].quantity!==quantity)return {kind:'distribution',variants};return {kind:'selected',variants:[{variant:variants[0],quantity}]};}
 if(selections.every(x=>x.quantity===null)&&quantity===selections.length)return {kind:'selected',variants:variants.map(variant=>({variant,quantity:1}))};
 if(selections.every(x=>x.quantity!==null&&x.quantity>0)&&selections.reduce((n,x)=>n+x.quantity!,0)===quantity)return {kind:'selected',variants:selections.map(x=>({variant:x.variant!,quantity:x.quantity!}))};
 return {kind:'distribution',variants};
}
/** Discard pre-reset shopping context when assembling model history. */
export function currentShoppingDialogue<T extends {role:string;text:string}>(dialogue:T[]):T[]{
 let start=0;for(let i=0;i<dialogue.length;i++)if(dialogue[i].role==='customer'&&(cartIntent(dialogue[i].text)?.kind==='clear'||/^(?:please )?(?:(?:clear|empty) (?:my |the )?(?:cart|basket)|start shopping|start over|restart|menu|continue shopping)(?: please)?[.!?]*$/i.test(dialogue[i].text.trim())))start=i+1;
 return dialogue.slice(start);
}
