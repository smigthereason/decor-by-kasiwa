/** Pure live quote/stock comparison; does not reserve or deduct stock. */
type Line={productId:string;quantity:number;subtotal:number;variantId?:string};
type Item={id:string;price:number;available?:boolean;ecommerceEnabled?:boolean;stockQuantity?:number|null;
  variants?:Array<{id:string;price?:number;stockQuantity?:number|null}>};
export function validateQuoteRequest(value:unknown):{reference:string;amountKes:number;lines:Line[]}|null {
  if(!value || typeof value!=='object'||Array.isArray(value))return null;
  const x=value as Record<string,unknown>;
  if(typeof x.reference!=='string'||!/^DBKWA[A-Z0-9]{7}$/.test(x.reference)||
    typeof x.amountKes!=='number'||!Number.isSafeInteger(x.amountKes)||x.amountKes<1||!Number.isSafeInteger(x.amountKes*100)||
    !Array.isArray(x.lines)||x.lines.length===0||x.lines.length>12)return null;
  const seen=new Set<string>();let sum=0; const lines:Line[]=[];
  for(const raw of x.lines){
    if(!raw || typeof raw!=='object'||Array.isArray(raw))return null;
    const line=raw as Record<string,unknown>;
    if(typeof line.productId!=='string'||line.productId.length<1||line.productId.length>180||
       !Number.isSafeInteger(line.quantity)||(line.quantity as number)<1||(line.quantity as number)>20||
       !Number.isSafeInteger(line.subtotal)||(line.subtotal as number)<1||
       (line.subtotal as number)%(line.quantity as number)!==0||
       (line.variantId!==undefined && (typeof line.variantId!=='string'||line.variantId.length>180))||
       seen.has(JSON.stringify([line.productId,line.variantId??'']))) return null;
    seen.add(JSON.stringify([line.productId,line.variantId??'']));sum+=line.subtotal as number;
    lines.push({productId:line.productId,quantity:line.quantity as number,subtotal:line.subtotal as number,
      variantId:typeof line.variantId==='string'?line.variantId:''});
  }
  return Number.isSafeInteger(sum)&&sum===x.amountKes?{reference:x.reference,amountKes:x.amountKes,lines}:null;
}
/** Diagnose the exact rejected line without relaxing the payment gate. */
export type QuoteIssue={productId:string;variantId:string;reason:'product_missing'|'product_disabled'|'variant_missing'|'stock_unknown'|'stock_insufficient'|'price_changed'|'invalid_quote';available?:number;expectedSubtotal?:number};
export function inspectAuthoritativeQuote(quote:{reference:string;amountKes:number;lines:Line[]},saleCatalogue:Item[],locationStock:Item[]):QuoteIssue[]{
  if(!Array.isArray(saleCatalogue)||!Array.isArray(locationStock)||!validateQuoteRequest(quote))return [{productId:'',variantId:'',reason:'invalid_quote'}];
  const bySale=new Map(saleCatalogue.map(p=>[p.id,p]));
  const byStock=new Map(locationStock.map(p=>[p.id,p]));
  const issues:QuoteIssue[]=[];
  for(const line of quote.lines){
    const id={productId:line.productId,variantId:line.variantId||''};
    const product=bySale.get(line.productId),stock=byStock.get(line.productId);
    if(!product||!stock){issues.push({...id,reason:'product_missing'});continue;}
    if(product.available===false||product.ecommerceEnabled===false||stock.available===false){issues.push({...id,reason:'product_disabled'});continue;}
    const variants=Array.isArray(product.variants)?product.variants:[];
    const variant=line.variantId?variants.find(v=>v.id===line.variantId):null;
    const stockVariant=line.variantId?stock.variants?.find(v=>v.id===line.variantId):null;
    if((variants.length>0&&!line.variantId)||(line.variantId&&(!variant||!stockVariant))){issues.push({...id,reason:'variant_missing'});continue;}
    const price=variant?.price??product.price,qty=stockVariant?.stockQuantity??(line.variantId?null:stock.stockQuantity);
    if(typeof qty!=='number'||!Number.isSafeInteger(qty)||qty<0){issues.push({...id,reason:'stock_unknown'});continue;}
    if(qty<line.quantity){issues.push({...id,reason:'stock_insufficient',available:qty});continue;}
    if(!Number.isSafeInteger(price)||price<=0||!Number.isSafeInteger(price*line.quantity)){issues.push({...id,reason:'invalid_quote'});continue;}
    if(price*line.quantity!==line.subtotal)issues.push({...id,reason:'price_changed',expectedSubtotal:price*line.quantity});
  }
  return issues;
}
/** Deny unknown stock, ambiguous variants, price changes, or unavailable items. */
export function compareAuthoritativeQuote(quote:{reference:string;amountKes:number;lines:Line[]},saleCatalogue:Item[],locationStock:Item[]):boolean {
  return inspectAuthoritativeQuote(quote,saleCatalogue,locationStock).length===0;
}
export class CheckoutValidationError extends Error {
  readonly issues:QuoteIssue[];
  constructor(code:string,issues:QuoteIssue[]){super(code);this.name='CheckoutValidationError';this.issues=issues;}
}
