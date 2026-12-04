import 'server-only';
import { getNeonSql } from '@/lib/db/neon';
import { dbk69InventoryEnabled, requirePinnedInventoryDatabase } from '@/lib/db/dbk69-inventory-neon';

export const dbk189DeletionEnabled = () => dbk69InventoryEnabled() && process.env.DBK189_DELETION_ENABLED === 'YES';
export type DeletionBalance = {variantId:string;locationId:string;onHand:number;incoming:number};
export async function dbk189DeletionPreview(productId:string, scope:string):Promise<{before:DeletionBalance[];replayed:boolean}> {
  requirePinnedInventoryDatabase();
  const rows=await getNeonSql()`SELECT
    (SELECT before_balances FROM public.dbk189_catalogue_deletions WHERE product_id=${productId} AND variant_scope=${scope}) AS prior,
    (SELECT jsonb_agg(jsonb_build_object('variantId',variant_id,'locationId',location_id,'onHand',on_hand,'incoming',incoming) ORDER BY variant_id,location_id)
     FROM public.dbk51_stock_balances WHERE product_id=${productId} AND (${scope}='*' OR variant_id=${scope})) AS current_balances`;
  const before=rows[0]?.prior ?? rows[0]?.current_balances;
  if (!Array.isArray(before) || !before.length || before.some(r=>!Number.isSafeInteger(r.onHand)||!Number.isSafeInteger(r.incoming))) throw new Error('DBK189_STOCK_IDENTITY_MISSING');
  return {before:before as DeletionBalance[],replayed:Boolean(rows[0]?.prior)};
}
export async function dbk189DeletedScopes(productId:string):Promise<string[]> {
  requirePinnedInventoryDatabase();
  const rows=await getNeonSql()`SELECT variant_scope FROM public.dbk189_catalogue_deletions WHERE product_id=${productId}`;
  return rows.map(r=>String(r.variant_scope));
}
export async function dbk189DeleteStock(input:{productId:string;scope:string;actorId:string;actorName:string;role:string;before:DeletionBalance[]}) {
  if (!dbk189DeletionEnabled()) throw new Error('DBK189_WRITE_GATE_OFF');
  requirePinnedInventoryDatabase();
  const rows=await getNeonSql()`SELECT public.dbk189_delete_catalogue_stock(${input.productId},${input.scope},${input.actorId},${input.actorName},${input.role},${JSON.stringify(input.before)}::jsonb) AS result`;
  if (rows[0]?.result?.ok!==true) throw new Error('DBK189_DELETION_NOT_CONFIRMED');
  return rows[0].result;
}
