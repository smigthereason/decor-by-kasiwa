"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, LoaderCircle, PackageCheck, RefreshCcw, Search, UserCheck, X } from "lucide-react";
import { formatMoney } from "@/lib/money";
import WhatsAppPackingItems from "./WhatsAppPackingItems";
import type {PackingLine} from "@/lib/whatsapp/dbk162-packing";

type Stage = "PRODUCTION" | "PACKAGING" | "DELIVERY";
type Job = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone?: string;
  deliveryLocation?: string;
  salesChannel: string;
  status: string;
  paymentStatus: string;
  total: number;
  amountPaid: number;
  orderDate?: string;
  fulfilmentStages: Stage[];
  currentFulfilmentStage: Stage;
  assignedStaffId?: string;
  assignedFulfilmentStaffName?: string;
  storeLocationId?: string;
  storeLocationName?: string;
  storeLocationCode?: string;
  items: Array<{ name: string; category?: string; quantity: number; image?: string }>;
};
type OnlineJob = {
  id: string; orderNumber: string; reference: string; customerName: string;
  storeLocationId: string; storeLocationName: string; orderDate: string;
  paymentStatus: string; status: string; stockReady: boolean;
  total: number; items: Array<{name:string;quantity:number}>;
  stage:Stage|null;assignedStaffId:string;assignedStaffName:string;
  channel?:'ONLINE'|'WHATSAPP'; packingItems?:PackingLine[]; fulfillmentMode?:'pickup'|'delivery'; deliveryLocation?:string; deliveryFee?:number;
};
const onlineTransitions: Record<string, {status:string;label:string}> = {
  paid: {status: "processing", label: "Start processing"},
  processing: {status: "ready_for_store", label: "Ready for store"},
  ready_for_store: {status: "picking", label: "Start packing"},
  picking: {status: "packed", label: "Mark packed"},
  packed: {status: "dispatched", label: "Dispatch for delivery"},
};
const onlineStatusLabel = (value: string) => value === "picking" ? "Packing" : value.replaceAll("_", " ");
type Staff = { _id: string; name: string; email: string; role: string; permissions?: string[]; assignedStoreId?: string; assignedStoreName?: string };
type StoreLocation = { _id: string; name: string; code?: string; locationType?: "MAIN" | "BRANCH" };
type Viewer = { role: string; customerId: string; stages: Stage[]; manager: boolean; assignedStoreId?: string; assignedStoreName?: string; storeLocked?: boolean };

const roleFor: Record<Stage, string> = {
  PRODUCTION: "PRODUCTION_STAFF",
  PACKAGING: "PACKAGING_STAFF",
  DELIVERY: "DELIVERY_STAFF",
};
const permissionFor: Record<Stage, string> = {
  PRODUCTION: "PRODUCTION",
  PACKAGING: "PACKAGING",
  DELIVERY: "DELIVERY",
};
const order: Stage[] = ["PRODUCTION", "PACKAGING", "DELIVERY"];
const stageLabel = (stage: Stage) => stage[0] + stage.slice(1).toLowerCase();

