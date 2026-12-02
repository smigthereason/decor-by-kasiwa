'use client';
import {useEffect,useState} from 'react';
import {formatKes} from '@/lib/operations/selectors';
import {shiftMonth} from '@/lib/pos/dbk122-calendar-core';

type Sales={today:number;week:number;month:number;monthSales:number;monthPeriod:string};
function currentNairobiMonth(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit'}).formatToParts(new Date());
  return `${parts.find(p=>p.type==='year')?.value}-${parts.find(p=>p.type==='month')?.value}`;
}
export default function MySalesStatistics(){
  // Null follows the current Nairobi month; explicitly selected months stay fixed.
  const [selected,setSelected]=useState<string|null>(null);
  const current=currentNairobiMonth(),month=selected??current;
  const monthLabel=new Intl.DateTimeFormat('en-KE',{month:'long',year:'numeric',timeZone:'Africa/Nairobi'}).format(new Date(`${month}-15T12:00:00Z`));
  const [sales,setSales]=useState<Sales|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  useEffect(()=>{const controller=new AbortController();setError('');setSales(null);
    void fetch(`/api/backoffice/staff/my-sales?${new URLSearchParams({month})}`,{cache:'no-store',signal:controller.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.message||'Unable to load sales totals.');if(data.monthPeriod!==month)throw Error('Sales period mismatch. Please refresh.');if(!controller.signal.aborted)setSales(data);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Unable to load sales totals.');});
    return ()=>controller.abort();
  },[month,refresh]);
  return <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="kicker text-[var(--muted)]">Personal performance</p><h2 className="mt-2 text-xl font-medium">My sales</h2></div><button type="button" onClick={()=>setRefresh(n=>n+1)} className="rounded-full border hairline px-4 py-2 text-xs font-semibold">Refresh</button></div>
    <p className="mt-2 text-xs text-[var(--muted)]">Your attributed paid POS merchandise sales, after recorded refunds, excluding delivery. Order-date totals in Nairobi time. Not a commission or salary calculation.</p>
    <div className="mt-4 flex flex-wrap items-end gap-2">
      <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold">Sales month<input type="month" value={month} min="2000-01" max={current} onChange={e=>{const value=e.target.value;if(/^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&value>='2000-01'&&value<=current)setSelected(value);}} className="min-h-10 max-w-full rounded-lg border hairline bg-[var(--paper)] px-3 py-2"/></label>
      <button type="button" disabled={month<='2000-01'} onClick={()=>setSelected(shiftMonth(month,-1))} className="min-h-10 rounded-lg border hairline px-3 text-xs font-semibold disabled:opacity-40">Previous month</button>
      <button type="button" disabled={month>=current} onClick={()=>setSelected(shiftMonth(month,1))} className="min-h-10 rounded-lg border hairline px-3 text-xs font-semibold disabled:opacity-40">Next month</button>
      <button type="button" onClick={()=>setSelected(null)} className="min-h-10 rounded-lg border hairline px-3 text-xs font-semibold">Current month</button>
    </div>
    <p className="mt-2 text-xs text-[var(--muted)]">Selected month: <strong>{monthLabel}</strong>. Today and This week always show current activity.</p>
    {error?<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>:!sales||sales.monthPeriod!==month?<p role="status" className="mt-4 text-sm text-[var(--muted)]">Loading your sales…</p>:<div className="mt-5 grid gap-3 sm:grid-cols-3">{([['Today',sales.today],['This week',sales.week],[monthLabel,sales.month]] as const).map(([label,value])=><div key={label} className="rounded-lg border hairline p-4"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-2 break-words text-xl font-semibold tabular-nums">{formatKes(value)}</p></div>)}<p className="sm:col-span-3 text-xs text-[var(--muted)]">{sales.monthSales} attributed paid sales in {monthLabel}. Online, WhatsApp and legacy sales without verified seller attribution are not included.</p></div>}
  </section>;
}
