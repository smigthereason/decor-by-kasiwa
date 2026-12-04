import { NextResponse } from "next/server";
import { getApiStaff } from "@/lib/auth/api-authorization";
import { getSalesReport } from "@/lib/pos/operations";
import { dbk62CutoverRequested } from "@/lib/db/dbk62-pos-cutover";
import { dbk75NeonReportsRequested } from "@/lib/pos/dbk75-neon-report";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

// Inventory staff may see a stock-posting count, not the financial report.
export async function GET(request: Request) {
  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status, headers });
  if (staff.role === "MANAGER" && !staff.storeLocationId) return NextResponse.json({ message: "Assign a store before checking stock posting." }, { status: 403, headers });
  if (dbk62CutoverRequested() && !dbk75NeonReportsRequested()) return NextResponse.json({ message: "Stock posting review is unavailable." }, { status: 503, headers });
  const params = new URL(request.url).searchParams;
  const from = params.get("from")?.trim();
  const to = params.get("to")?.trim();
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return NextResponse.json({ message: "Choose valid From and To dates." }, { status: 400, headers });
  const storeId = staff.role === "MANAGER" ? staff.storeLocationId : (params.get("store")?.trim() || undefined);
  try {
    const report = await getSalesReport("month", { from, to, storeId });
    const count = report.stockReview;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw new Error("STOCK_REVIEW_COUNT_UNAVAILABLE");
    return NextResponse.json({ stockReview: count }, { headers });
  } catch {
    console.error("[DBK188] stock posting review unavailable");
    return NextResponse.json({ message: "Stock posting review is unavailable. No count has been inferred." }, { status: 503, headers });
  }
}
