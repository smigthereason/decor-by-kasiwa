import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getApiStaff } from '@/lib/auth/api-authorization';
import { dbk109MaintenanceDecision } from '@/lib/db/dbk109-maintenance';
import { dbk189DeletionEnabled, dbk189DeletionPreview, dbk189DeleteStock, dbk189DeletedScopes, dbk194aUnusedVariantSince } from '@/lib/db/dbk189-catalogue-deletion';
import { serverClient } from '@/sanity/lib/serverClient';

export const dynamic='force-dynamic';
const respond=(body:Record<string,unknown>,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
type Variant={_key:string;retired?:boolean;[key:string]:unknown};
type Product={_rev:string;name:string;dbk189Deleted?:boolean;dbk189DeletedVariants?:string[];dbk189CreateFinished?:boolean;dbk151Pending?:string;variants?:Variant[];store?:string;reserved?:number};
const readProduct=(productId:string)=>serverClient.fetch<Product|null>(`*[_type=='product' && _id==$productId][0]{_rev,name,dbk189Deleted,dbk189DeletedVariants,dbk189CreateFinished,dbk151Pending,variants,"store":*[_type=='inventoryRecord' && product._ref==^._id][0].defaultStore._ref,"reserved":*[_type=='inventoryRecord' && product._ref==^._id][0].reserved}`,{productId},{cache:'no-store'});
async function handle(request:NextRequest,context:{params:Promise<{id:string}>},write:boolean) {
  const staff=await getApiStaff(['ADMIN','STORE','MANAGER']);
  if (!staff.ok) return respond({message:'Access denied.'},staff.status);
  if (!dbk189DeletionEnabled() || await dbk109MaintenanceDecision()!=='OPEN') return respond({message:'Permanent deletion is not enabled. Archive remains available.'},503);
  const productId=decodeURIComponent((await context.params).id);
  const body=write?await request.json().catch(()=>null):null;
  const scope=write?body?.scope:request.nextUrl.searchParams.get('scope')||'*';
  if (typeof scope!=='string'||(scope!=='*'&&!/^[A-Za-z0-9._-]{1,100}$/.test(scope))||scope==='__UNALLOCATED_VARIANT__') return respond({message:'Invalid product or variant selection.'},400);
  let stockCommitted=false;
  const conflict=(code:string,message:string)=>{
    console.warn('[DBK189] deletion conflict',{productId,scope,code});
    return respond({code,message},409);
  };
  try {
    const product=await readProduct(productId);
    if (!product) return respond({message:'Product not found.'},404);
    if (staff.role==='MANAGER'&&(!staff.storeLocationId||product.store!==staff.storeLocationId)) return respond({message:'Managers may delete products assigned to their branch only. Deletion affects all branches.'},403);
    if (scope!=='*'&&!product.variants?.some(v=>v._key===scope)) return respond({message:'Variant not found.'},404);
    const preview=await dbk189DeletionPreview(productId,scope);
    stockCommitted=preview.replayed;
    if (!write) return respond({scope,revision:product._rev,name:product.name, ...preview});
    if (body?.confirmed!==true||!Array.isArray(body.before)||typeof body.revision!=='string') return respond({message:'Review the stock quantities and confirm deletion.'},400);
    if (!preview.replayed) {
      if (product.dbk189Deleted||product.dbk189CreateFinished===false||product.dbk151Pending) return conflict('DBK189_REGISTRATION_PENDING','Finish product registration or variant allocation before deleting.');
      if (body.revision!==product._rev) return conflict('DBK189_REVISION_CHANGED','Product changed. Reopen the confirmation to review the latest stock.');
      if (Number(product.reserved||0)>0) return conflict('DBK189_RESERVED_STOCK','This product has reserved stock. Resolve the outstanding order before deleting.');
      // Only ambiguous, fully paid legacy POS snapshots that predate a pristine
      // incremental variant may be ignored for that variant. Explicit matches,
      // whole-product deletion, other channels, and unknown dates stay protected.
      const unusedSince=scope!=='*'&&preview.before.length===1&&preview.before[0].variantId===scope&&preview.before[0].locationId==='__UNALLOCATED__'&&preview.before[0].onHand===0&&preview.before[0].incoming===0
        ?await dbk194aUnusedVariantSince(productId,scope):null;
      const pending=await serverClient.fetch<number>(`count(*[_type=='commerceOrder' && !(status in ['delivered','cancelled']) && !(paymentStatus in ['failed','refunded']) && (
        count(lineItems[(product._ref==$productId || productId==$productId) && ($scope=='*' || variantId==$scope)])>0 ||
        (count(lineItems[(product._ref==$productId || productId==$productId) && (!defined(variantId) || variantId=='')])>0 &&
          !coalesce(defined($unusedSince) && salesChannel=='POS' && paymentStatus=='paid' && balanceDue==0 &&
            dateTime(_createdAt)<dateTime($unusedSince) && dateTime(_updatedAt)<dateTime($unusedSince),false))
      )])`,{productId,scope,unusedSince},{cache:'no-store'});
      if (!Number.isSafeInteger(pending)||pending<0) throw new Error('DBK194A_LEGACY_DEPENDENCY_UNCONFIRMED');
      if (pending>0) return conflict('DBK189_LEGACY_ORDER','This item belongs to an outstanding order. Finish or cancel it before deletion.');
      await dbk189DeleteStock({productId,scope,actorId:staff.customerId,actorName:staff.customerName,role:staff.role,before:body.before});
      stockCommitted=true;
    }
    // Neon is authoritative. Repeat the narrow Sanity synchronization if a response was lost.
    for(let attempt=0;attempt<3;attempt++) {
      const fresh=await readProduct(productId);
      if (!fresh) return respond({message:'Stock was removed, but the catalogue record could not be synchronized. Contact support.'},503);
      const deleted=await dbk189DeletedScopes(productId);
      const all=deleted.includes('*');
      const variants=(fresh.variants||[]).map(v=>all||deleted.includes(v._key)?{...v,retired:true,stockQuantity:0}:v);
      const fields:Record<string,unknown>={dbk189DeletedVariants:deleted.filter(v=>v!=='*'),variants};
      if (all) Object.assign(fields,{dbk189Deleted:true,dbk189Archived:false,available:false,ecommerceEnabled:false,posEnabled:false,initialStock:0});
      else if (variants.length&&variants.every(v=>v.retired===true)) Object.assign(fields,{available:false,ecommerceEnabled:false,posEnabled:false});
      try {await serverClient.patch(productId).ifRevisionId(fresh._rev).set(fields).commit(); break;}
      catch(error) {const code=(error as {statusCode?:number;status?:number})?.statusCode||(error as {status?:number})?.status;if(code!==409||attempt===2) throw error;}
    }
    for(const path of ['/','/shop','/admin/products','/store/products','/admin/pos','/store/pos']) revalidatePath(path);
    return respond({ok:true,deleted:true,scope});
  } catch(error) {
    const detail=error instanceof Error?error.message:String(error);
    console.error('[DBK189] catalogue deletion', {productId,scope,stockCommitted,error:detail});
    if(stockCommitted) return respond({code:'DBK189_SYNC_PENDING',message:'Stock removal is recorded. Retry Delete to finish catalogue synchronization; stock will not be removed twice.'},503);
    if(detail.includes('DBK189_OUTSTANDING_ORDER')) return conflict('DBK189_OUTSTANDING_ORDER','An outstanding payment or fulfilment uses this item. Resolve it before deleting.');
    if(detail.includes('DBK189_STOCK_CHANGED')) return conflict('DBK189_STOCK_CHANGED','Stock changed since confirmation. Reopen Delete and review the new quantities.');
    return respond({message:'Deletion was not confirmed. Reopen Delete to check its current status before retrying.'},503);
  }
}
export const GET=(request:NextRequest,context:{params:Promise<{id:string}>})=>handle(request,context,false);
export const POST=(request:NextRequest,context:{params:Promise<{id:string}>})=>handle(request,context,true);
