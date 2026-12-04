import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getApiStaff } from '@/lib/auth/api-authorization';
import { dbk109MaintenanceDecision } from '@/lib/db/dbk109-maintenance';
import { dbk69InventoryEnabled, dbk69ProductBalances } from '@/lib/db/dbk69-inventory-neon';
import { serverClient } from '@/sanity/lib/serverClient';

export const dynamic = 'force-dynamic';
const fail = (message: string, status: number) => NextResponse.json({message}, {status, headers:{'Cache-Control':'private, no-store'}});

// Catalogue-only retirement: preserve variant keys, images and all ledger history.
export async function PATCH(request: NextRequest, context: {params: Promise<{id:string}>}) {
  try {
    const staff = await getApiStaff(['ADMIN','STORE']);
    if (!staff.ok) return fail('Only Admin or Store Manager may remove or restore variants.', staff.status);
    if (await dbk109MaintenanceDecision() !== 'OPEN' || !dbk69InventoryEnabled()) return fail('Variant changes are temporarily unavailable.',503);
    const body = await request.json().catch(()=>null);
    if (!body || typeof body.variantKey !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(body.variantKey) || typeof body.retired !== 'boolean' || typeof body.expectedRevision !== 'string' || !body.expectedRevision) return fail('Reload the product and select a valid variant.',400);
    const {id} = await context.params;
    const productId = decodeURIComponent(id);
    const product = await serverClient.fetch<{_rev:string;dbk151Pending?:string;dbk189Deleted?:boolean;dbk189DeletedVariants?:string[];variants?:Array<{_key:string;retired?:boolean;[key:string]:unknown}>}|null>(
      `*[_type == "product" && _id == $id][0]{_rev,dbk151Pending,dbk189Deleted,dbk189DeletedVariants,variants}`, {id:productId}, {cache:'no-store'});
    if (!product) return fail('Product not found.',404);
    if (product.dbk189Deleted || product.dbk189DeletedVariants?.includes(body.variantKey)) return fail("Deleted variants cannot be restored.",410);
    if (product._rev !== body.expectedRevision) return fail('This product changed. Reload before changing its variants.',409);
    if (product.dbk151Pending) return fail('Finish the pending variant allocation before making changes.',409);
    const variants = product.variants || [];
    const target = variants.find(v=>v._key===body.variantKey);
    if (!target) return fail('Variant not found.',404);
    if ((target.retired===true)===body.retired) return NextResponse.json({ok:true,revision:product._rev});
    if (body.retired && !variants.some(v=>v._key!==target._key && v.retired!==true)) return fail('Keep at least one sellable variant. Disable the product instead if none are sold.',409);
    const balances = await dbk69ProductBalances(productId);
    const rows = balances.filter(r=>r.variant_id===target._key);
    if (!rows.length) return fail('Variant stock registration is incomplete. Reload and reconcile before changing its status.',409);
    if (body.retired && rows.some(r=>Number(r.on_hand)!==0 || Number(r.incoming)!==0)) return fail('This variant still has on-hand or incoming stock at a location. Complete the stock movement before removing it.',409);
    const result = await serverClient.patch(productId).ifRevisionId(product._rev)
      .set({variants:variants.map(v=>v._key===target._key ? {...v,retired:body.retired} : v)}).commit();
    revalidatePath('/'); revalidatePath('/shop');
    return NextResponse.json({ok:true,revision:result._rev});
  } catch (cause) {
    console.error('DBK185A variant status failed',cause);
    const status = cause && typeof cause==='object' ? (cause as {statusCode?:number;status?:number}).statusCode || (cause as {status?:number}).status : undefined;
    return status===409 ? fail('This product changed. Reload before trying again.',409) : fail('Unable to change variant status. Reload to verify the current status before retrying.',503);
  }
}
