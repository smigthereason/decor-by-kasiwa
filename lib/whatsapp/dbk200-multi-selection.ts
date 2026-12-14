import {purchaseFollowup,type SalesProduct} from './dbk155-sales-core';

// A catalogue reference is not a quantity or permission to add/pay. Resolve
// against the exact accepted list, never against a newly searched catalogue.
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").trim();
const nameKey=(s:string)=>norm(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export type Selection={kind:'selected';ids:string[]}|{kind:'invalid'};
export function multiReference(text:string,options:SalesProduct[],last:string):Selection|null{
  const t=norm(text).replace(/[.!]+$/,'').replace(/^(?:i (?:want|choose|would like)|i'll take|select|choose|nataka|naomba)\s+/,'').replace(/\s+(?:please|tafadhali)$/,'');
  if(/[?]|\b(?:not|except|or|ama|sio|remove|cancel|price|bei|how much)\b/i.test(t))return null;
  const all=/^(?:all(?: of them| of these| these| options)?|both(?: of them| options)?|zote|hizo zote)$/.test(t);
  const pieces=t.replace(/,\s*(?:and|na)\s+/g,',').split(/\s*(?:,|&|\band\b|\bna\b)\s*/).filter(Boolean);
  const ordinal:Record<string,number>={first:1,second:2,third:3,fourth:4,fifth:5,last:options.length};
  const positions=pieces.map(p=>{const k=p.replace(/^(?:the|option|options|number|numbers|item|items|namba)\s+/,'').replace(/\s+(?:one|ones)$/,'');if(/^\d{1,2}$/.test(k))return Number(k);if(Object.hasOwn(ordinal,k))return ordinal[k];const matches=options.map((o,i)=>nameKey(o.name)===nameKey(p)?i+1:0).filter(Boolean);return matches.length===1?matches[0]:null;});
  const numericList=pieces.length>1&&pieces.every(p=>/^(?:(?:the|options?|numbers?|items?|namba)\s+)?(?:\d{1,2}|first|second|third|fourth|fifth|last)(?:\s+ones?)?$/.test(p));
  if(!all&&(pieces.length<2||positions.some(p=>p===null)&&!numericList))return null;
  // 'show' emits these numbered product lines plus an exact closing prompt.
  // Preserve numbering even when some products have no image.
  const shown=options.length>=2&&options.length<=10&&last.includes('You can choose by name or number.')&&options.every((p,i)=>last.includes(`${i+1}. ${p.name.replace(/[\r\n*`]/g,' ').trim().slice(0,90)} — `)&&last.includes('/shop/'+encodeURIComponent(p.slug)));
  if(!shown)return numericList?{kind:'invalid'}:null;
  const chosen=all?options.map((_,i)=>i+1):positions;
  if((t.startsWith('both')&&options.length!==2)||chosen.some(p=>p===null||p<1||p>options.length)||new Set(chosen).size!==chosen.length)return {kind:'invalid'};
  return {kind:'selected',ids:chosen.map(p=>options[p!-1].id)};
}
export type DraftLine={variantId:string;quantity:number};
export type DraftItem={productId:string;quantity:number|null;offered:string[];lines:DraftLine[]};
export type MultiDraft={expiresAt:number;items:DraftItem[]};
export const ttl=24*60*60*1000;
export function readMultiDraft(raw:unknown,now=Date.now()):MultiDraft|null{
  if(!raw||typeof raw!=='object')return null;
  const d=(raw as {multiSelection?:MultiDraft}).multiSelection;
  const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=180;
  const qty=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=20;
  if(!d||!Number.isSafeInteger(d.expiresAt)||d.expiresAt<=now||d.expiresAt>now+ttl||!Array.isArray(d.items)||d.items.length<2||d.items.length>10)return null;
  if(d.items.some(i=>!i||!id(i.productId)||!(i.quantity===null||qty(i.quantity))||!Array.isArray(i.offered)||i.offered.length>8||!i.offered.every(id)||new Set(i.offered).size!==i.offered.length||!Array.isArray(i.lines)||i.lines.length>8||i.lines.some(l=>!l||!(l.variantId===''||id(l.variantId)&&i.offered.includes(l.variantId))||!qty(l.quantity))||new Set(i.lines.map(l=>l.variantId)).size!==i.lines.length||i.lines.length>0&&i.lines.reduce((n,l)=>n+l.quantity,0)!==i.quantity))return null;
  if(new Set(d.items.map(i=>i.productId)).size!==d.items.length)return null;
  return d;
}
export const makeMultiDraft=(ids:string[]):MultiDraft=>({expiresAt:Date.now()+ttl,items:ids.map(productId=>({productId,quantity:null,offered:[],lines:[]}))});
export function multiQuantity(text:string):{quantity:number;each:boolean}|null{
  if(/[?]/.test(text))return null;
  const t=norm(text).replace(/[.!]+$/,'');
  const each=/\s+(?:of each|each|per item|za kila moja|kila moja)$/.test(t);
  const p=purchaseFollowup(t.replace(/\s+(?:of each|each|per item|za kila moja|kila moja)$/,''));
  return p?.kind==='quantity'&&p.quantity!==undefined?{quantity:p.quantity,each}:null;
}
