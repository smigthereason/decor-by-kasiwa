import "server-only";
import { serverClient } from "@/sanity/lib/serverClient";
import { configuredBulkPromotion } from "./dbk164-promotion-server";
import { bulkPromotionActive, type BulkPromotion } from "./product-pricing";
import { campaignPromotion, parseStoredCampaign, type PromotionCampaign } from "./dbk205-promotion-core";

/** Existing singleton used for admin-managed delivery and checkout settings.
 * No new environment variables, credentials, or database schema are required.
 */
export async function readManagedCampaign(): Promise<PromotionCampaign | null> {
  const raw = await serverClient.fetch<unknown>(
    '*[_type == "siteSettings" && _id == "siteSettings"][0].allProductsPromotion',
    {}, { cache: "no-store" },
  );
  return parseStoredCampaign(raw);
}

/** One authoritative snapshot per pricing operation. An explicitly disabled or
 * expired admin campaign supersedes the legacy env campaign; absence preserves
 * the old deployment behavior. Never silently revert on a failed settings read.
 */
export async function getConfiguredBulkPromotion(): Promise<BulkPromotion | undefined> {
  const campaign = await readManagedCampaign();
  return campaign ? campaignPromotion(campaign) : configuredBulkPromotion();
}

export function effectivePromotionEpoch(promotion: BulkPromotion | undefined, now = Date.now()): string {
  if (!promotion || !bulkPromotionActive(promotion, now)) return "off";
  if (promotion.percent !== undefined) return `dbk205:${promotion.percent}:${promotion.startsAt}:${promotion.endsAt}`;
  return `dbk164:${promotion.startsAt}:${promotion.endsAt}:${promotion.selected20Names?.length ? "dbk167-tier20-v1" : "base"}`;
}

export async function getPromotionCacheKey(): Promise<string> {
  return effectivePromotionEpoch(await getConfiguredBulkPromotion());
}

export async function saveManagedCampaign(campaign: PromotionCampaign): Promise<void> {
  const transaction = serverClient.transaction();
  transaction.createIfNotExists({ _id: "siteSettings", _type: "siteSettings", brandName: "Decor by Kasiwa" });
  transaction.patch("siteSettings", patch => patch.set({
    allProductsPromotion: { _type: "object", ...campaign, updatedAt: new Date().toISOString() },
  }));
  await transaction.commit({ visibility: "sync" });
}
