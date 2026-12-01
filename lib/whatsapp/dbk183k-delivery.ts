/** Separate activation gate. A quote must never enable delivery by itself. */
export const deliveryPaymentsEnabled=()=>process.env.DBK183K_STANDARD_DELIVERY_PAYMENTS==='YES'&&
  process.env.DBK_INVENTORY_BACKEND==='neon'&&process.env.DBK62_POS_BACKEND==='neon'&&
  process.env.DBK103_WA_NEON_STOCK_ENABLED==='YES'&&process.env.DBK36_WA_AUTO_STOCK_ENABLED==='YES'&&
  process.env.DBK136_WA_UNIFIED_WORKFLOW==='YES';
export type FulfilmentOrder={fulfillment_mode?:unknown;pickup_confirmed_at?:unknown;delivery_confirmed_at?:unknown;delivery_fee_kes?:unknown;delivery_location?:unknown;delivery_county?:unknown;reference?:unknown;amount_kes?:unknown;payer_phone?:unknown};
export function fulfilmentConfirmed(order:FulfilmentOrder|null|undefined){return !!order&&(order.fulfillment_mode==='delivery'?!!order.delivery_confirmed_at&&deliveryPaymentsEnabled():!!order.pickup_confirmed_at);}
