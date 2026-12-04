/** Sales origin and payment method are distinct. No provider/status inference of payment proof. */
export type ReconciliationChannel = "POS" | "WHATSAPP" | "ONLINE" | "MANUAL" | "UNCLASSIFIED";
export const reconciliationChannelLabels: Record<ReconciliationChannel,string> = { POS:"POS", WHATSAPP:"WhatsApp", ONLINE:"Online", MANUAL:"Manual Payments", UNCLASSIFIED:"Unclassified" };
export function reconciliationChannel(payment: { salesChannel?: string; channel?: string; provider?: string }): ReconciliationChannel {
  const origin = String(payment.salesChannel || "").trim().toUpperCase();
  const raw = String(payment.channel || "").trim().toUpperCase();
  if (origin === "POS" || origin === "WHATSAPP" || origin === "ONLINE") return origin;
  if (raw === "POS" || raw === "WHATSAPP" || raw === "ONLINE") return raw;
  if (raw === "EXTERNAL" || raw === "MANUAL" || raw === "MANUAL_PAYMENTS" || (String(payment.provider || "").toLowerCase() === "manual" && !raw)) return "MANUAL";
  return "UNCLASSIFIED";
}
export function reconciliationMethod(payment: { channel?: string; paymentMethod?: string }): string {
  const raw = String(payment.paymentMethod || payment.channel || "").trim().toLowerCase();
  return ({external:"External / manual",mobile_money:"Mobile money",cash:"Cash",card:"Card",manual:"Manual"} as Record<string,string>)[raw] || (raw && !["pos","online","whatsapp"].includes(raw) ? raw : "—");
}
