"use client";

import { useEffect, useRef, useState } from "react";
import { calendarMonth } from "@/lib/pos/dbk122-calendar-core";

function currentMonthRange() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return calendarMonth(`${parts.find(p=>p.type === "year")?.value}-${parts.find(p=>p.type === "month")?.value}`);
}

type Result = { count: number; from: string; to: string };

/** On-demand, read-only view of the same verified report count. No extra initial report fetch. */
export default function InventoryStockPostingReview({ storeId, storeName }: { storeId: string; storeName: string }) {
  const [from, setFrom] = useState(()=>currentMonthRange().first);
  const [to, setTo] = useState(()=>currentMonthRange().last);
  const [result, setResult] = useState<Result|null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const latest = useRef<AbortController|null>(null);
  useEffect(()=>()=>latest.current?.abort(), []);

  async function check() {
    latest.current?.abort();
    setResult(null); setError("");
    if (!from || !to || from > to) { setError("Choose valid From and To dates."); return; }
    const controller = new AbortController(); latest.current = controller;
    setLoading(true);
    try {
      const query = new URLSearchParams({ period: "month", from, to });
      if (storeId) query.set("store", storeId);
      const response = await fetch(`/api/backoffice/pos/reports?${query}`, { cache: "no-store", signal: controller.signal });
      const payload = await response.json().catch(()=>({}));
      if (!response.ok || !Number.isSafeInteger(payload.report?.stockReview) || payload.report.stockReview < 0) throw new Error("Stock posting review is unavailable. No count has been inferred.");
      if (!controller.signal.aborted) setResult({ count: payload.report.stockReview, from, to });
    } catch {
      if (!controller.signal.aborted) setError("Stock posting review is unavailable. No count has been inferred. Try again.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <section id="stock-posting-review" aria-label="Stock posting review" className="scroll-mt-6 min-w-0 rounded-2xl border hairline bg-[var(--paper)] p-4 sm:p-5">
    <h2 className="text-sm font-semibold">Stock posting review</h2>
    <p className="mt-1 text-xs text-[var(--muted)]">Check paid sales awaiting inventory posting for a selected period. Revenue is included in reports; stock and cost reconciliation remain provisional until reviewed. This check does not adjust stock or payments.</p>
    <p className="mt-2 text-xs font-medium">{storeName} · Africa/Nairobi</p>
    <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
      <label className="grid min-w-0 gap-1 text-xs">From<input type="date" value={from} disabled={loading} onChange={e=>{setFrom(e.target.value);setResult(null);setError("");}} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs" /></label>
      <label className="grid min-w-0 gap-1 text-xs">To<input type="date" value={to} disabled={loading} onChange={e=>{setTo(e.target.value);setResult(null);setError("");}} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs" /></label>
      <button type="button" onClick={()=>void check()} disabled={loading} className="min-h-10 rounded-full border hairline px-4 text-xs font-semibold disabled:opacity-60">{loading?"Checking…":"Check stock posting"}</button>
    </div>
    {error&&<p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
    {result&&<div role="status" className={`mt-3 rounded-lg border p-3 text-xs ${result.count>0?"border-amber-300 text-amber-800":"hairline"}`}>
      <p className="font-semibold">{result.count>0?`${result.count} paid order(s) awaiting stock posting` : "No paid orders awaiting stock posting in this period."}</p>
      <p className="mt-1">{result.from} – {result.to}. {result.count>0?"Review the affected orders with the authorised inventory team before dispatch or stock adjustments.":"Count checked against the sales reporting sources."}</p>
    </div>}
  </section>;
}
