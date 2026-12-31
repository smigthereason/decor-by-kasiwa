import { NextResponse } from "next/server";
import { getApiStaff } from "@/lib/auth/api-authorization";
import { configuredBulkPromotion } from "@/lib/dbk164-promotion-server";
import { readManagedCampaign, saveManagedCampaign } from "@/lib/dbk205-promotion-server";
import { campaignStatus, validateCampaignInput, type PromotionCampaign } from "@/lib/dbk205-promotion-core";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
async function snapshot() {
  const managed = await readManagedCampaign();
  const legacy = managed ? undefined : configuredBulkPromotion();
  const campaign: PromotionCampaign | null = managed || (legacy ? {
    enabled: true, percent: 10, startsAt: legacy.startsAt, endsAt: legacy.endsAt,
  } : null);
  const serverNow = Date.now();
  return { campaign, source: managed ? "admin" : legacy ? "legacy" : "none",
    status: campaignStatus(campaign, serverNow), serverNow };
}
export async function GET() {
  const staff = await getApiStaff(["ADMIN"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status, headers });
  try {
    return NextResponse.json(await snapshot(), { headers });
  } catch (error) {
    console.error("DBK205_PROMOTION_READ_FAILED", error);
    return NextResponse.json({ message: "Could not load promotion settings. Try again." }, { status: 503, headers });
  }
}
export async function PATCH(request: Request) {
  const staff = await getApiStaff(["ADMIN"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status, headers });
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ message: "Invalid promotion request." }, { status: 403, headers });
  }
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ message: "Invalid promotion request." }, { status: 400, headers }); }
  let campaign: PromotionCampaign;
  if (body && typeof body === "object" && "action" in body && body.action === "disable") {
    try {
      const current = (await snapshot()).campaign;
      if (!current) return NextResponse.json({ message: "No promotion is configured." }, { status: 400, headers });
      campaign = { ...current, enabled: false };
    } catch (error) {
      console.error("DBK205_PROMOTION_READ_FAILED", error);
      return NextResponse.json({ message: "Could not verify current promotion. Try again." }, { status: 503, headers });
    }
  } else {
    try { campaign = validateCampaignInput(body); }
    catch (error) { return NextResponse.json({ message: error instanceof Error ? error.message : "Invalid campaign." }, { status: 400, headers }); }
  }
  try {
    await saveManagedCampaign(campaign);
    const saved = await snapshot();
    if (saved.source !== "admin" || !saved.campaign) throw new Error("Promotion readback failed");
    return NextResponse.json(saved, { headers });
  } catch (error) {
    console.error("DBK205_PROMOTION_SAVE_FAILED", error);
    return NextResponse.json({ message: "Could not confirm the promotion was saved. Reload the current settings before retrying." }, { status: 503, headers });
  }
}
