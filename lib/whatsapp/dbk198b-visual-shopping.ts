import {catalogueImage,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
type Photo={url:string;caption:string};
/** Only catalogue image URLs. A product-level photo is never described as a specific variant. */
export function productPhotos<T extends SalesProduct>(items:T[],caption:(p:T)=>string):Photo[]{
 return items.flatMap(p=>{
  const direct=catalogueImage(p.imageUrl);if(direct)return [{url:direct,caption:caption(p)}];
  const option=(p.variantOptions||[]).find(v=>v.stockQuantity!==null&&v.stockQuantity>0&&catalogueImage(v.imageUrl));
  return option?[{url:catalogueImage(option.imageUrl)!,caption:caption(p)+(resolvePhotoVariant(p,catalogueImage(option.imageUrl))?'\nPhoto: '+option.label.replace(/[\r\n*`]/g,' ').slice(0,90):'\nProduct reference photo')}]:[];
 }).slice(0,5);
}
export function variantPhotos<T extends SalesProduct>(p:T,options:SalesVariant[],caption:(p:T,v:SalesVariant)=>string):Photo[]{
 return options.filter(v=>v.stockQuantity!==null&&v.stockQuantity>0).flatMap(v=>{
  const url=catalogueImage(v.imageUrl);return url&&resolvePhotoVariant(p,url)?.id===v.id?[{url,caption:caption(p,v)}]:[];
 }).slice(0,5);
}
export function resolvePhotoProduct<T extends SalesProduct>(products:T[],ref:{imageUrl?:string;productSlug?:string}):T[]{
 if(!ref.imageUrl&&!ref.productSlug)return [];
 return products.filter(p=>(!ref.productSlug||p.slug===ref.productSlug)&&(!ref.imageUrl||catalogueImage(p.imageUrl)===ref.imageUrl||(p.variantOptions||[]).some(v=>catalogueImage(v.imageUrl)===ref.imageUrl)));
}
/** A shared or parent-level picture does not establish a particular variant. */
export function resolvePhotoVariant(p:SalesProduct,url?:string):SalesVariant|undefined{
 if(!url||catalogueImage(p.imageUrl)===url)return undefined;
 const matches=(p.variantOptions||[]).filter(v=>catalogueImage(v.imageUrl)===url);
 return matches.length===1?matches[0]:undefined;
}
