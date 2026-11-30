"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { calendarMonth, shiftMonth, compactCalendarAmount } from "@/lib/pos/dbk122-calendar-core";
import { formatMoney } from "@/lib/money";

type DaySummary = {date:string;orders:number;revenue:number;deliveryPayables:number;moneyIn:number};
type Report = {orders:number;totalSales:number;moneyIn:number;byDate:DaySummary[];stockReview?:number};

function currentNairobiMonth() {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Nairobi",year:"numeric",month:"2-digit"}).formatToParts(new Date());
  const y=parts.find(x=>x.type==="year")?.value;
  const m=parts.find(x=>x.type==="month")?.value;
  return `${y}-${m}`;
}

export default function SalesCalendarReport({storeId}:{storeId:string}) {
  const [month,setMonth]=useState(currentNairobiMonth);
  const [report,setReport]=useState<Report|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [retry,setRetry]=useState(0);
  const range=useMemo(()=>calendarMonth(month),[month]);
  const days=useMemo(()=>new Map((report?.byDate||[]).map(x=>[x.date,x])),[report]);
  const selectedDay=selected?days.get(selected):null;

  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError("");setReport(null);setSelected(null);
    const qs=new URLSearchParams({period:"month",from:range.first,to:range.last});
    if(storeId)qs.set("store",storeId);
    void fetch(`/api/backoffice/pos/reports?${qs}`,{cache:"no-store",signal:controller.signal})
      .then(async r=>{
        const payload=await r.json().catch(()=>({})) as {report?:Report;message?:string;code?:string};
        if(!r.ok||!payload.report)throw Error(payload.message||`Calendar reporting unavailable (HTTP ${r.status})`);
        return payload.report;
      })
      .then(r=>{if(!controller.signal.aborted)setReport(r);})
      .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Calendar reporting unavailable");})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[range.first,range.last,storeId,retry]);

  return <section aria-label="Monthly sales calendar" className="min-w-0 w-full rounded-2xl border hairline bg-[var(--paper)] p-3 sm:p-5" style={{WebkitTextSizeAdjust:"100%",textSizeAdjust:"100%"}}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="flex items-center gap-2 text-base font-semibold"><CalendarDays size={18}/> Sales calendar</h3>
        <p className="mt-1 text-xs text-[var(--muted)]">Daily orders, verified business revenue and money received · Africa/Nairobi</p></div>
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <button aria-label="Previous month" type="button" onClick={()=>setMonth(m=>shiftMonth(m,-1))} className="rounded-full border hairline p-2"><ChevronLeft size={17}/></button>
        <span className="min-w-0 flex-1 text-center text-sm font-semibold sm:min-w-36">{new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-KE",{month:"long",year:"numeric",timeZone:"Africa/Nairobi"})}</span>
        <button aria-label="Next month" type="button" onClick={()=>setMonth(m=>shiftMonth(m,1))} className="rounded-full border hairline p-2"><ChevronRight size={17}/></button>
      </div>
    </header>
    {loading?<p role="status" className="mt-4 text-sm">Loading calendar…</p>:
      error?<div className="mt-4 rounded-lg border border-red-300 p-3 text-sm text-red-700"><p role="alert">{error} No financial totals were inferred.</p><button type="button" onClick={()=>setRetry(n=>n+1)} className="mt-2 min-h-10 rounded-lg border px-3 font-semibold">Retry calendar</button></div>:
      report&&<>
        {(report.stockReview||0)>0&&<p className="mt-3 rounded-lg border border-amber-300 p-3 text-xs text-amber-800">{report.stockReview} verified paid order(s) awaiting stock posting. Revenue is included; inventory and cost reconciliation remain provisional.</p>}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-[var(--paper-2)] p-3 text-xs">Revenue <strong className="mt-1 block min-w-0 break-words text-base tabular-nums [overflow-wrap:anywhere]">{formatMoney(report.totalSales)}</strong></div>
          <div className="rounded-xl bg-[var(--paper-2)] p-3 text-xs">Money in <strong className="mt-1 block min-w-0 break-words text-base tabular-nums [overflow-wrap:anywhere]">{formatMoney(report.moneyIn)}</strong></div>
          <div className="rounded-xl bg-[var(--paper-2)] p-3 text-xs">Orders <strong className="mt-1 block min-w-0 break-words text-base tabular-nums [overflow-wrap:anywhere]">{report.orders}</strong></div>
        </div>
        <p className="mt-4 text-xs text-[var(--muted)]">KES · Revenue above order count. Tap a day for full amounts. Compact figures are rounded for display only.</p>
        <div className="mt-1 grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1 text-center font-semibold text-[var(--muted)]" style={{fontSize:"clamp(9px,2.5vw,12px)"}}>
          {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><div key={d} className="py-2">{d}</div>)}
        </div>
        <div className="grid min-w-0 grid-cols-[repeat(7,minmax(0,1fr))] gap-1">
          {range.cells.map((cell,i)=>cell?<button key={cell.date} type="button" onClick={()=>setSelected(cell.date)}
            aria-label={`${cell.date}: ${days.get(cell.date)?.orders||0} orders; revenue ${formatMoney(days.get(cell.date)?.revenue||0)}`}
            aria-pressed={selected===cell.date}
            className={`min-w-0 w-full min-h-[64px] rounded-lg border p-1 text-left transition sm:min-h-24 sm:p-2 ${selected===cell.date?'border-[var(--brand-green)] bg-[var(--paper-2)]':'hairline hover:bg-[var(--paper-2)]'}`}>
            <span className="block font-semibold leading-tight" style={{fontSize:"clamp(10px,3vw,14px)"}}>{cell.day}</span>
            <span className="mt-1 block min-w-0 break-words tabular-nums leading-tight [overflow-wrap:anywhere] xl:hidden" style={{fontSize:"clamp(9px,2.3vw,12px)"}}>{compactCalendarAmount(days.get(cell.date)?.revenue||0)}</span>
            <span className="mt-1 hidden min-w-0 break-words text-xs tabular-nums leading-tight [overflow-wrap:anywhere] xl:block">{formatMoney(days.get(cell.date)?.revenue||0)}</span>
            <span className="mt-1 block min-w-0 break-words tabular-nums leading-tight text-[var(--muted)] [overflow-wrap:anywhere]" style={{fontSize:"clamp(9px,2.3vw,12px)"}}>{days.get(cell.date)?.orders||0}<span className="hidden xl:inline"> orders</span></span>
          </button>:<div key={`pad-${i}`} aria-hidden="true" className="min-h-[64px] sm:min-h-24"/>)}
        </div>
        {selected&&<div className="mt-3 rounded-lg border hairline bg-[var(--paper-2)] p-3 text-xs" role="status">
          <strong>{selected} · {selectedDay?.orders||0} orders</strong>
          <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">{[["Revenue",selectedDay?.revenue||0],["Money in",selectedDay?.moneyIn||0],["Delivery payable",selectedDay?.deliveryPayables||0]].map(([label,value])=><div key={String(label)} className="min-w-0"><dt className="text-[var(--muted)]">{label}</dt><dd className="break-words font-semibold tabular-nums [overflow-wrap:anywhere]">{formatMoney(Number(value))}</dd></div>)}</dl>
        </div>}
        <p className="mt-3 text-[11px] text-[var(--muted)]">Calendar cells reflect the selected month and store only. Days without records show zero. The report remains unavailable if any financial source fails; no source is silently excluded.</p>
      </>}
  </section>;
}
