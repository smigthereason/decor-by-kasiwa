import { NextResponse } from "next/server";

import { getApiStaff } from "@/lib/auth/api-authorization";
import { getPaymentReconciliation } from "@/lib/pos/operations";
import { dbk62ReadEnabled } from '@/lib/db/dbk62-pos-cutover';
import { dbk63ListReconciliation } from '@/lib/db/dbk63-financial-neon';

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER", "STORE_STAFF"]);
  if (!staff.ok) return NextResponse.json({ message: "Unauthorized." }, { status: staff.status });
  if ((staff.role === "MANAGER" || staff.role === "STORE_STAFF") && !staff.storeLocationId) return NextResponse.json({ message: "Manager must be assigned to a store." }, { status: 403 });
  const requestedStoreId = new URL(request.url).searchParams.get("store")?.trim() || undefined;
  const storeId = (staff.role === "MANAGER" || staff.role === "STORE_STAFF") ? staff.storeLocationId : requestedStoreId;
  let stage = "legacy-payments";
  try {
    const legacy=await getPaymentReconciliation(500,storeId);
    if (!dbk62ReadEnabled()) return NextResponse.json({payments:legacy},
      {headers:{'Cache-Control':'private, no-store'}});
    stage = "manual-pos-payments";
    const neon=await dbk63ListReconciliation(storeId);
    return NextResponse.json({payments:[...legacy,...neon]
      .sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),sources:['sanity','neon']},
      {headers:{'Cache-Control':'private, no-store'}});
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : "";
    const code = /exceeds \d+ (?:rows|records)|pagination required/i.test(detail) ? "RECONCILIATION_RANGE_LIMIT"
      : /Unknown\/unverifiable Neon ledger payment|Invalid Neon payment amount|ledger evidence|immutable receipt snapshot/i.test(detail) ? "RECONCILIATION_LEDGER_REVIEW"
      : /quota|plan_limit|compute.*(limit|suspend)|payment required/i.test(detail) ? "RECONCILIATION_SOURCE_QUOTA"
      : "RECONCILIATION_SOURCE_FAILED";
    console.error("[DBK188E] reconciliation unavailable", {stage, code});
    return NextResponse.json({code, message:"Payment reconciliation could not be loaded. No partial results returned. Contact support with code " + code + "."},
      {status:503,headers:{'Cache-Control':'private, no-store'}});
  }
}
