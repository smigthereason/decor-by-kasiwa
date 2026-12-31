import type { BulkPromotion } from "./product-pricing";

export type PromotionCampaign = {
  enabled: boolean;
  percent: number;
  startsAt: string;
  endsAt: string;
};
export type PromotionStatus = "inactive" | "scheduled" | "active" | "expired";

export function validPromotionPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;
}

// Form values always mean Africa/Nairobi (UTC+03:00), not browser/server local time.
export function nairobiInputToIso(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("Enter valid Nairobi start and end dates.");
  const ms = Date.parse(value + ":00+03:00");
  if (!Number.isFinite(ms) || new Date(ms + 3 * 3600000).toISOString().slice(0, 16) !== value) throw new Error("Enter valid Nairobi start and end dates.");
  return new Date(ms).toISOString();
}

export function nairobiInputValue(ms: number): string {
  return new Date(ms + 3 * 3600000).toISOString().slice(0, 16);
}

export function nextNairobiMidnight(ms: number): string {
  const local = new Date(ms + 3 * 3600000);
  local.setUTCHours(24, 0, 0, 0);
  return local.toISOString().slice(0, 16);
}

export function validateCampaignInput(input: unknown, now = Date.now()): PromotionCampaign {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Enter a valid promotion.");
  const value = input as Record<string, unknown>;
  if (typeof value.enabled !== "boolean" || !validPromotionPercent(value.percent)) throw new Error("Enter a whole percentage between 1 and 99.");
  const startsAt = nairobiInputToIso(value.startsAt);
  const endsAt = nairobiInputToIso(value.endsAt);
  if (Date.parse(startsAt) >= Date.parse(endsAt)) throw new Error("End time must be after start time.");
  if (value.enabled && Date.parse(endsAt) <= now) throw new Error("An enabled offer must end in the future.");
  return { enabled: value.enabled, percent: value.percent, startsAt, endsAt };
}

export function campaignStatus(campaign: PromotionCampaign | null, now = Date.now()): PromotionStatus {
  if (!campaign?.enabled) return "inactive";
  if (now >= Date.parse(campaign.endsAt)) return "expired";
  return now < Date.parse(campaign.startsAt) ? "scheduled" : "active";
}

export function campaignPromotion(campaign: PromotionCampaign | null): BulkPromotion | undefined {
  return campaign?.enabled ? { percent: campaign.percent, startsAt: campaign.startsAt, endsAt: campaign.endsAt } : undefined;
}

export function parseStoredCampaign(raw: unknown): PromotionCampaign | null {
  if (raw == null) return null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Stored promotion is invalid.");
  const c = raw as Record<string, unknown>;
  if (typeof c.enabled !== "boolean" || !validPromotionPercent(c.percent)
    || typeof c.startsAt !== "string" || typeof c.endsAt !== "string"
    || !Number.isFinite(Date.parse(c.startsAt)) || !Number.isFinite(Date.parse(c.endsAt))
    || Date.parse(c.startsAt) >= Date.parse(c.endsAt)) throw new Error("Stored promotion is invalid.");
  return { enabled: c.enabled, percent: c.percent, startsAt: c.startsAt, endsAt: c.endsAt };
}