function kenyaDateKey(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export default function FulfilmentWorkflowPage({whatsappOnly=false}:{whatsappOnly?:boolean}={}) {
  const waApi=whatsappOnly?"/api/backoffice/whatsapp/workflow":"/api/backoffice/workflow/whatsapp";
  const [jobs, setJobs] = useState<Job[]>([]);
  const [onlineJobs, setOnlineJobs] = useState<OnlineJob[]>([]);
  const [whatsappJobs, setWhatsappJobs] = useState<OnlineJob[]>([]);
  const [whatsappEnabled,setWhatsappEnabled] = useState(false);
  const [whatsappWarning,setWhatsappWarning] = useState('');
  const [whatsappSynced,setWhatsappSynced] = useState(false);
  const [onlineWarning, setOnlineWarning] = useState("");
  const [onlineAssignmentsEnabled,setOnlineAssignmentsEnabled]=useState(false);
  const [onlineSelectedStaff,setOnlineSelectedStaff]=useState<Record<string,string>>({});
  const [staff, setStaff] = useState<Staff[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [currentAssignments, setCurrentAssignments] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [message, setMessage] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [appliedDateRange, setAppliedDateRange] = useState({ from: "", to: "" });
  const [storeLocations, setStoreLocations] = useState<StoreLocation[]>([]);
  const [storeFilter, setStoreFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState<"ALL"|"ONLINE"|"POS"|"WHATSAPP">(whatsappOnly?"WHATSAPP":"ALL");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (storeFilter) params.set("store", storeFilter);
      const response = await fetch(`${whatsappOnly?waApi:"/api/backoffice/workflow"}${params.size ? `?${params.toString()}` : ""}`, { cache: "no-store" });
      const payload = await response.json() as { orders?: Job[]; onlineOrders?: OnlineJob[]; whatsappOrders?: OnlineJob[]; whatsappEnabled?:boolean; whatsappWarning?:string; onlineWarning?: string; onlineAssignmentsEnabled?:boolean; availableStaff?: Staff[]; storeLocations?: StoreLocation[]; viewer?: Viewer; message?: string };
      if (!response.ok) throw new Error(payload.message || "Unable to load workflow.");
      setJobs(payload.orders || []);
      setOnlineJobs(payload.onlineOrders || []);
      setWhatsappJobs(payload.whatsappOrders || []);
      setWhatsappEnabled(payload.whatsappEnabled === true);
      setWhatsappWarning(payload.whatsappWarning || '');
      setOnlineWarning(payload.onlineWarning || "");
      setOnlineAssignmentsEnabled(payload.onlineAssignmentsEnabled===true);
      setStaff(payload.availableStaff || []);
      setStoreLocations(payload.storeLocations || []);
      setViewer(payload.viewer || null);
      if (payload.viewer?.storeLocked && payload.viewer.assignedStoreId && storeFilter !== payload.viewer.assignedStoreId) {
        setStoreFilter(payload.viewer.assignedStoreId);
      }
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to load workflow.");
    } finally {
      setLoading(false);
    }
  }, [storeFilter,whatsappOnly,waApi]);

  useEffect(() => { void load(); }, [load]);
  // Idempotent workflow-number registration, only for already provider-verified
  // and stock-committed WhatsApp purchases. No payment or stock write occurs.
  useEffect(() => {
    if (!whatsappEnabled || !viewer?.manager || whatsappSynced) return;
    setWhatsappSynced(true);
    void fetch(waApi,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'sync'}),
    }).then(async response=>{
      const result=await response.json() as {message?:string};
      if(!response.ok)throw Error(result.message || 'Unable to load WhatsApp orders');
      await load();
    }).catch(error=>setMessage(error instanceof Error?error.message:'WhatsApp orders could not be synchronized'));
  },[whatsappEnabled,viewer?.manager,whatsappSynced,load,waApi]);

  async function refreshWorkspace(){
    if(whatsappOnly&&whatsappEnabled&&viewer?.manager){
      setLoading(true);
      try{const r=await fetch(waApi,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'sync'})});if(!r.ok)throw new Error('WhatsApp order registration could not be confirmed.');}
      catch(error){setMessage(error instanceof Error?error.message:'Unable to refresh WhatsApp orders');}
    }
    await load();
  }
  function nextStage(job: Job) {
    const index = order.indexOf(job.currentFulfilmentStage);
    return order.slice(index + 1).find((stage) => job.fulfilmentStages.includes(stage));
  }

  function candidates(stage: Stage | undefined, storeLocationId?: string) {
    if (!stage) return [];
    return staff.filter((item) =>
      (item.role === roleFor[stage] || item.permissions?.includes(permissionFor[stage])) &&
      (!storeLocationId || !item.assignedStoreId || item.assignedStoreId === storeLocationId),
    );
  }

  function applyDateRange() {
    setMessage("");
    if (!dateFrom || !dateTo) {
      setMessage("Select both From and To dates before filtering fulfilment orders.");
      return;
    }
    if (dateFrom > dateTo) {
      setMessage("The fulfilment From date cannot be after the To date.");
      return;
    }
    setAppliedDateRange({ from: dateFrom, to: dateTo });
  }

  function clearDateRange() {
    setDateFrom("");
    setDateTo("");
    setAppliedDateRange({ from: "", to: "" });
    setMessage("");
  }

  async function assignCurrent(job: Job) {
    const staffId = currentAssignments[job.id];
    if (!staffId) {
      setMessage(`Select an available ${stageLabel(job.currentFulfilmentStage).toLowerCase()} staff member first.`);
      return;
    }
    setSaving(`assign-${job.id}`);
    setMessage("");
    try {
      const response = await fetch(`/api/backoffice/workflow/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assign_current", staffId }),
      });
      const payload = await response.json() as { message?: string };
      if (!response.ok) throw new Error(payload.message || "Unable to assign workflow job.");
      setMessage(`${job.orderNumber} assigned to ${stageLabel(job.currentFulfilmentStage).toLowerCase()}.`);
      await load();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to assign workflow job.");
    } finally {
      setSaving("");
    }
  }

  async function complete(job: Job) {
    const next = nextStage(job);
    if (next && !assignments[job.id]) {
      setMessage(`Select an available ${next.toLowerCase()} staff member first.`);
      return;
    }
    setSaving(job.id);
    setMessage("");
    try {
      const response = await fetch(`/api/backoffice/workflow/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nextStaffId: next ? assignments[job.id] : undefined }),
      });
      const payload = await response.json() as { message?: string };
      if (!response.ok) throw new Error(payload.message || "Unable to complete stage.");
      setMessage(next ? `${job.currentFulfilmentStage.toLowerCase()} completed and assigned to ${next.toLowerCase()}.` : "Final workflow stage completed.");
      await load();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to complete workflow stage.");
    } finally {
      setSaving("");
    }
  }

  async function assignOnline(job:OnlineJob) {
    const staffId=onlineSelectedStaff[job.id];
    if(!job.stage||!staffId){setMessage('Select an eligible staff member for this stage.');return;}
    setSaving(`online-assign-${job.id}`);setMessage('');
    try {
      const response=await fetch(job.channel==='WHATSAPP'
        ? waApi : '/api/backoffice/workflow/online',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'assign',orderId:job.id,stage:job.stage,staffId})
      });
      const payload=await response.json() as {message?:string};
      if(!response.ok)throw Error(payload.message||'Assignment failed');
      setMessage(`${job.orderNumber}: staff assigned to ${job.stage.toLowerCase()}.`);await load();
    } catch(error){setMessage(error instanceof Error?error.message:'Staff assignment failed');}
    finally{setSaving('');}
  }

  // All stages go through the assignment-guarded Neon transaction; stock and payments are untouched.
  async function advanceOnline(job: OnlineJob) {
    const next=job.channel==='WHATSAPP'
      ? (job.stage==='PRODUCTION' ? {status:'PACKAGING',label:'Complete production'}
        : job.stage==='PACKAGING' ? {status:'DELIVERY',label:'Complete packing'}
        : job.stage==='DELIVERY' ? {status:'DONE',label:job.fulfillmentMode==='delivery'?'Confirm delivery / handover':'Confirm collection / handover'} : undefined)
      : onlineTransitions[job.status];
    if (!next || !job.stockReady) return;
    if ((next.status === "dispatched" || next.status==='DONE') &&
        !window.confirm(`Confirm the order has actually been handed over or dispatched: ${job.orderNumber}?`)) return;
    setSaving(`online-${job.id}`);
    setMessage("");
    try {
      const response=await fetch(job.channel==='WHATSAPP'
        ? waApi : '/api/backoffice/workflow/online',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'advance',orderId:job.id,stage:job.stage}),
      });
      const result = await response.json() as {message?:string};
      if (!response.ok) throw new Error(result.message || `Unable to move ${job.orderNumber} to ${next.status}`);
      setMessage(`${job.orderNumber}: ${next.label}`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Online order transition failed.");
    } finally { setSaving(""); }
  }

  const visibleStages = viewer?.manager ? order : order.filter((stage) => viewer?.stages?.includes(stage));
  const normalizedOrderSearch = orderSearch.trim().toLowerCase();
  // One workflow: combine the existing commerce jobs and the paid online jobs
  // visually by their actual staff stage. Each retains its own guarded writer.
  const legacyMatchesChannel = (job:Job) => {
    const channel = String(job.salesChannel || "").toUpperCase();
    if (channelFilter === "ALL") return true;
    if (channelFilter === "WHATSAPP") return /WHATSAPP|\bWA\b|WTP/.test(channel);
    if (channelFilter === "POS") return /POS|IN.STORE|STORE/.test(channel);
    return /ONLINE|ECOM|WEB|PAYSTACK/.test(channel);
  };
  const visibleOnlineJobs = (whatsappOnly?whatsappJobs:[...onlineJobs,...whatsappJobs]).filter((job) =>
    (channelFilter === "ALL" || channelFilter === (job.channel||'ONLINE')) &&
    (!normalizedOrderSearch || `${job.orderNumber} ${job.reference} ${job.customerName}`.toLowerCase().includes(normalizedOrderSearch)) &&
    (!appliedDateRange.from || !appliedDateRange.to || (() => {
      const key = kenyaDateKey(job.orderDate);
      return key >= appliedDateRange.from && key <= appliedDateRange.to;
    })()),
  );
  const grouped = visibleStages.map((stage) => ({
    stage,
    jobs: jobs.filter((job) =>
      job.currentFulfilmentStage === stage && legacyMatchesChannel(job) &&
      (!normalizedOrderSearch || `${job.orderNumber} ${job.customerName}`.toLowerCase().includes(normalizedOrderSearch)) &&
      (!appliedDateRange.from || !appliedDateRange.to || (() => {
        const key = kenyaDateKey(job.orderDate);
        return key >= appliedDateRange.from && key <= appliedDateRange.to;
      })()),
    ),
    onlineJobs: visibleOnlineJobs.filter((job) => job.stage === stage),
  }));
  const matchedJobs = grouped.reduce((total, group) => total + group.jobs.length + group.onlineJobs.length, 0);

  return (
    <div className="min-h-full bg-[var(--paper-2)] p-4 sm:p-6 lg:p-8">
      <div className="mx-auto w-full max-w-[1600px]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="kicker text-[var(--muted)]">Operations</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">{whatsappOnly?"WhatsApp Fulfilment":"Fulfilment Workflow"}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              {whatsappOnly?"Verified, stock-committed WhatsApp orders only. Assign, prepare, pack and hand over from this dedicated workspace.":"Website and store orders share one stage-based workflow. WhatsApp has a dedicated workspace; existing orders remain visible here for compatibility."}
            </p>
          </div>
          <button onClick={() => void refreshWorkspace()} disabled={loading||Boolean(saving)} className="inline-flex min-h-10 w-fit shrink-0 items-center gap-2 rounded-full border hairline bg-white px-4 py-2 text-xs">
            <RefreshCcw size={14} />Refresh
          </button>
        </div>

        <div className="mt-5 rounded-2xl border hairline bg-white p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <UserCheck size={18} className="mt-0.5 shrink-0 text-[var(--brand-green)]" />
            <div>
              <p className="text-xs font-semibold">How a workflow starts</p>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                {whatsappOnly?"Only verified, stock-committed WhatsApp orders enter this workflow. Supervisors assign each stage; assigned employees complete their own jobs. Collection or dispatch must be confirmed before completion.":viewer?.manager
                  ? "A paid POS or online sale enters this queue automatically when its product category has fulfilment stages. Assign the first active stage to a staff member; after that, each team completes its stage and assigns the next team."
                  : "A paid sale enters the workflow automatically. A manager assigns the first required stage, and only jobs assigned to you appear here. Complete your stage, then assign the next required team when prompted."}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 rounded-2xl border hairline bg-white p-4 sm:p-5">
          <label htmlFor="fulfilment-order-search" className="text-xs font-semibold">Find and filter orders</label>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">Search active orders by order number or customer, or filter by channel and date.</p>
          <div className="relative mt-3">
            <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              id="fulfilment-order-search"
              type="search"
              value={orderSearch}
              onChange={(event) => setOrderSearch(event.target.value)}
              placeholder="Search e.g. DBK-COM-1234-2026"
              autoComplete="off"
              className="min-h-12 w-full rounded-xl border hairline bg-[var(--paper)] py-3 pl-11 pr-12 text-sm outline-none transition focus:border-[var(--brand-green)]"
            />
            {orderSearch && (
              <button
                type="button"
                onClick={() => setOrderSearch("")}
                aria-label="Clear order search"
                className="absolute right-2 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-[var(--muted)] hover:bg-white hover:text-[var(--ink)]"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_auto] xl:items-end">
            <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Store / location
              <span className="relative block">
                <select value={storeFilter} disabled={Boolean(viewer?.storeLocked)} onChange={(event) => setStoreFilter(event.target.value)} className="min-h-11 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-70">
                  <option value="">All stores / unassigned</option>
                  {storeLocations.map((location) => <option key={location._id} value={location._id}>{location.name}{location.code ? ` · ${location.code}` : ""}</option>)}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              </span>
            </label>
            {!whatsappOnly&&<label className="grid gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Sales channel
              <select value={channelFilter} onChange={(event) => setChannelFilter(event.target.value as typeof channelFilter)}
                className="min-h-11 rounded-lg border hairline bg-[var(--paper)] px-3 text-xs font-normal normal-case text-[var(--ink)]">
                <option value="ALL">All channels</option>
                <option value="POS">In-store / POS</option>
                <option value="ONLINE">Online</option>
                <option value="WHATSAPP">WhatsApp (legacy view)</option>
              </select>
            </label>}
            <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">From<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="min-h-11 rounded-lg border hairline bg-[var(--paper)] px-3 text-xs font-normal normal-case text-[var(--ink)]" /></label>
            <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">To<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="min-h-11 rounded-lg border hairline bg-[var(--paper)] px-3 text-xs font-normal normal-case text-[var(--ink)]" /></label>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={applyDateRange} className="min-h-11 rounded-full bg-[var(--brand-green)] px-4 text-[9px] font-semibold uppercase tracking-[0.05em] text-white">Apply dates</button>{(appliedDateRange.from || appliedDateRange.to) && <button type="button" onClick={clearDateRange} className="min-h-11 rounded-full border hairline px-4 text-[9px] font-semibold uppercase tracking-[0.05em]">Clear dates</button>}</div>
          </div>
          {(normalizedOrderSearch || appliedDateRange.from) && (
            <p className="mt-3 text-[11px] text-[var(--muted)]">
              {matchedJobs === 0 ? "No active fulfilment orders match the selected filters." : `${matchedJobs} matching ${matchedJobs === 1 ? "order" : "orders"}`}{appliedDateRange.from ? ` · ${appliedDateRange.from} to ${appliedDateRange.to}` : ""}
            </p>
          )}
        </div>

        {message && <p className="mt-5 break-words rounded-xl border hairline bg-white p-3 text-xs">{message}</p>}

        {onlineWarning && <p role="alert" className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">{onlineWarning}</p>}
        {whatsappOnly && whatsappWarning && <p role="alert" className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">{whatsappWarning}</p>}

        {loading ? (
          <div className="mt-8"><LoaderCircle className="animate-spin" /></div>
        ) : grouped.length === 0 ? (
          <div className="mt-6 rounded-2xl border hairline bg-white p-6 text-sm text-[var(--muted)]">No fulfilment stages are assigned to this account.</div>
        ) : (
          <div className={`mt-6 grid gap-4 sm:gap-5 ${grouped.length === 1 ? "grid-cols-1" : "md:grid-cols-2 2xl:grid-cols-3"}`}>
            {grouped.map((group) => (
              <section key={group.stage} className="min-w-0 rounded-2xl border hairline bg-white p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><PackageCheck size={16} className="shrink-0" />{stageLabel(group.stage)}</h2>
                  <span className="shrink-0 rounded-full bg-[var(--brand-green)]/10 px-2 py-1 text-[10px] font-semibold text-[var(--brand-green)]">{group.jobs.length + group.onlineJobs.length}</span>
                </div>
                <div className="mt-4 space-y-3">
                  {group.jobs.length === 0 && group.onlineJobs.length === 0 ? (
                    <p className="rounded-xl bg-[var(--paper)] p-4 text-xs text-[var(--muted)]">No jobs waiting.</p>
                  ) : group.jobs.map((job) => {
                    const next = nextStage(job);
                    const nextOptions = candidates(next, job.storeLocationId);
                    const currentOptions = candidates(job.currentFulfilmentStage, job.storeLocationId);
                    const needsInitialAssignment = viewer?.manager && !job.assignedStaffId;
                    return (
                      <article key={job.id} className="min-w-0 rounded-xl border hairline bg-[var(--paper)] p-3.5 sm:p-4">
                        <div className="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-start min-[420px]:justify-between">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold">{job.orderNumber}</p>
                            <p className="mt-1 break-words text-[11px] text-[var(--muted)]">{job.customerName} · {job.salesChannel}</p>
                            <p className="mt-1 text-[10px] font-medium text-[var(--brand-green)]">{job.storeLocationName || "Unassigned store"}</p>
                          </div>
                          <span className="shrink-0 text-xs font-semibold">{formatMoney(job.total)}</span>
                        </div>
                        <div className="mt-3 space-y-2">
                          {job.items.map((item, itemIndex) => (
                            <div key={`${job.id}-${itemIndex}-${item.name}`} className="flex items-center gap-3 rounded-lg border hairline bg-white p-2">
                              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-[var(--paper-2)]">
                                {item.image ? (
                                  <Image src={item.image} alt={item.name} fill sizes="56px" className="object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-[9px] font-semibold uppercase text-[var(--muted)]">No image</div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold leading-5">{item.quantity}× {item.name}</p>
                                {item.category && <p className="mt-0.5 text-[10px] text-[var(--muted)]">{item.category}</p>}
                              </div>
                            </div>
                          ))}
                        </div>
                        {job.assignedFulfilmentStaffName && <p className="mt-2 break-words text-[10px] font-semibold uppercase tracking-wide">Assigned: {job.assignedFulfilmentStaffName}</p>}

                        {needsInitialAssignment ? (
                          <div className="mt-3 grid gap-2">
                            <select
                              value={currentAssignments[job.id] || ""}
                              onChange={(event) => setCurrentAssignments((current) => ({ ...current, [job.id]: event.target.value }))}
                              className="min-h-11 w-full min-w-0 rounded-lg border hairline bg-white px-3 text-xs"
                            >
                              <option value="">Assign {stageLabel(job.currentFulfilmentStage).toLowerCase()} staff</option>
                              {currentOptions.map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}
                            </select>
                            <button
                              disabled={saving === `assign-${job.id}`}
                              onClick={() => void assignCurrent(job)}
                              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand-green)] px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {saving === `assign-${job.id}` ? <LoaderCircle size={14} className="animate-spin" /> : <UserCheck size={14} />}
                              Assign first stage
                            </button>
                          </div>
                        ) : (
                          <>
                            {next && (
                              <select
                                value={assignments[job.id] || ""}
                                onChange={(event) => setAssignments((current) => ({ ...current, [job.id]: event.target.value }))}
                                className="mt-3 min-h-11 w-full min-w-0 rounded-lg border hairline bg-white px-3 text-xs"
                              >
                                <option value="">Assign next: {next.toLowerCase()}</option>
                                {nextOptions.map((person) => <option key={person._id} value={person._id}>{person.name}</option>)}
                              </select>
                            )}
                            <button
                              disabled={saving === job.id}
                              onClick={() => void complete(job)}
                              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand-green)] px-3 py-2.5 text-center text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {saving === job.id ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                              <span>{next ? `Complete & send to ${next.toLowerCase()}` : "Mark stage complete"}</span>
                            </button>
                          </>
                        )}
                      </article>
                    );
                  })}
              {group.onlineJobs.map((job) => {
                const next = job.channel==='WHATSAPP'
                  ? (job.stage==='PRODUCTION' ? {status:'PACKAGING',label:'Complete production'}
                    : job.stage==='PACKAGING' ? {status:'DELIVERY',label:'Complete packing'}
                    : job.stage==='DELIVERY' ? {status:'DONE',label:job.fulfillmentMode==='delivery'?'Confirm delivery / handover':'Confirm collection / handover'} : undefined)
                  : onlineTransitions[job.status];
                return <article key={job.id} className="rounded-xl border hairline bg-[var(--paper)] p-4">
                  <p className="break-all text-sm font-semibold">{job.orderNumber} <span className="text-[10px] font-normal">· {job.channel==='WHATSAPP'?'WhatsApp':'Online'}</span></p>
                  <p className="mt-1 break-all text-[10px] text-[var(--muted)]">Payment reference: {job.reference}</p>
                  <p className="mt-2 text-xs">{job.customerName} · {job.storeLocationName || "Unassigned store"}</p>
                  <p className="mt-1 text-xs font-semibold">{formatMoney(job.total)} · {onlineStatusLabel(job.status)}</p>
                  {job.channel==='WHATSAPP' && <p className="mt-2 text-xs font-semibold break-words">{job.fulfillmentMode==='delivery'?`Standard delivery: ${job.deliveryLocation} · ${formatMoney(job.deliveryFee??0)}`:'Store collection'}</p>}
                  <div className="mt-2 text-xs text-[var(--muted)]">{whatsappOnly?<WhatsAppPackingItems items={job.packingItems} compact/>:job.items.map((item, i) => <p key={i}>{item.quantity}× {item.name}</p>)}</div>
                  {job.stage && <p className="mt-2 text-xs font-semibold">{stageLabel(job.stage)} · {job.assignedStaffName || 'Unassigned'}</p>}
                  {viewer?.manager && job.stage && (job.channel==='WHATSAPP'?whatsappEnabled:onlineAssignmentsEnabled) && job.stockReady && <div className="mt-3 flex flex-wrap items-center gap-2">
                    <select aria-label={`Assign ${job.stage.toLowerCase()} staff`} value={onlineSelectedStaff[job.id] || job.assignedStaffId || ''}
                      onChange={(event)=>setOnlineSelectedStaff(current=>({...current,[job.id]:event.target.value}))}
                      className="min-h-10 min-w-32 flex-1 rounded-lg border hairline bg-white px-2 text-xs">
                      <option value="">Select {job.stage.toLowerCase()} staff</option>
                      {candidates(job.stage || undefined,job.storeLocationId).map(person=><option key={person._id} value={person._id}>{person.name}</option>)}
                    </select>
                    <button type="button" disabled={Boolean(saving)} onClick={()=>void assignOnline(job)}
                      className="min-h-10 rounded-lg border hairline px-3 text-xs font-semibold">Assign staff</button>
                  </div>}
                  {!job.stockReady ? (
                    <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Payment received, but stock needs reconciliation. Do not dispatch.</p>
                  ) : next && (job.channel==='WHATSAPP'?whatsappEnabled:onlineAssignmentsEnabled) && Boolean(job.assignedStaffId) ? (
                    <button type="button" disabled={Boolean(saving)} onClick={() => void advanceOnline(job)} className="mt-4 min-h-10 rounded-lg bg-[var(--brand-green)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving === `online-${job.id}` ? "Updating…" : next.label}</button>
                  ) : <p className="mt-3 text-xs text-[var(--muted)]">{next ? "Assign the current stage before processing." : "Dispatched; awaiting delivery confirmation."}</p>}
                </article>;
              })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
