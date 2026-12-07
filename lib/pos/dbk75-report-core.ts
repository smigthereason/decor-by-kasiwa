/** DBK-75 pure, fail-closed reconciliation utilities. No database access. */
export type ReportOrderIdentity = { id: string; paymentReference?: string };
export function distinctReportOrders<T extends ReportOrderIdentity>(legacy: T[], neon: T[]): T[] {
  const ids = new Set<string>();
  const legacyReferences = new Set<string>();
  for (const item of legacy) {
    if (!item.id || ids.has(item.id)) throw new Error('DBK-75 duplicate/missing Sanity order ID: report blocked');
    ids.add(item.id);
    if (item.paymentReference?.trim()) legacyReferences.add(item.paymentReference.trim());
  }
  const neonReferences = new Set<string>();
  for (const item of neon) {
    if (!item.id || ids.has(item.id)) throw new Error('DBK-75 overlapping order ID: report blocked');
    ids.add(item.id);
    const ref = item.paymentReference?.trim();
    if (ref) {
      if (legacyReferences.has(ref) || neonReferences.has(ref)) {
        throw new Error('DBK-75 overlapping payment reference: report blocked');
      }
      neonReferences.add(ref);
    }
  }
  return [...legacy, ...neon];
}
export function kesMinor(raw: number | string): number {
  const value = String(raw);
  if (!/^(0|[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 1_000_000_000_000) {
    throw new Error('DBK-75 invalid financial amount: report blocked');
  }
  return Number(value) / 100;
}
export function requireCompletePage(length: number, cap: number, label: string): void {
  if (!Number.isSafeInteger(length) || length < 0 || length > cap) {
    throw new Error(`DBK-75 ${label} exceeds ${cap} rows; pagination required before report activation`);
  }
}
export function withinWindow(date: string | Date | null | undefined, start: string, end: string): boolean {
  if (!date) return false;
  const time = new Date(date).getTime();
  return Number.isFinite(time) && time >= new Date(start).getTime() && time <= new Date(end).getTime();
}

/** A provider-confirmed financial settlement is not erased by stock review. */
export function reportStockState(state:unknown, proof:unknown, source:string):'COMMITTED'|'REVIEW_REQUIRED' {
  if(state==='COMMITTED') return state; // preserve existing validated reporting path
  if(state==='REVIEW_REQUIRED' && proof===true) return state;
  throw new Error(`DBK-75 ${source} paid order stock/payment proof unresolved`);
}

/** Actual funds received and amounts credited to sales are different when overpaid.
 * Excess is not business revenue or a delivery payable. This is not a balance
 * of outstanding change: external excess returns are reconciled separately. */
export function reportPaymentAmounts(order: {total:number;amountPaid:number;amountReceived?:number;refundedAmount:number;deliveryFee:number}) {
  const cents=(value:number)=>Math.round(value*100);
  const refunded=cents(order.refundedAmount);
  const credited=Math.max(0,Math.min(cents(order.amountPaid),cents(order.total))-refunded);
  const delivery=Math.min(Math.max(0,cents(order.deliveryFee)),credited);
  return {moneyIn:Math.max(0,cents(order.amountReceived ?? order.amountPaid)-refunded)/100,delivery:delivery/100,revenue:(credited-delivery)/100};
}
