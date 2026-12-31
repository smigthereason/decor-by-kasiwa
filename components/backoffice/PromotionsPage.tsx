"use client";

import { useCallback, useEffect, useState } from "react";
import PageHeading from "@/components/backoffice/PageHeading";
import { campaignStatus, nairobiInputValue, nextNairobiMidnight, type PromotionCampaign } from "@/lib/dbk205-promotion-core";
import { promotionUnitPrice } from "@/lib/product-pricing";

type Snapshot = { campaign: PromotionCampaign | null; source: "admin" | "legacy" | "none"; serverNow: number };
const fieldClass = "block w-full min-w-0 rounded-lg border border-[var(--ink)]/15 bg-[var(--paper)] px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-green)]";
const primaryClass = "rounded-lg bg-[var(--brand-green)] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50";
const secondaryClass = "rounded-lg border border-[var(--ink)]/20 px-5 py-3 text-sm font-semibold disabled:opacity-50";

export default function PromotionsPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [percent, setPercent] = useState("20");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [clock, setClock] = useState(0);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const receive = useCallback((data: Snapshot, resetForm: boolean) => {
    setSnapshot(data);
    setOffset(data.serverNow - Date.now());
    setClock(data.serverNow);
    if (resetForm) {
      const current = data.campaign;
      if (current && (data.source === "admin" || Date.parse(current.endsAt) > data.serverNow)) {
        setPercent(String(current.percent));
        setStartsAt(nairobiInputValue(Date.parse(current.startsAt)));
        setEndsAt(nairobiInputValue(Date.parse(current.endsAt)));
      } else {
        setStartsAt(nairobiInputValue(data.serverNow));
        setEndsAt(nextNairobiMidnight(data.serverNow));
      }
    }
  }, []);

  const load = useCallback(async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/backoffice/promotions", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Could not load promotions.");
      receive(body, true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load promotions."); }
    finally { setBusy(false); }
  }, [receive]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now() + offset), 1000);
    return () => window.clearInterval(timer);
  }, [offset]);

  async function save(enabled: boolean, disableOnly = false) {
    if (!snapshot || busy) return;
    if (enabled && !window.confirm(`Enable ${percent}% off all products for the selected Nairobi date and time?`)) return;
    if (disableOnly && !window.confirm("Disable the configured offer immediately?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/backoffice/promotions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(disableOnly ? { action: "disable" } : { enabled, percent: Number(percent), startsAt, endsAt }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || "Could not confirm the saved offer.");
      receive(body, true);
      setNotice(disableOnly || !enabled ? "Offer disabled." : "Offer saved successfully.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not confirm the saved offer."); }
    finally { setBusy(false); }
  }

  const status = campaignStatus(snapshot?.campaign ?? null, clock);
  const sample = promotionUnitPrice(1000, Number(percent));
  return (
    <div>
      <PageHeading eyebrow="Admin" title="Promotions" body="Schedule a store-wide percentage discount. Pricing updates automatically without a deployment." />
      <div className="mx-auto grid max-w-5xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_340px] lg:px-9">
        <form className="space-y-5 rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6"
          onSubmit={event => { event.preventDefault(); void save(true); }}>
          <div>
            <h2 className="text-lg font-semibold">All products</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">One campaign across website, POS and WhatsApp. Existing cheaper sale and wholesale prices are retained; discounts do not stack.</p>
          </div>
          <label className="block text-sm font-medium">Discount percentage (%)
            <input className={fieldClass + " mt-2"} type="number" min={1} max={99} step={1} required value={percent}
              disabled={busy || !snapshot} onChange={e => setPercent(e.target.value)} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">Starts (EAT)
              <input className={fieldClass + " mt-2"} type="datetime-local" required value={startsAt}
                disabled={busy || !snapshot} onChange={e => setStartsAt(e.target.value)} />
            </label>
            <label className="block text-sm font-medium">Ends (EAT)
              <input className={fieldClass + " mt-2"} type="datetime-local" required value={endsAt}
                disabled={busy || !snapshot} onChange={e => setEndsAt(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={secondaryClass} type="button" disabled={busy || !snapshot}
              onClick={() => { const now = Date.now() + offset; setStartsAt(nairobiInputValue(now)); setEndsAt(nextNairobiMidnight(now)); }}>Now until midnight</button>
          </div>
          <p className="text-sm text-[var(--muted)]">All times use Africa/Nairobi (UTC+3). The end time is exclusive.</p>
          <div className="flex flex-wrap gap-3 border-t hairline pt-5">
            <button className={primaryClass} type="submit" disabled={busy || !snapshot}>{busy ? "Working…" : "Save & enable offer"}</button>
            <button className={secondaryClass} type="button" disabled={busy || !snapshot} onClick={() => void save(false)}>Save disabled</button>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        </form>
        <aside className="space-y-4 self-start rounded-xl border hairline bg-[var(--paper)] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Saved campaign</h2>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-[var(--ink)]/5 text-[var(--muted)]"}`}>
              {snapshot ? status : "Loading"}
            </span>
          </div>
          {snapshot?.campaign ? <div className="space-y-2 text-sm">
            <p className="text-3xl font-semibold">{snapshot.campaign.percent}% off</p>
            <p>Starts: {nairobiInputValue(Date.parse(snapshot.campaign.startsAt)).replace("T", " ")} EAT</p>
            <p>Ends: {nairobiInputValue(Date.parse(snapshot.campaign.endsAt)).replace("T", " ")} EAT</p>
            {snapshot.source === "legacy" && <p className="text-[var(--muted)]">Legacy campaign. Saving here replaces its configuration.</p>}
          </div> : <p className="text-sm text-[var(--muted)]">No previous campaign saved.</p>}
          <div className="border-t hairline pt-4">
            <p className="text-xs font-medium text-[var(--muted)]">Price preview</p>
            <p className="mt-2 flex items-baseline gap-3"><span className="text-sm line-through text-[var(--muted)]">KES 1,000</span><span className="text-xl font-semibold">KES {sample.toLocaleString("en-KE")}</span></p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={secondaryClass} type="button" disabled={busy || !snapshot} onClick={() => void load()}>Reload</button>
            <button className={secondaryClass} type="button" disabled={busy || !snapshot?.campaign?.enabled} onClick={() => void save(false, true)}>Disable now</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
