import 'server-only';
import {exactCatalogueIdentity,type SalesProduct} from './dbk155-sales-core';
import {discoveryCandidates} from './dbk166-sales-recovery';

// Public storefront recovery is a discovery tool, not an inventory/payment authority.
// No user/model supplied URL, cookies, authorization headers, or customer data.
export async function searchPublicStorefront(queries:string[],map:(row:unknown)=>SalesProduct|null):Promise<SalesProduct[]> {
  if(!queries.some(q=>q.trim())||process.env.DBK183G_PUBLIC_SEARCH_ENABLED==='NO'||!(process.env.VERCEL_ENV==='production'||process.env.DBK183G_PUBLIC_SEARCH_ENABLED==='YES'))return [];
  try{
    const response=await fetch('https://www.decorbykasiwa.co.ke/api/catalog?channel=ecommerce',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
    if(!response.ok||!response.body)return [];
    const reader=response.body.getReader();let length=0;const chunks:Uint8Array[]=[];
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>8*1024*1024){await reader.cancel();return [];}chunks.push(value);}
    const json=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!Array.isArray(json.products)||json.products.length>20000)return [];
    const products:SalesProduct[]=json.products.map(map).filter((p:SalesProduct|null):p is SalesProduct=>p!==null);
    const exact=queries.flatMap(q=>exactCatalogueIdentity(q,products));
    return [...exact,...discoveryCandidates(queries,products,5)].filter((p,i,a)=>a.findIndex(x=>x.id===p.id)===i).slice(0,5);
  }catch{console.warn('DBK183G_STOREFRONT_UNAVAILABLE');return [];}
}
