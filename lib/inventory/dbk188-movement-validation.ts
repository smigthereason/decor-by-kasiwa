type Variant = { id: string; title?: string; colour?: string; size?: string; sku?: string };
type Balance = { variantId: string; onHand: number; incoming: number };
export function dbk188BatchBalanceIssue(action: string | null, variants: Variant[], entries: [string,string][], balances: Balance[] | undefined, location: string): string | null {
  if (!location || location === "__UNALLOCATED__" || (action !== "TRANSFER" && action !== "RECEIVE")) return null;
  for (const [id, raw] of entries) {
    const variant = variants.find(v => v.id === id);
    const quantity = Number(raw);
    if (!variant || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const label = variant.title || [variant.colour,variant.size].filter(Boolean).join(" / ") || variant.sku || id;
    const balance = balances?.find(v => v.variantId === id);
    const available = action === "TRANSFER" ? (balance?.onHand ?? 0) : (balance?.incoming ?? 0);
    if (quantity > available) return action === "TRANSFER"
      ? `${label}: only ${available} on-hand units at the source; requested ${quantity}. Receive purchased stock before transferring it.`
      : `${label}: only ${available} incoming units at the destination; requested ${quantity}. Record a purchase first if more units are needed.`;
  }
  return null;
}
