import {catalogueImage,catalogueSku,exactCatalogueIdentity,type SalesProduct,type SalesVariant} from './dbk155-sales-core';
import {discoveryCandidates,sameSize} from './dbk166-sales-recovery';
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

// Explicit names are evidence, not product IDs or authorization. Resolve them
// against the entire live catalogue before applying the visual comparison cap.
// Generic single-word labels are not enough to bypass visual comparison.
type VisualEvidence={visibleProductNames?:string[];contextProductNames?:string[];searchTerms?:string[];query:string|null};
export function visualIdentity<T extends SalesProduct>(evidence:VisualEvidence,products:T[]):{names:string[];item?:T;reason:'named'|'ambiguous'|'unresolved'|'visual_only'}{
 const names=[...new Set([...(evidence.visibleProductNames||[]),...(evidence.contextProductNames||[])].map(n=>n.trim()).filter(Boolean))].slice(0,10);
 if(!names.length)return {names,reason:'visual_only'};
 const matches=names.map(name=>products.filter(p=>exactCatalogueIdentity(name,[p]).length>0));
 const ids=new Set(matches.flat().map(p=>p.id));
 if(ids.size>1||matches.some(m=>m.length>1))return {names,reason:'ambiguous'};
 if(matches.some(m=>m.length!==1)||!names.some(n=>n.split(/\s+/).length>=2||catalogueSku(n)))return {names,reason:'unresolved'};
 const item=matches[0][0];
 return {names,item,reason:'named'};
}
export function rankVisualCandidates<T extends SalesProduct>(evidence:VisualEvidence,products:T[],limit=12):T[]{
 const names=[...(evidence.visibleProductNames||[]),...(evidence.contextProductNames||[])];
 const phrases=[...new Set([...names,evidence.query||'',...(evidence.searchTerms||[])].map(n=>n.trim()).filter(Boolean))].slice(0,16);
 const scoped=products.filter(p=>(catalogueImage(p.imageUrl)||p.variantOptions?.some(v=>catalogueImage(v.imageUrl)))&&(!evidence.query||sameSize(evidence.query,p)));
 const scores=new Map<string,number>();
 for(const phrase of phrases){
  const explicit=names.includes(phrase);
  for(const p of exactCatalogueIdentity(phrase,scoped))scores.set(p.id,(scores.get(p.id)||0)+(explicit?1000:250));
  // Combine independent descriptors rather than taking the best single generic
  // category score. Each phrase has bounded influence and no stock mutation.
  const ranked=discoveryCandidates([phrase],scoped,scoped.length,true);
  ranked.forEach((p,i)=>scores.set(p.id,(scores.get(p.id)||0)+(i<12?24-i:4)));
 }
 return scoped.filter(p=>scores.has(p.id)).sort((a,b)=>(scores.get(b.id)||0)-(scores.get(a.id)||0)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id)).slice(0,limit);
}
