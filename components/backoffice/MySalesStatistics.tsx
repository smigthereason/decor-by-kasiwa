'use client';
import {useEffect,useState} from 'react';
import {formatKes} from '@/lib/operations/selectors';

type Sales={today:number;week:number;month:number;monthSales:number};
export default function MySalesStatistics(){
  const [sales,setSales]=useState<Sales|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  useEffect(()=>{let active=true;setError('');setSales(null);
    void fetch('/api/backoffice/staff/my-sales',{cache:'no-store'}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.message||'Unable to load sales totals.');if(active)setSales(data);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Unable to load sales totals.');});
    return ()=>{active=false;};
  },[refresh]);
  return <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="kicker text-[var(--muted)]">Personal performance</p><h2 className="mt-2 text-xl font-medium">My sales</h2></div><button type="button" onClick={()=>setRefresh(n=>n+1)} className="rounded-full border hairline px-4 py-2 text-xs font-semibold">Refresh</button></div>
    <p className="mt-2 text-xs text-[var(--muted)]">Your attributed paid POS merchandise sales, after recorded refunds, excluding delivery. Order-date totals in Nairobi time. Not a commission or salary calculation.</p>
    {error?<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>:!sales?<p role="status" className="mt-4 text-sm text-[var(--muted)]">Loading your sales…</p>:<div className="mt-5 grid gap-3 sm:grid-cols-3">{([['Today',sales.today],['This week',sales.week],['This month',sales.month]] as const).map(([label,value])=><div key={label} className="rounded-lg border hairline p-4"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-2 break-words text-xl font-semibold tabular-nums">{formatKes(value)}</p></div>)}<p className="sm:col-span-3 text-xs text-[var(--muted)]">{sales.monthSales} attributed paid sales this month. Online, WhatsApp and legacy sales without verified seller attribution are not included.</p></div>}
  </section>;
}
