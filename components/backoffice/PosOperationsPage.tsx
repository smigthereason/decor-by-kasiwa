"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ClipboardList, CreditCard, FileClock, HandCoins, ReceiptText, RefreshCcw, RotateCcw, Search, WalletCards } from "lucide-react";

import ExternalTillReconciliation from "@/components/backoffice/ExternalTillReconciliation";
import ExportButtons from "@/components/backoffice/ExportButtons";
import IndependentSalesReports from "@/components/backoffice/IndependentSalesReports";
import SalesCalendarReport from "@/components/backoffice/SalesCalendarReport";
import { formatMoney } from "@/lib/money";
import { formatPosPaymentAmount } from "@/lib/pos/manual-payment";
import { reconciliationChannel as reconciliationChannelOf, reconciliationChannelLabels, reconciliationMethod } from "@/lib/pos/dbk188f-payment-channels";
import { EXPENSE_TYPES, expenseReportDates, expenseReportWindow, expenseLedgerOptions, filterExpenses } from "@/lib/pos/dbk153-expenditure-core";

type Tab = "history" | "reports" | "receivables" | "expenses" | "reconciliation" | "audit";
type HistoryOrder = {
  id: string; orderNumber: string; receiptNumber: string; customerName: string; customerPhone: string; customerEmail: string;
  salesChannel: "ONLINE" | "POS" | "WHATSAPP"; stockState?:string; soldByName: string; soldAt: string; paymentStatus: string; paymentChannel: string;
  storeLocationId?: string; storeLocationName?: string;
  subtotal: number; discountAmount: number; deliveryFee: number; deliveryLocation: string; total: number; amountPaid: number; amountReceived?: number; overpaidAmount?: number; balanceDue: number; cashTendered: number; cashChangeDue: number; refundedAmount: number;
  paymentReference: string; paymentProvider: string; providerReceiptNumber: string; pendingRefundAmount?:number;
  lineItems: Array<{ productId: string; name: string; variantId?: string; quantity: number; unitPrice: number }>;
};
type Report = {
  period: "day" | "week" | "month" | "custom"; start: string; end: string; totalSales: number; moneyIn: number; excessReceived?: number; deliveryPayables: number; onlineSales: number; posSales: number; whatsappSales?:number; whatsappStockReview?:number; stockReview?:number; manualPayments: number; mpesaPayments: number; paystackPayments: number;
  outstandingReceivables: number; refunds: number; failedPayments: number; pendingPayments: number; orders: number;
  byDate: Array<{ date: string; orders: number; revenue: number; deliveryPayables: number; moneyIn: number }>;
  byProduct: Array<{ name: string; quantity: number; revenue: number }>;
  byCashier: Array<{ name: string; orders: number; revenue: number }>;
  grossSales: number; discounts: number; returns: number; discountsAndReturns: number; netSales: number; costOfGoodsSold: number; grossProfit: number; operatingExpenses: number; operatingProfit: number;
  expenseBreakdown: Array<{ ledgerAccount: string; label: string; amount: number }>;
  cogsFallbackLines: number; cogsUncostedLines: number;
};
type Expense = { id: string; expenseNumber: string; expenseType: string; ledgerAccount: string; staffName?: string; description: string; amount: number; paymentMethod?: string; expenseDate: string; createdByName?: string; storeLocationId?: string; storeLocationName?: string; storeLocationCode?: string };
type Payment = { id: string; reference: string; orderNumber?: string; customerName?: string; customerPhone?: string; provider?: string; channel?: string; salesChannel?: string; paymentMethod?: string; status: string; amount: number; overpaidAmount?: number; providerTransactionId?: string; providerReceiptNumber?: string; processedByName?: string; failureReason?: string; createdAt: string; inventoryReviewRequired?: boolean; inventoryReconciliationReason?: string; storeLocationId?: string; storeLocationName?: string };
type StoreLocation = { _id: string; name: string; code?: string; locationType?: "MAIN" | "BRANCH" };
type ReconciliationResult = { state: "paid" | "failed" | "pending"; message: string; providerResultCode?: number; providerResponseCode?: string; providerResultDescription?: string; checkoutRequestId?: string; inventoryReviewRequired?: boolean; inventoryMessage?: string };
type Audit = { id: string; eventNumber: string; eventType: string; entityLabel?: string; actorName?: string; actorRole?: string; detail?: string; createdAt: string };

function statusClass(status: string) {
  if (["paid", "completed"].includes(status)) return "bg-emerald-50 text-emerald-700";
  if (["failed", "cancelled"].includes(status)) return "bg-red-50 text-red-700";
  if (["partially_paid", "pending"].includes(status)) return "bg-amber-50 text-amber-700";
  if (status === "refunded") return "bg-blue-50 text-blue-700";
  return "bg-[var(--paper-2)] text-[var(--muted)]";
}

export default function PosOperationsPage({ basePath }: { basePath: "/admin" | "/store" }) {
  const { data: session } = useSession();
  const role = session?.user?.role;
  const manager = role === "ADMIN" || role === "STORE" || role === "MANAGER";
  const canViewReports = role === "ADMIN";
  const canViewAudit = role === "ADMIN" || role === "STORE";
  const salesStaff = role === "STORE_STAFF";
  const [storeLocations, setStoreLocations] = useState<StoreLocation[]>([]);
  const [assignedStoreId, setAssignedStoreId] = useState("");
  const [storeFilter, setStoreFilter] = useState("");
  const [tab, setTab] = useState<Tab>("history");
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [cashiers, setCashiers] = useState<string[]>([]);
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historyChannel, setHistoryChannel] = useState<"" | "POS" | "ONLINE" | "WHATSAPP">("");
  const [historyCashier, setHistoryCashier] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [reportProductSearch, setReportProductSearch] = useState("");
  const [appliedHistory, setAppliedHistory] = useState({ from: "", to: "", channel: "", cashier: "", search: "" });
  const [receivables, setReceivables] = useState<HistoryOrder[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const reportGeneration=useRef(0);
  const [reportError,setReportError]=useState("");
  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [appliedReportFrom, setAppliedReportFrom] = useState("");
  const [appliedReportTo, setAppliedReportTo] = useState("");
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseReportRefresh, setExpenseReportRefresh] = useState(0);
  const [payments, setPayments] = useState<Payment[]>([]);
  const reconciliationGeneration = useRef(0);
  const [reconciliationLoad, setReconciliationLoad] = useState<{store:string; state:"loading"|"ready"|"error"}>({store:"",state:"loading"});
  const reconciliationReady = reconciliationLoad.store === storeFilter && reconciliationLoad.state === "ready";
  const [audit, setAudit] = useState<Audit[]>([]);
  const [reconcilingReference, setReconcilingReference] = useState<string | null>(null);
  const [reconciliationResults, setReconciliationResults] = useState<Record<string, ReconciliationResult>>({});
  const [reconciliationOrder, setReconciliationOrder] = useState("");
  const [reconciliationProvider, setReconciliationProvider] = useState("");
  const [reconciliationChannel, setReconciliationChannel] = useState("");
  const [reconciliationStatus, setReconciliationStatus] = useState("");
  const [reconciliationProcessedBy, setReconciliationProcessedBy] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [refundOrder, setRefundOrder] = useState<HistoryOrder | null>(null);
  const onlineRefundKey=useRef<string | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundRestock, setRefundRestock] = useState(false);
  const [refundQuantities, setRefundQuantities] = useState<Record<string, string>>({});
  const [refundCancelOutstanding, setRefundCancelOutstanding] = useState(false);
  const [refundManualReference, setRefundManualReference] = useState("");
  const [refundManualConfirmed, setRefundManualConfirmed] = useState(false);
  const [refundSaving, setRefundSaving] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [onlineRefundReconciling,setOnlineRefundReconciling]=useState<string|null>(null);
  const expenseRequestKey = useRef<string | null>(null);
  const expenseInFlight = useRef(false);
  const [expenseSaving, setExpenseSaving] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ expenseType: "EXPENSE", ledgerAccount: "", expenseDate: "", staffName: "", description: "", amount: "", paymentMethod: "cash", transactionReference: "", storeLocationId: "" });

  useEffect(() => {
    void fetch("/api/backoffice/store-locations", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { locations?: StoreLocation[]; assignedStoreId?: string };
        if (!response.ok) throw new Error("Unable to load stores.");
        const assigned = payload.assignedStoreId || "";
        setStoreLocations(payload.locations || []);
        setAssignedStoreId(assigned);
        if ((role === "MANAGER" || role === "STORE_STAFF") && assigned) {
          setStoreFilter(assigned);
          setExpenseForm((current) => ({ ...current, storeLocationId: assigned }));
        }
      })
      .catch(() => undefined);
  }, [role]);

  const storeLocked = Boolean(assignedStoreId && (role === "MANAGER" || role === "STORE_STAFF"));
  const selectedStore = storeLocations.find((location) => location._id === storeFilter);

  const load = useCallback(async (target: Tab = tab) => {
    if (target === "reports" && !canViewReports) return;
    if (target === "audit" && !canViewAudit) return;
    setLoading(true); setMessage(null);
    const reportRequest=target==="reports"?++reportGeneration.current:0;
    if(target==="reports"){setReport(null);setReportError("");}
    const reconciliationRequest = target === "reconciliation" ? ++reconciliationGeneration.current : 0;
    if (target === "reconciliation") { setPayments([]); setReconciliationLoad({store:storeFilter,state:"loading"}); }
    if (target === "expenses") setExpenseReportRefresh(value => value + 1);
    try {
      const reportParams = new URLSearchParams({ period });
      if (storeFilter) reportParams.set("store", storeFilter);
      if (appliedReportFrom && appliedReportTo) {
        reportParams.set("from", appliedReportFrom);
        reportParams.set("to", appliedReportTo);
      }
      const historyParams = new URLSearchParams({ limit: "200" });
      if (storeFilter) historyParams.set("store", storeFilter);
      if (appliedHistory.from && appliedHistory.to) { historyParams.set("from", appliedHistory.from); historyParams.set("to", appliedHistory.to); }
      if (appliedHistory.channel) historyParams.set("channel", appliedHistory.channel);
      if (appliedHistory.cashier) historyParams.set("cashier", appliedHistory.cashier);
      if (appliedHistory.search) historyParams.set("q", appliedHistory.search);
      const url = target === "history" ? `/api/backoffice/pos/history?${historyParams.toString()}`
        : target === "reports" ? `/api/backoffice/pos/reports?${reportParams.toString()}`
          : target === "receivables" ? `/api/backoffice/pos/receivables${storeFilter ? `?store=${encodeURIComponent(storeFilter)}` : ""}`
            : target === "expenses" ? `/api/backoffice/pos/expenses${storeFilter ? `?store=${encodeURIComponent(storeFilter)}` : ""}`
              : target === "reconciliation" ? `/api/backoffice/pos/reconciliation${storeFilter ? `?store=${encodeURIComponent(storeFilter)}` : ""}`
                : "/api/backoffice/pos/audit";
      const response = await fetch(url, { cache: "no-store" });
      const payload = await response.json().catch(()=>({}));
      if (!response.ok) {
        const generic = typeof payload.message !== "string" || !payload.message.trim() || /^error\s*\d{3}$/i.test(payload.message.trim());
        throw new Error(generic && target === "history" && response.status === 503
          ? "Sales history is temporarily unavailable. Refresh or contact support if this continues."
          : generic ? `Unable to load POS operations (HTTP ${response.status}).` : payload.message);
      }
      if (target === "history") { setOrders(payload.orders || []); setCashiers(payload.cashiers || []); }
      if (target === "reports" && reportRequest===reportGeneration.current) { if(!payload.report)throw Error("Report response missing."); setReport(payload.report); }
      if (target === "receivables") setReceivables(payload.receivables || []);
      if (target === "expenses") setExpenses(payload.expenses || []);
      if (target === "reconciliation" && reconciliationRequest === reconciliationGeneration.current) {
        if (!Array.isArray(payload.payments)) throw Error("Payment reconciliation response missing.");
        setPayments(payload.payments); setReconciliationLoad({store:storeFilter,state:"ready"});
      }
      if (target === "audit") setAudit(payload.audit || []);
    } catch (cause) { const text=cause instanceof Error ? cause.message : "Unable to load POS operations."; if(target==="reports"){if(reportRequest===reportGeneration.current)setReportError(text);}else if(target==="reconciliation"){if(reconciliationRequest===reconciliationGeneration.current){setPayments([]);setReconciliationLoad({store:storeFilter,state:"error"});setMessage(text);}}else setMessage(text); }
    finally { if((target!=="reports"||reportRequest===reportGeneration.current) && (target!=="reconciliation"||reconciliationRequest===reconciliationGeneration.current))setLoading(false); }
  }, [appliedHistory, appliedReportFrom, appliedReportTo, period, storeFilter, tab, canViewReports, canViewAudit]);

  useEffect(() => {
    if ((!canViewReports && tab === "reports") || (!canViewAudit && tab === "audit")) { setTab("history"); return; }
    if (salesStaff && tab !== "expenses" && tab !== "reconciliation") {
      setTab("expenses");
      return;
    }
    void load(tab);
  }, [tab, period, appliedHistory, appliedReportFrom, appliedReportTo, canViewReports, canViewAudit, salesStaff, storeFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const reconciliationProviders = useMemo(() => [...new Set(payments.map((payment) => payment.provider).filter((value): value is string => Boolean(value)))].sort(), [payments]);
  const reconciliationChannels = Object.keys(reconciliationChannelLabels).filter(value => value !== "UNCLASSIFIED" || payments.some(payment => reconciliationChannelOf(payment) === value)) as (keyof typeof reconciliationChannelLabels)[];
  const reconciliationStatuses = useMemo(() => [...new Set(payments.map((payment) => payment.status).filter(Boolean))].sort(), [payments]);
  const ledgerAccountSuggestions = useMemo(() => [...new Set(expenses.map((expense) => expense.ledgerAccount.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en-KE")), [expenses]);
  const reconciliationProcessors = useMemo(() => [...new Set(payments.map((payment) => payment.processedByName).filter((value): value is string => Boolean(value)))].sort(), [payments]);

  const filteredReportProducts = useMemo(() => {
    const term = reportProductSearch.trim().toLocaleLowerCase();
    return (report?.byProduct || []).filter((product) => !term || product.name.toLocaleLowerCase().includes(term));
  }, [report?.byProduct, reportProductSearch]);

  const refundLines = useMemo(() => {
    const byKey = new Map<string, { key: string; productId: string; variantId?: string; name: string; quantity: number }>();
    for (const line of refundOrder?.lineItems || []) {
      const key = `${line.productId}|${line.variantId || ""}`;
      const existing = byKey.get(key);
      if (existing) existing.quantity += Number(line.quantity || 0);
      else byKey.set(key, { key, productId: line.productId, variantId: line.variantId, name: line.name, quantity: Number(line.quantity || 0) });
    }
    return [...byKey.values()];
  }, [refundOrder]);

  const relatedPaidAttempts = useMemo(() => {
    const normalizePhone = (value?: string) => (value || "").replace(/\D/g, "").slice(-9);
    const paid = payments.filter((payment) => payment.status === "paid" && payment.provider === "daraja" && normalizePhone(payment.customerPhone));
    const matches = new Map<string, Payment>();
    for (const payment of payments) {
      if (payment.status === "paid" || payment.provider !== "daraja") continue;
      const phone = normalizePhone(payment.customerPhone);
      if (!phone) continue;
      const createdAt = new Date(payment.createdAt).getTime();
      if (!Number.isFinite(createdAt)) continue;
      const candidates = paid
        .filter((candidate) => normalizePhone(candidate.customerPhone) === phone && Math.abs(candidate.amount - payment.amount) < 0.001)
        .map((candidate) => ({ candidate, distance: Math.abs(new Date(candidate.createdAt).getTime() - createdAt) }))
        .filter(({ distance }) => Number.isFinite(distance) && distance <= 15 * 60 * 1000)
        .sort((a, b) => a.distance - b.distance);
      if (candidates[0]) matches.set(payment.reference, candidates[0].candidate);
    }
    return matches;
  }, [payments]);

  const filteredPayments = useMemo(() => {
    const orderQuery = reconciliationOrder.trim().toLowerCase();
    return payments.filter((payment) => {
      const orderMatches = !orderQuery || [payment.orderNumber, payment.reference, payment.providerReceiptNumber, payment.providerTransactionId, payment.customerName, payment.customerPhone]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(orderQuery));
      return orderMatches
        && (!reconciliationProvider || payment.provider === reconciliationProvider)
        && (!reconciliationChannel || reconciliationChannelOf(payment) === reconciliationChannel)
        && (!reconciliationStatus || payment.status === reconciliationStatus)
        && (!reconciliationProcessedBy || payment.processedByName === reconciliationProcessedBy);
    });
  }, [payments, reconciliationOrder, reconciliationProvider, reconciliationChannel, reconciliationStatus, reconciliationProcessedBy]);

  function clearReconciliationFilters() {
    setReconciliationOrder("");
    setReconciliationProvider("");
    setReconciliationChannel("");
    setReconciliationStatus("");
    setReconciliationProcessedBy("");
  }

  const tabs = useMemo(() => salesStaff ? [
    { id: "expenses" as const, label: "Expenditure", icon: WalletCards },
    { id: "reconciliation" as const, label: "Reconciliation", icon: CreditCard },
  ] : [
    { id: "history" as const, label: "Sales History", icon: ClipboardList },
    ...(canViewReports ? [{ id: "reports" as const, label: "Reports", icon: ReceiptText }] : []),
    { id: "receivables" as const, label: "Receivables", icon: HandCoins },
    ...(manager ? [
      { id: "expenses" as const, label: "Expenditure", icon: WalletCards },
      { id: "reconciliation" as const, label: "Reconciliation", icon: CreditCard },
      ...(canViewAudit ? [{ id: "audit" as const, label: "Audit Trail", icon: FileClock }] : []),
    ] : []),
  ], [canViewReports, canViewAudit, manager, salesStaff]);

  async function recordReceivable(order: HistoryOrder) {
    const raw = window.prompt(`Outstanding balance is ${formatMoney(order.balanceDue)}. Enter cash amount received:`, String(order.balanceDue));
    if (!raw) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) return setMessage("Enter a valid payment amount.");
    const externalReference = window.prompt("Enter the receipt/reference for money ALREADY received outside the system:");
    if (!externalReference) return;
    const paymentReference = externalReference.trim();
    if (!/^[A-Za-z0-9._-]{8,100}$/.test(paymentReference))
      return setMessage("Enter the actual receipt/reference (8–100 characters, letters, numbers, dot, underscore or hyphen).");
    if (!window.confirm(`I confirm KES ${amount.toFixed(2)} was already received and verified for order ${order.orderNumber}. No money is transferred by this action.`)) return;
    const requestId = `legacy-${window.crypto.randomUUID()}`;
    const response = await fetch("/api/backoffice/pos/receivables", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: order.id, amount, manualPaymentConfirmed: true, paymentReference, requestId })
    });
    const payload = await response.json();
    if (!response.ok) return setMessage(payload.message || "Unable to record payment.");
    setMessage("Outstanding payment recorded.");
    await load("receivables");
  }

  function applyHistoryFilters() {
    setMessage(null);
    if ((historyFrom && !historyTo) || (!historyFrom && historyTo)) {
      setMessage("Select both From and To dates when filtering sales history by date.");
      return;
    }
    if (historyFrom && historyTo && historyFrom > historyTo) {
      setMessage("The sales history From date cannot be after the To date.");
      return;
    }
    setAppliedHistory({ from: historyFrom, to: historyTo, channel: historyChannel, cashier: historyCashier, search: historySearch.trim() });
  }

  function clearHistoryFilters() {
    setMessage(null);
    setHistoryFrom(""); setHistoryTo(""); setHistoryChannel(""); setHistoryCashier(""); setHistorySearch("");
    setAppliedHistory({ from: "", to: "", channel: "", cashier: "", search: "" });
  }

  function applyReportDateRange() {
    setMessage(null);
    if (!reportFrom || !reportTo) {
      setMessage("Select both From and To dates before applying a custom report range.");
      return;
    }
    if (reportFrom > reportTo) {
      setMessage("The report From date cannot be after the To date.");
      return;
    }
    setAppliedReportFrom(reportFrom);
    setAppliedReportTo(reportTo);
  }

  function selectPresetPeriod(value: "day" | "week" | "month") {
    setMessage(null);
    setPeriod(value);
    setReportFrom("");
    setReportTo("");
    setAppliedReportFrom("");
    setAppliedReportTo("");
  }

  function clearReportDateRange() {
    setMessage(null);
    setReportFrom("");
    setReportTo("");
    setAppliedReportFrom("");
    setAppliedReportTo("");
  }

  function openRefund(order: HistoryOrder) {
    if (!manager) return;
    setMessage(null);
    setRefundOrder(order);
    onlineRefundKey.current=crypto.randomUUID();
    setRefundError(null);
    setRefundAmount(String(Math.max(0, Math.round((Math.min(order.amountPaid, order.total) - order.refundedAmount) * 100) / 100)));
    setRefundReason("");
    setRefundRestock(false);
    setRefundQuantities({});
    setRefundCancelOutstanding(false);
    setRefundManualReference("");
    setRefundManualConfirmed(false);
  }

  async function processRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manager || !refundOrder || refundSaving) return;
    const online=refundOrder.id.startsWith('dbk64.order.DBK64-');
    if(online && (role!=='ADMIN' && role!=='STORE')) return setRefundError('Only Admin or Store Owner may request a Paystack refund.');
    if(online && (refundRestock||refundCancelOutstanding))return setRefundError('Paystack refunds and physical stock returns must be recorded separately.');
    const amount = Number(refundAmount);
    const maximum = Math.max(0, Math.round((Math.min(refundOrder.amountPaid, refundOrder.total) - refundOrder.refundedAmount) * 100) / 100);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100)) || Math.abs(Math.round(amount * 100) / 100 - amount) > 0.000001 || amount > maximum) return setRefundError(`Refund amount must be between KES 0 and ${formatMoney(maximum)}.`);
    if (!refundReason.trim()) return setRefundError("Provide a reason for this return or refund.");
    const items = refundRestock ? refundLines.map((line) => ({ productId: line.productId, variantId: line.variantId, quantity: Number(refundQuantities[line.key] || 0) })).filter((line) => Number.isSafeInteger(line.quantity) && line.quantity > 0) : [];
    if (refundRestock && (items.length === 0 || refundLines.some((line) => { const quantity = Number(refundQuantities[line.key] || 0); return !Number.isSafeInteger(quantity) || quantity < 0 || quantity > line.quantity; }))) return setRefundError("Choose a valid returned quantity for at least one item.");
    if (amount === 0 && items.length === 0 && !refundCancelOutstanding) return setRefundError("Nothing to refund, return or clear.");
    if(online && (refundOrder.pendingRefundAmount||0)>0)return setRefundError("An online refund is already awaiting provider confirmation. Do not submit another.");
    if(online && !window.confirm(`Request a real Paystack refund of KES ${amount.toFixed(2)} for ${refundOrder.orderNumber}? This cannot be undone here.`))return;
    const manual = amount > 0 && refundOrder.paymentProvider?.toLowerCase() !== "paystack";
    if (manual && (!refundManualConfirmed || refundManualReference.trim().length < 8)) return setRefundError("Confirm the external refund was actually paid and enter its payment reference.");
    setRefundSaving(true);
    setRefundError(null);
    try {
      const response = await fetch(online ? "/api/backoffice/orders/online-refunds" : "/api/backoffice/pos/refunds", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: refundOrder.id, requestId:online?onlineRefundKey.current:undefined, receiptNumber: refundOrder.receiptNumber, refundAmount: amount, reason: refundReason.trim(), restock: refundRestock,
          cancelOutstanding: refundCancelOutstanding, items, manualRefundConfirmed: manual ? refundManualConfirmed : undefined,
          manualRefundReference: manual ? refundManualReference.trim() : undefined }),
      });
      const payload = await response.json() as { message?: string; returnNumber?: string; receiptNumber?: string; providerStatus?: string;status?:string };
      if (!response.ok) throw new Error(payload.message || "Unable to record the return/refund.");
      setRefundOrder(null);
      await load("history");
      setMessage(online ? (payload.message || "Paystack refund submitted; provider confirmation pending.") : `${payload.returnNumber || "Return"} for receipt ${payload.receiptNumber || refundOrder.receiptNumber} recorded. ${payload.providerStatus === "pending_provider" ? "Paystack refund is pending provider confirmation." : "Review the refund record in the audit trail."}`);
    } catch (error) {
      setRefundError(error instanceof Error ? error.message : "Unable to record the return/refund.");
    } finally {
      setRefundSaving(false);
    }
  }

  // Provider-only readback. This never submits a new refund or alters physical stock.
  async function reconcileOnlineRefund(order:HistoryOrder) {
    if((role!=='ADMIN'&&role!=='STORE')||onlineRefundReconciling)return;
    setOnlineRefundReconciling(order.id);setMessage(null);
    try {
      const listing=await fetch(`/api/backoffice/orders/online-refunds?orderId=${encodeURIComponent(order.id)}`,{cache:'no-store'});
      const data=await listing.json() as {refunds?:Array<{request_id:string;status:string}>;message?:string};
      if(!listing.ok)throw Error(data.message||'Unable to load refund request');
      const candidate=(data.refunds||[]).find(r=>!['processed','failed'].includes(r.status));
      if(!candidate)throw Error('No unresolved refund was found for this order.');
      const response=await fetch('/api/backoffice/orders/online-refunds',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'reconcile',orderId:order.id,requestId:candidate.request_id})
      });
      const result=await response.json() as {status?:string;message?:string};
      if(!response.ok)throw Error(result.message||'Provider status unavailable');
      await load('history');
      setMessage(`Paystack refund for ${order.orderNumber}: ${result.status||'review required'}. ${result.message||''} This check did not submit a second refund.`);
    } catch(error) {setMessage(error instanceof Error?error.message:'Refund status unavailable');}
    finally{setOnlineRefundReconciling(null);}
  }

  async function reconcilePayment(payment: Payment) {
    const staffCanVerify = salesStaff && ["failed", "timed_out"].includes(payment.status);
    const managerCanVerify = manager && (payment.status !== "paid" || payment.inventoryReviewRequired);
    if ((!staffCanVerify && !managerCanVerify) || payment.provider !== "daraja" || !payment.reference.startsWith("DBK-POS-")) return;
    setReconcilingReference(payment.reference);
    setMessage(null);
    try {
      const response = await fetch(`/api/backoffice/pos/verify?reference=${encodeURIComponent(payment.reference)}&forceProviderQuery=1`, { cache: "no-store" });
      const payload = await response.json() as { state?: "paid" | "failed" | "pending"; message?: string; order?: { orderNumber?: string; inventoryReviewRequired?: boolean; inventoryReconciliationReason?: string }; providerResultCode?: number; providerResponseCode?: string; providerResultDescription?: string; checkoutRequestId?: string; inventoryReviewRequired?: boolean; inventoryMessage?: string };
      if (!response.ok) throw new Error(payload.message || "Unable to verify M-PESA payment.");
      const result: ReconciliationResult = {
        state: payload.state || "pending",
        message: payload.message || `Payment is ${payload.state || "pending"}.`,
        providerResultCode: payload.providerResultCode,
        providerResponseCode: payload.providerResponseCode,
        providerResultDescription: payload.providerResultDescription,
        checkoutRequestId: payload.checkoutRequestId,
        inventoryReviewRequired: payload.inventoryReviewRequired ?? payload.order?.inventoryReviewRequired,
        inventoryMessage: payload.inventoryMessage || payload.order?.inventoryReconciliationReason,
      };
      setReconciliationResults((current) => ({ ...current, [payment.reference]: result }));
      // Sales Staff cannot access Sales History or Reports; refresh only their scoped reconciliation records.
      if (salesStaff) await load("reconciliation");
      else await Promise.all([load("reconciliation"), load("history"), ...(canViewReports ? [load("reports")] : [])]);
      // Refresh clears the page message; show the provider result after refreshing, even if a paid row disappears.
      setMessage(result.state === "paid"
        ? result.inventoryReviewRequired
          ? `M-PESA confirmed for ${payload.order?.orderNumber || payment.orderNumber || payment.reference}. Payment is paid; inventory requires review.`
          : `M-PESA confirmed for ${payload.order?.orderNumber || payment.orderNumber || payment.reference}. Reconciliation has been updated.`
        : result.message);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to verify M-PESA payment.");
    } finally {
      setReconcilingReference(null);
    }
  }

  const exportData = useMemo(() => {
    if (tab === "history") return {
      title: `Sales History - ${selectedStore?.name || "All stores"}`,
      columns: [{key:"order",label:"Sale"},{key:"store",label:"Store"},{key:"customer",label:"Customer"},{key:"phone",label:"Phone"},{key:"channel",label:"Channel"},{key:"cashier",label:"Cashier"},{key:"revenue",label:"Business Revenue (KES)"},{key:"delivery",label:"Delivery Payable (KES)"},{key:"total",label:"Sale Total (KES)"},{key:"received",label:"Received (KES)"},{key:"paid",label:"Credited (KES)"},{key:"excess",label:"Excess Received (KES)"},{key:"balance",label:"Balance (KES)"},{key:"refunded",label:"Refunded (KES)"},{key:"status",label:"Status"},{key:"soldAt",label:"Sold At"}],
      rows: orders.map((order) => ({order:order.orderNumber,store:order.storeLocationName||"Company / online",customer:order.customerName,phone:order.customerPhone,channel:`${reconciliationChannelLabels[order.salesChannel]} / ${reconciliationMethod({channel:order.paymentChannel})}`,cashier:order.soldByName,revenue:Math.max(0,order.subtotal-order.discountAmount),delivery:order.deliveryFee,total:order.total,received:order.amountReceived??order.amountPaid,paid:order.amountPaid,excess:order.overpaidAmount??0,balance:order.balanceDue,refunded:order.refundedAmount,status:order.paymentStatus,soldAt:order.soldAt})),
    };
    if (tab === "reports" && report) {
      const averageOrder = report.orders ? report.totalSales / report.orders : 0;
      return {
        title: `Sales Report - ${selectedStore?.name || "All stores"} - ${report.period}`,
        columns: [{key:"section",label:"Section"},{key:"name",label:"Name"},{key:"orders",label:"Orders"},{key:"quantity",label:"Quantity"},{key:"amount",label:"Amount / Revenue (KES)"}],
        rows: [
          {section:"TOTALS",name:"Business revenue",orders:report.orders,quantity:"",amount:report.totalSales},
          {section:"TOTALS",name:"Delivery payables",orders:"",quantity:"",amount:report.deliveryPayables},
          {section:"TOTALS",name:"Money In",orders:"",quantity:"",amount:report.moneyIn},
          {section:"TOTALS",name:"Excess received (not revenue)",orders:"",quantity:"",amount:report.excessReceived??0},
          {section:"TOTALS",name:"Average revenue per order",orders:"",quantity:"",amount:averageOrder},
          {section:"P&L",name:"Gross sales",orders:"",quantity:"",amount:report.grossSales},
          {section:"P&L",name:"Discounts and returns",orders:"",quantity:"",amount:report.discountsAndReturns},
          {section:"P&L",name:"Net sales",orders:"",quantity:"",amount:report.netSales},
          {section:"P&L",name:"Cost of goods sold",orders:"",quantity:"",amount:report.costOfGoodsSold},
          {section:"P&L",name:"Gross profit",orders:"",quantity:"",amount:report.grossProfit},
          ...report.expenseBreakdown.map((row)=>({section:"P&L OPERATING EXPENSE",name:row.label,orders:"",quantity:"",amount:row.amount})),
          {section:"P&L",name:"Total operating expenses",orders:"",quantity:"",amount:report.operatingExpenses},
          {section:"P&L",name:"Operating profit",orders:"",quantity:"",amount:report.operatingProfit},
          {section:"CHANNEL",name:"Online sales",orders:"",quantity:"",amount:report.onlineSales},
          {section:"CHANNEL",name:"POS sales",orders:"",quantity:"",amount:report.posSales},
          {section:"CHANNEL",name:"WhatsApp sales",orders:"",quantity:"",amount:report.whatsappSales||0},
          {section:"PAYMENT",name:"Manual / external",orders:"",quantity:"",amount:report.manualPayments},
          {section:"PAYMENT",name:"M-PESA",orders:"",quantity:"",amount:report.mpesaPayments},
          {section:"PAYMENT",name:"Paystack",orders:"",quantity:"",amount:report.paystackPayments},
          {section:"BALANCES",name:"Outstanding receivables",orders:"",quantity:"",amount:report.outstandingReceivables},
          {section:"BALANCES",name:"Refunds",orders:"",quantity:"",amount:report.refunds},
          ...report.byDate.map((row)=>({section:"BY DATE",name:row.date,orders:row.orders,quantity:"",amount:row.revenue})),
          ...filteredReportProducts.map((row)=>({section:"BY PRODUCT",name:row.name,orders:"",quantity:row.quantity,amount:row.revenue})),
          ...report.byCashier.map((row)=>({section:"BY CASHIER",name:row.name,orders:row.orders,quantity:"",amount:row.revenue})),
        ],
      };
    }
    if (tab === "receivables") return { title:`Receivables - ${selectedStore?.name || "All stores"}`, columns:[{key:"store",label:"Store"},{key:"customer",label:"Customer"},{key:"phone",label:"Phone"},{key:"order",label:"Order"},{key:"total",label:"Total (KES)"},{key:"paid",label:"Paid (KES)"},{key:"balance",label:"Outstanding (KES)"}], rows:receivables.map((order)=>({store:order.storeLocationName||"Company / online",customer:order.customerName,phone:order.customerPhone,order:order.orderNumber,total:order.total,paid:order.amountPaid,balance:order.balanceDue})) };
    if (tab === "reconciliation") return { title:`Payment Reconciliation - ${selectedStore?.name || "All stores"}`, columns:[{key:"time",label:"Time"},{key:"store",label:"Store"},{key:"reference",label:"Reference"},{key:"order",label:"Order"},{key:"customer",label:"Customer"},{key:"phone",label:"Phone"},{key:"provider",label:"Provider"},{key:"channel",label:"Sales channel"},{key:"method",label:"Payment method"},{key:"status",label:"Status"},{key:"amount",label:"Amount (KES)"},{key:"excess",label:"Excess Received (KES)"},{key:"providerRef",label:"Provider Transaction"},{key:"processedBy",label:"Processed By"},{key:"relatedPaid",label:"Possible Paid Retry"},{key:"inventoryReview",label:"Inventory Review"}], rows:filteredPayments.map((payment)=>({time:payment.createdAt,store:payment.storeLocationName||"Company / online",reference:payment.reference,order:payment.orderNumber||"—",customer:payment.customerName||"—",phone:payment.customerPhone||"—",provider:payment.provider||"—",channel:reconciliationChannelLabels[reconciliationChannelOf(payment)],method:reconciliationMethod(payment),status:payment.status,amount:payment.amount,excess:payment.overpaidAmount??0,providerRef:payment.providerReceiptNumber||payment.providerTransactionId||"—",processedBy:payment.processedByName||"—",relatedPaid:relatedPaidAttempts.get(payment.reference)?.orderNumber||"—",inventoryReview:payment.inventoryReviewRequired ? payment.inventoryReconciliationReason || "Required" : "—"})) };
    return { title:"POS Audit Trail", columns:[{key:"time",label:"Time"},{key:"event",label:"Event"},{key:"entity",label:"Entity"},{key:"actor",label:"Actor"},{key:"role",label:"Role"},{key:"detail",label:"Detail"}], rows:audit.map((item)=>({time:item.createdAt,event:item.eventType,entity:item.entityLabel||"—",actor:item.actorName||"System",role:item.actorRole||"—",detail:item.detail||"—"})) };
  }, [audit, filteredPayments, filteredReportProducts, orders, receivables, relatedPaidAttempts, report, selectedStore, tab]);

  async function submitExpense(event: FormEvent) {
    event.preventDefault();
    if (expenseInFlight.current) return;
    expenseInFlight.current = true;
    setExpenseSaving(true);
    // Retry the same key if a request times out or the response is lost.
    // A new key is issued only after successful confirmation.
    expenseRequestKey.current ||= crypto.randomUUID();
    try {
      const response = await fetch("/api/backoffice/pos/expenses", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...expenseForm, amount: Number(expenseForm.amount), idempotencyKey: expenseRequestKey.current }),
      });
      const payload = await response.json();
      if (!response.ok) { setMessage(payload.message || "Unable to record expenditure. Check history before retrying."); return; }
      expenseRequestKey.current = null;
      setExpenseForm({ expenseType: "EXPENSE", ledgerAccount: "", expenseDate: "", staffName: "", description: "", amount: "", paymentMethod: "cash", transactionReference: "", storeLocationId: assignedStoreId || storeFilter || "" });
      await load("expenses");
      setMessage(`${payload.expenseNumber || "Expense"} recorded.`);
    } catch {
      setMessage("Could not verify expenditure. Review the history before retrying the same submission.");
    } finally {
      expenseInFlight.current = false;
      setExpenseSaving(false);
    }
  }

  return (
    <div className="min-h-full bg-[var(--paper-2)]">
      <header className="border-b hairline bg-[var(--paper)] px-4 py-6 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-[1600px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className="kicker text-[var(--muted)]">POS & Payment Integration</p><h1 className="mt-2 text-3xl font-medium tracking-[-0.04em]">Sales Operations</h1><p className="mt-2 text-sm text-[var(--muted)]">Sales history, receivables, reporting, payments, returns and expenditure.</p></div>
            <div className="flex flex-wrap items-center gap-2">{tab !== "reports" && tab !== "expenses" && (tab !== "reconciliation" || reconciliationReady) && <ExportButtons title={`Decor by Kasiwa ${exportData.title}`} columns={exportData.columns} rows={exportData.rows}/>}<Link href={`${basePath}/pos`} className="inline-flex min-h-11 items-center rounded-full bg-[var(--brand-green)] px-5 text-[10px] font-semibold uppercase tracking-[0.08em] !text-soft-cream">New POS sale</Link></div>
          </div>
          <div className="mt-6 flex gap-2 overflow-x-auto pb-1">
            {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[10px] font-semibold uppercase tracking-[0.06em] ${tab === id ? "border-[var(--brand-green)] bg-[var(--brand-green)] !text-soft-cream" : "hairline bg-[var(--paper)]"}`}><Icon size={13} />{label}</button>)}
            <button type="button" onClick={() => void load(tab)} className="ml-auto inline-flex size-10 shrink-0 items-center justify-center rounded-full border hairline" aria-label="Refresh"><RefreshCcw size={14} className={loading ? "animate-spin" : ""} /></button>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="grid min-w-0 w-full max-w-full gap-1 sm:w-auto sm:min-w-64 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Store / location
              <span className="relative"><select value={storeFilter} disabled={storeLocked} onChange={(event)=>setStoreFilter(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)] disabled:opacity-70"><option value="">All stores</option>{storeLocations.map((store)=><option key={store._id} value={store._id}>{store.name}{store.locationType ? ` · ${store.locationType === "MAIN" ? "Main" : "Branch"}` : ""}{store.code ? ` · ${store.code}` : ""}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span>
            </label>
            <p className="pb-2 text-[10px] text-[var(--muted)]">{tab === "audit" ? "Audit remains company-wide." : selectedStore ? `Filtering ${selectedStore.name}.` : "Showing company-wide records."}</p>
          </div>
          {message && <p role="status" className="mt-4 rounded-xl border hairline bg-[var(--paper-2)] px-4 py-3 text-xs">{message}</p>}
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] p-4 sm:p-6 lg:p-10">
        {tab === "history" && <div className="space-y-4">
          <div className="rounded-2xl border hairline bg-[var(--paper)] p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[repeat(5,minmax(0,1fr))_auto] xl:items-end">
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Search sale or product<div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"/><input value={historySearch} onChange={(event)=>setHistorySearch(event.target.value)} onKeyDown={(event)=>{ if(event.key === "Enter") applyHistoryFilters(); }} placeholder="Product name, receipt, order, customer or phone" className="min-h-10 w-full rounded-lg border hairline bg-[var(--paper)] py-2 pl-9 pr-3 text-xs font-normal normal-case text-[var(--ink)]" /></div></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">From<input type="date" value={historyFrom} onChange={(event)=>setHistoryFrom(event.target.value)} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs font-normal normal-case text-[var(--ink)]" /></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">To<input type="date" value={historyTo} onChange={(event)=>setHistoryTo(event.target.value)} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs font-normal normal-case text-[var(--ink)]" /></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Channel<span className="relative"><select value={historyChannel} onChange={(event)=>setHistoryChannel(event.target.value as ""|"POS"|"ONLINE"|"WHATSAPP")} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All channels</option><option value="POS">POS</option><option value="ONLINE">Online</option><option value="WHATSAPP">WhatsApp</option></select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Cashier<span className="relative"><select value={historyCashier} onChange={(event)=>setHistoryCashier(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All cashiers</option>{cashiers.map((cashier)=><option key={cashier} value={cashier}>{cashier}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <div className="flex gap-2"><button type="button" onClick={applyHistoryFilters} className="min-h-10 rounded-full bg-[var(--brand-green)] px-4 text-[9px] font-semibold uppercase tracking-[0.05em] !text-soft-cream">Search</button><button type="button" onClick={clearHistoryFilters} className="min-h-10 rounded-full border hairline px-4 text-[9px] font-semibold uppercase tracking-[0.05em]">Clear</button></div>
            </div>
          </div>
          <div className="grid gap-3 md:hidden">
            {orders.map((order) => <article key={order.id} className="rounded-2xl border hairline bg-[var(--paper)] p-4">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{order.orderNumber}</p><p className="mt-1 text-[10px] text-[var(--muted)]">Receipt {order.receiptNumber}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{order.soldAt ? new Date(order.soldAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" }) : ""}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase ${statusClass(order.paymentStatus)}`}>{order.paymentStatus.replaceAll("_", " ")}</span></div>
              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs"><DataPoint label="Store" value={order.storeLocationName || "Company / online"} /><DataPoint label="Customer" value={`${order.customerName} · ${order.customerPhone}`} /><DataPoint label="Channel" value={`${reconciliationChannelLabels[order.salesChannel]} · ${reconciliationMethod({channel:order.paymentChannel})}`} /><DataPoint label="Cashier" value={order.soldByName || "—"} /><DataPoint label="Revenue" value={formatMoney(Math.max(0, order.subtotal - order.discountAmount))} /><DataPoint label="Delivery" value={order.deliveryFee > 0 ? `${formatMoney(order.deliveryFee)} · ${order.deliveryLocation}` : "—"} /><DataPoint label="Money In" value={formatPosPaymentAmount(order.amountReceived ?? order.amountPaid)} /></div>
              {(order.overpaidAmount||0)>0 && <p className="mt-3 text-[10px] text-amber-700">Excess received {formatPosPaymentAmount(order.overpaidAmount||0)} · reconcile separately</p>}{order.refundedAmount > 0 && <p className="mt-3 text-[10px] text-blue-700">Refunded {formatMoney(order.refundedAmount)}</p>}{(order.pendingRefundAmount||0)>0 && <p className="mt-2 text-[10px] text-amber-700">Pending Paystack refund {formatMoney(order.pendingRefundAmount||0)}</p>}
              <div className="mt-4 flex flex-wrap gap-2">{order.salesChannel==="WHATSAPP" ? <span className="text-xs">Stock: {order.stockState||"REVIEW_REQUIRED"}</span> : <Link href={`${basePath}/pos/receipt/${encodeURIComponent(order.id)}`} className="inline-flex min-h-10 items-center rounded-full border hairline px-4 text-[9px] font-semibold uppercase">Print receipt</Link>}{order.salesChannel!=="WHATSAPP" && manager && ( !order.id.startsWith("dbk64.order.DBK64-") || role==="ADMIN" || role==="STORE") && !(order.pendingRefundAmount && order.pendingRefundAmount>0) && order.amountPaid - order.refundedAmount > 0 && <button type="button" onClick={() => openRefund(order)} className="inline-flex min-h-10 items-center gap-1 rounded-full border hairline px-4 text-[9px] font-semibold uppercase"><RotateCcw size={11}/> Return / Refund</button>}{(role==="ADMIN"||role==="STORE") && order.id.startsWith("dbk64.order.DBK64-") && (order.pendingRefundAmount||0)>0 && <button type="button" disabled={Boolean(onlineRefundReconciling)} onClick={()=>void reconcileOnlineRefund(order)} className="rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase disabled:opacity-50">{onlineRefundReconciling===order.id?"Checking…":"Check refund status"}</button>}</div>
            </article>)}
            {orders.length === 0 && <p className="rounded-2xl border hairline bg-[var(--paper)] p-8 text-center text-sm text-[var(--muted)]">No sales match the selected filters.</p>}
          </div>
          <div className="hidden overflow-hidden rounded-2xl border hairline bg-[var(--paper)] md:block"><div className="overflow-x-auto"><table className="w-full min-w-[1080px] text-left text-xs"><thead className="bg-[var(--paper-2)] text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]"><tr><th className="p-4">Sale</th><th className="p-4">Store</th><th className="p-4">Customer</th><th className="p-4">Channel</th><th className="p-4">Cashier</th><th className="p-4">Revenue</th><th className="p-4">Delivery</th><th className="p-4">Money In</th><th className="p-4">Status</th><th className="p-4">Actions</th></tr></thead><tbody className="divide-y hairline">{orders.map((order) => <tr key={order.id}><td className="p-4"><p className="font-semibold">{order.orderNumber}</p><p className="mt-1 text-[10px] text-[var(--muted)]">Receipt {order.receiptNumber}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{order.soldAt ? new Date(order.soldAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" }) : ""}</p></td><td className="p-4">{order.storeLocationName || "Company / online"}</td><td className="p-4"><p className="font-medium">{order.customerName}</p><p className="text-[10px] text-[var(--muted)]">{order.customerPhone}</p></td><td className="p-4">{reconciliationChannelLabels[order.salesChannel]}<br/><span className="text-[10px] text-[var(--muted)]">{reconciliationMethod({channel:order.paymentChannel})}</span></td><td className="p-4">{order.soldByName}</td><td className="p-4 font-semibold">{formatMoney(Math.max(0,order.subtotal-order.discountAmount))}</td><td className="p-4">{order.deliveryFee > 0 ? <><p>{formatMoney(order.deliveryFee)}</p><p className="text-[10px] text-[var(--muted)]">{order.deliveryLocation}</p></> : "—"}</td><td className="p-4 font-semibold">{formatPosPaymentAmount(order.amountReceived ?? order.amountPaid)}{(order.overpaidAmount||0)>0 && <p className="text-[10px] text-amber-700">Excess {formatPosPaymentAmount(order.overpaidAmount||0)}</p>}</td><td className="p-4"><span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase ${statusClass(order.paymentStatus)}`}>{order.paymentStatus.replaceAll("_", " ")}</span>{order.refundedAmount > 0 && <p className="mt-2 text-[10px] text-blue-700">Refunded {formatMoney(order.refundedAmount)}</p>}{(order.pendingRefundAmount||0)>0 && <p className="mt-2 text-[10px] text-amber-700">Refund pending {formatMoney(order.pendingRefundAmount||0)}</p>}</td><td className="p-4"><div className="flex gap-2">{order.salesChannel==="WHATSAPP" ? <span className="text-xs">Stock: {order.stockState||"REVIEW_REQUIRED"}</span> : <Link href={`${basePath}/pos/receipt/${encodeURIComponent(order.id)}`} className="rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase">Print receipt</Link>}{order.salesChannel!=="WHATSAPP" && manager && (!order.id.startsWith("dbk64.order.DBK64-") || role==="ADMIN" || role==="STORE") && !(order.pendingRefundAmount && order.pendingRefundAmount>0) && order.amountPaid - order.refundedAmount > 0 && <button type="button" onClick={() => openRefund(order)} className="inline-flex items-center gap-1 rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase"><RotateCcw size={11}/> Return / Refund</button>}{(role==="ADMIN"||role==="STORE") && order.id.startsWith("dbk64.order.DBK64-") && (order.pendingRefundAmount||0)>0 && <button type="button" disabled={Boolean(onlineRefundReconciling)} onClick={()=>void reconcileOnlineRefund(order)} className="rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase disabled:opacity-50">{onlineRefundReconciling===order.id?"Checking…":"Check refund status"}</button>}</div></td></tr>)}{orders.length === 0 && <tr><td colSpan={10} className="p-10 text-center text-[var(--muted)]">No sales match the selected filters.</td></tr>}</tbody></table></div></div>
        </div>}

        {canViewReports && tab === "reports" && <div className="min-w-0 space-y-6" style={{WebkitTextSizeAdjust:"100%",textSizeAdjust:"100%"}}>
          <div className="rounded-2xl border hairline bg-[var(--paper)] p-4 sm:p-5">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-wrap gap-2">{(["day","week","month"] as const).map((value) => <button key={value} type="button" onClick={() => selectPresetPeriod(value)} className={`rounded-full px-4 py-2 text-[10px] font-semibold uppercase ${!appliedReportFrom && period === value ? "bg-[var(--brand-green)] !text-soft-cream" : "border hairline bg-[var(--paper)]"}`}>{value}</button>)}</div>
              <div className="ml-0 grid w-full min-w-0 grid-cols-1 min-[380px]:grid-cols-2 items-end gap-2 sm:flex sm:w-auto sm:flex-wrap lg:ml-auto">
                <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">From<input type="date" value={reportFrom} onChange={(event) => setReportFrom(event.target.value)} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs font-normal normal-case text-[var(--ink)]" /></label>
                <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">To<input type="date" value={reportTo} onChange={(event) => setReportTo(event.target.value)} className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs font-normal normal-case text-[var(--ink)]" /></label>
                <button type="button" onClick={applyReportDateRange} className="min-h-10 rounded-full bg-[var(--brand-green)] px-4 text-[9px] font-semibold uppercase tracking-[0.05em] !text-soft-cream">Apply dates</button>
                {(appliedReportFrom || appliedReportTo) && <button type="button" onClick={clearReportDateRange} className="min-h-10 rounded-full border hairline px-4 text-[9px] font-semibold uppercase tracking-[0.05em]">Clear</button>}
              </div>
            </div>
            <p className="mt-3 text-xs text-[var(--muted)]">{selectedStore ? `${selectedStore.name} · ` : "All stores · "}{report ? (report.period === "custom" ? `Showing ${new Date(report.start).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi" })} – ${new Date(report.end).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi" })}` : `Showing ${report.period} report`) : "Select a report period"}</p>
          </div>
          {reportError&&<div role="alert" className="rounded-lg border border-red-300 p-3 text-sm text-red-700">{reportError} <button type="button" className="ml-2 underline" onClick={()=>void load("reports")}>Retry report</button></div>}
          {loading&&!report&&<p role="status" className="text-sm">Loading report…</p>}
          <SalesCalendarReport storeId={storeFilter} inventoryHref={`${basePath}/inventory#stock-posting-review`} />
          {report&&<>
          {(report.stockReview||0)>0&&<Link href={`${basePath}/inventory#stock-posting-review`} className="inline-block text-xs text-[var(--muted)] underline">Inventory stock posting review</Link>}
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
          ["Business revenue", formatMoney(report.totalSales)],["Delivery payables", formatMoney(report.deliveryPayables)],["Money In", formatPosPaymentAmount(report.moneyIn)],["Excess received · not revenue", formatPosPaymentAmount(report.excessReceived??0)],["Total orders", String(report.orders)],["Average revenue / order", formatMoney(report.orders ? report.totalSales/report.orders : 0)],["Online revenue", formatMoney(report.onlineSales)],["POS revenue", formatMoney(report.posSales)],["WhatsApp revenue", formatMoney(report.whatsappSales||0)],["Manual payment money in", formatMoney(report.manualPayments)],["M-PESA money in", formatMoney(report.mpesaPayments)],["Paystack money in", formatMoney(report.paystackPayments)],["Receivables", formatMoney(report.outstandingReceivables)],["Refunds", formatMoney(report.refunds)]
        ].map(([label,value]) => <div key={String(label)} className="dbk-metric rounded-2xl border hairline bg-[var(--paper)] p-5"><p className="text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">{label}</p><p className="dbk-metric-value mt-2 font-semibold">{value}</p></div>)}</div><IndependentSalesReports key={`${storeFilter}:${report.start}:${report.end}`} initial={report} storeId={storeFilter} /><p className="text-xs text-[var(--muted)]">Pending payments: {report.pendingPayments} · Failed payments: {report.failedPayments} · Total orders in period: {report.orders}</p></>}</div>}

        {tab === "receivables" && <div className="grid gap-3">{receivables.map((order) => <div key={order.id} className="flex flex-col gap-4 rounded-2xl border hairline bg-[var(--paper)] p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">{order.customerName}</p><p className="mt-1 text-xs text-[var(--muted)]">{order.customerPhone} · {order.orderNumber}{order.storeLocationName ? ` · ${order.storeLocationName}` : ""}</p></div><div className="sm:text-right"><p className="text-[10px] uppercase text-[var(--muted)]">Outstanding</p><p className="mt-1 text-xl font-semibold text-amber-700">{formatMoney(order.balanceDue)}</p><p className="mt-2 text-[10px] text-[var(--muted)]">Historical outstanding balance. New POS sales are cashless.</p>{manager && <button type="button" onClick={()=>void recordReceivable(order)} className="mt-3 min-h-10 rounded-full border hairline px-4 text-xs font-semibold">Record confirmed payment</button>}</div></div>)}{receivables.length === 0 && <p className="rounded-2xl border hairline bg-[var(--paper)] p-10 text-center text-sm text-[var(--muted)]">No outstanding receivables.</p>}</div>}

        {tab === "expenses" && (manager || salesStaff) && <div className="grid gap-6 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <form onSubmit={submitExpense} className="rounded-2xl border hairline bg-[var(--paper)] p-5">
            <h2 className="text-lg font-semibold">Record expenditure</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">Record the actual ledger account used by the business. Profit &amp; Loss reads operating-expense rows directly from Expenditure and only shows ledger accounts that have transactions in the selected report period.</p>
            <div className="mt-4 grid gap-3">
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Expense type
                <span className="relative"><select value={expenseForm.expenseType} onChange={(e)=>setExpenseForm({...expenseForm,expenseType:e.target.value,ledgerAccount:e.target.value === "SALARY" && !expenseForm.ledgerAccount.trim() ? "Salaries" : expenseForm.ledgerAccount})} className="min-h-11 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-sm font-normal normal-case text-[var(--ink)]"><option value="EXPENSE">Business expense</option><option value="PETTY_CASH">Petty cash</option><option value="STAFF_PAYMENT">Staff payment</option><option value="SALARY">Salary</option></select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span>
              </label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Store / location
                <span className="relative"><select value={expenseForm.storeLocationId} disabled={storeLocked} onChange={(e)=>setExpenseForm({...expenseForm,storeLocationId:e.target.value})} className="min-h-11 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-sm font-normal normal-case text-[var(--ink)] disabled:opacity-70"><option value="">Company-wide / not store-specific</option>{storeLocations.map((store)=><option key={store._id} value={store._id}>{store.name}{store.locationType ? ` · ${store.locationType === "MAIN" ? "Main" : "Branch"}` : ""}{store.code ? ` · ${store.code}` : ""}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span>
              </label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Ledger Account
                <input list="expense-ledger-accounts" value={expenseForm.ledgerAccount} onChange={(e)=>setExpenseForm({...expenseForm,ledgerAccount:e.target.value})} placeholder="e.g. Rent, Salaries, Marketing, Electricity" required className="min-h-11 rounded-lg border hairline bg-[var(--paper)] px-3 text-sm font-normal normal-case text-[var(--ink)]"/>
                <datalist id="expense-ledger-accounts">{ledgerAccountSuggestions.map((account)=><option key={account} value={account}/>)}</datalist>
                <span className="text-[10px] font-normal normal-case tracking-normal text-[var(--muted)]">Use an existing ledger account or type a new one. Only accounts with expenditure in the selected report period appear in P&amp;L.</span>
              </label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Expense date
                <input type="date" value={expenseForm.expenseDate} onChange={(e)=>setExpenseForm({...expenseForm,expenseDate:e.target.value})} className="min-h-11 rounded-lg border hairline bg-[var(--paper)] px-3 text-sm font-normal normal-case text-[var(--ink)]"/>
              </label>
              <input value={expenseForm.staffName} onChange={(e)=>setExpenseForm({...expenseForm,staffName:e.target.value})} placeholder="Staff / payee name" className="min-h-11 rounded-lg border hairline px-3 text-sm"/>
              <textarea value={expenseForm.description} onChange={(e)=>setExpenseForm({...expenseForm,description:e.target.value})} placeholder="Description" required className="min-h-24 rounded-lg border hairline p-3 text-sm"/>
              <input type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={(e)=>setExpenseForm({...expenseForm,amount:e.target.value})} placeholder="Amount (KES)" required className="min-h-11 rounded-lg border hairline px-3 text-sm"/>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Payment method
                <span className="relative"><select value={expenseForm.paymentMethod} onChange={(e)=>setExpenseForm({...expenseForm,paymentMethod:e.target.value})} className="min-h-11 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-sm font-normal normal-case text-[var(--ink)]"><option value="cash">Cash</option><option value="mpesa">M-PESA</option><option value="paystack">Bank / Paystack</option><option value="other">Other</option></select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span>
              </label>
              <input value={expenseForm.transactionReference} onChange={(e)=>setExpenseForm({...expenseForm,transactionReference:e.target.value})} placeholder="Transaction reference (optional)" className="min-h-11 rounded-lg border hairline px-3 text-sm"/>
              <button disabled={expenseSaving} className="min-h-11 rounded-full bg-[var(--brand-green)] px-5 text-[10px] font-semibold uppercase !text-soft-cream disabled:opacity-60">{expenseSaving ? "Saving…" : "Save expenditure"}</button>
            </div>
          </form>
          <ExpenditureReport storeId={storeFilter} storeName={selectedStore?.name || ((role === "MANAGER" || role === "STORE_STAFF") ? "Assigned store" : "All stores")} refresh={expenseReportRefresh} />
        </div>}

        {tab === "reconciliation" && (manager || salesStaff) && <div className="overflow-hidden rounded-2xl border hairline bg-[var(--paper)]">
          {!salesStaff && <ExternalTillReconciliation storeId={storeFilter} admin={role === "ADMIN" || role === "STORE"} />}
          <div className="border-b hairline p-4">
            <p className="text-xs text-[var(--muted)]">A failed row is a failed STK attempt, not automatically missing money. If staff prompted the same phone again and a matching amount was paid within 15 minutes, the row is flagged as a <strong>possible paid retry</strong>. The failed attempt remains failed because the successful payment belongs to its own Safaricom CheckoutRequestID.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[repeat(5,minmax(0,1fr))_auto] xl:items-end">
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Order / reference<input value={reconciliationOrder} onChange={(event)=>setReconciliationOrder(event.target.value)} placeholder="Order, reference, customer or phone" className="min-h-10 min-w-0 max-w-full w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-base sm:text-xs font-normal normal-case text-[var(--ink)]" /></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Provider<span className="relative"><select value={reconciliationProvider} onChange={(event)=>setReconciliationProvider(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All providers</option>{reconciliationProviders.map((value)=><option key={value} value={value}>{value}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Channel<span className="relative"><select value={reconciliationChannel} onChange={(event)=>setReconciliationChannel(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All channels</option>{reconciliationChannels.map((value)=><option key={value} value={value}>{reconciliationChannelLabels[value]}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Status<span className="relative"><select value={reconciliationStatus} onChange={(event)=>setReconciliationStatus(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All statuses</option>{reconciliationStatuses.map((value)=><option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <label className="grid min-w-0 gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Processed by<span className="relative"><select value={reconciliationProcessedBy} onChange={(event)=>setReconciliationProcessedBy(event.target.value)} className="min-h-10 w-full appearance-none rounded-lg border hairline bg-[var(--paper)] pl-4 pr-11 text-xs font-normal normal-case text-[var(--ink)]"><option value="">All staff</option>{reconciliationProcessors.map((value)=><option key={value} value={value}>{value}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" /></span></label>
              <button type="button" onClick={clearReconciliationFilters} className="min-h-10 rounded-full border hairline px-4 text-[9px] font-semibold uppercase tracking-[0.05em]">Clear</button>
            </div>
            <p className="mt-3 text-[10px] text-[var(--muted)]">{reconciliationReady ? `Showing ${filteredPayments.length} of ${payments.length} loaded payment records.` : reconciliationLoad.store === storeFilter && reconciliationLoad.state === "error" ? "Payment records unavailable. This does not indicate zero payments." : "Loading payment records…"}</p>
          </div>
          <p className="px-4 py-2 text-xs text-[var(--muted)]">Sales channel identifies the order origin; payment method describes how money was collected. This view includes legacy payment records and migrated manual POS payments; other migrated ledgers are not yet independently included.</p>
          <div className="grid gap-3 p-3 md:hidden">{(reconciliationReady ? filteredPayments : []).map((payment) => { const canVerify = payment.provider === "daraja" && payment.reference.startsWith("DBK-POS-") && (salesStaff ? ["failed", "timed_out"].includes(payment.status) : payment.status !== "paid"); const canRetryInventory = !salesStaff && payment.provider === "daraja" && payment.reference.startsWith("DBK-POS-") && payment.status === "paid" && payment.inventoryReviewRequired; const result = reconciliationResults[payment.reference]; const relatedPaid = relatedPaidAttempts.get(payment.reference); return <div key={payment.id} className="rounded-xl border hairline p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{payment.orderNumber || payment.reference}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{new Date(payment.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{payment.reference}</p></div><span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase ${statusClass(payment.status)}`}>{payment.status.replaceAll("_", " ")}</span></div><div className="mt-3 grid grid-cols-2 gap-3 text-xs"><DataPoint label="Store" value={payment.storeLocationName || "Company / online"} /><DataPoint label="Customer" value={`${payment.customerName || "—"} · ${payment.customerPhone || "—"}`} /><DataPoint label="Provider" value={payment.provider || "—"} /><DataPoint label="Sales channel" value={reconciliationChannelLabels[reconciliationChannelOf(payment)]} /><DataPoint label="Payment method" value={reconciliationMethod(payment)} /><DataPoint label="Amount" value={formatPosPaymentAmount(payment.amount)} />{(payment.overpaidAmount||0)>0 && <DataPoint label="Excess · reconcile separately" value={formatPosPaymentAmount(payment.overpaidAmount||0)} />}<DataPoint label="Provider ref" value={payment.providerReceiptNumber || payment.providerTransactionId || "—"} /><DataPoint label="Processed by" value={payment.processedByName || "—"} /><DataPoint label="Failure reason" value={payment.failureReason || "—"} /></div>{relatedPaid && <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[10px] text-emerald-800"><p className="font-semibold uppercase">Possible paid retry</p><p className="mt-1">Same phone and amount was paid on {relatedPaid.orderNumber || relatedPaid.reference} at {new Date(relatedPaid.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}. Do not mark this failed attempt paid.</p></div>}{payment.inventoryReviewRequired && <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[10px] text-amber-800"><p className="font-semibold uppercase">Paid · inventory review required</p><p className="mt-1">{payment.inventoryReconciliationReason || "Stock could not be reconciled after the confirmed payment."}</p></div>}{(canVerify || canRetryInventory) && <button type="button" disabled={reconcilingReference === payment.reference} onClick={() => void reconcilePayment(payment)} className="mt-4 min-h-10 rounded-full border border-[var(--brand-green)] px-4 text-[9px] font-semibold uppercase text-[var(--brand-green)] disabled:opacity-50">{reconcilingReference === payment.reference ? "Working…" : canRetryInventory ? "Retry Inventory" : "Verify M-PESA"}</button>}{result && <div className={`mt-3 rounded-lg px-3 py-2 text-[10px] ${result.inventoryReviewRequired ? "bg-amber-50 text-amber-800" : result.state === "paid" ? "bg-emerald-50 text-emerald-800" : result.state === "failed" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}><p className="font-semibold uppercase">Safaricom result: {result.state}</p><p className="mt-1 leading-4">{result.message}</p>{typeof result.providerResultCode === "number" && <p className="mt-1">ResultCode: {result.providerResultCode}</p>}</div>}</div>; })}{reconciliationReady && filteredPayments.length === 0 && <p className="rounded-xl border hairline p-6 text-center text-xs text-[var(--muted)]">No reconciliation records match the selected filters.</p>}</div>
          <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[1560px] text-xs"><thead className="bg-[var(--paper-2)] text-left text-[10px] uppercase text-[var(--muted)]"><tr>{["Time","Store","Reference","Order","Customer","Provider","Channel","Status","Amount","Provider transaction","Processed by","Action / Safaricom result"].map((header)=><th key={header} className="p-4">{header}</th>)}</tr></thead><tbody className="divide-y hairline">{(reconciliationReady ? filteredPayments : []).map((payment) => { const canVerify = payment.provider === "daraja" && payment.reference.startsWith("DBK-POS-") && (salesStaff ? ["failed", "timed_out"].includes(payment.status) : payment.status !== "paid"); const canRetryInventory = !salesStaff && payment.provider === "daraja" && payment.reference.startsWith("DBK-POS-") && payment.status === "paid" && payment.inventoryReviewRequired; const result = reconciliationResults[payment.reference]; const relatedPaid = relatedPaidAttempts.get(payment.reference); return <tr key={payment.id}><td className="p-4 whitespace-nowrap">{new Date(payment.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}</td><td className="p-4">{payment.storeLocationName || "Company / online"}</td><td className="p-4 font-medium">{payment.reference}</td><td className="p-4">{payment.orderNumber || "—"}</td><td className="p-4"><p>{payment.customerName || "—"}</p><p className="text-[10px] text-[var(--muted)]">{payment.customerPhone || "—"}</p></td><td className="p-4">{payment.provider || "—"}</td><td className="p-4">{reconciliationChannelLabels[reconciliationChannelOf(payment)]}<p className="mt-1 text-[10px] text-[var(--muted)]">{reconciliationMethod(payment)}</p></td><td className="p-4"><span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase ${statusClass(payment.status)}`}>{payment.status.replaceAll("_", " ")}</span>{payment.failureReason && <p className="mt-2 max-w-[220px] text-[10px] leading-4 text-[var(--muted)]">{payment.failureReason}</p>}</td><td className="p-4">{formatPosPaymentAmount(payment.amount)}{(payment.overpaidAmount||0)>0 && <p className="text-[10px] text-amber-700">Excess {formatPosPaymentAmount(payment.overpaidAmount||0)} · reconcile separately</p>}</td><td className="p-4">{payment.providerReceiptNumber || payment.providerTransactionId || "—"}</td><td className="p-4">{payment.processedByName || "—"}</td><td className="p-4 align-top">{relatedPaid && <div className="mb-2 max-w-[320px] rounded-lg bg-emerald-50 px-3 py-2 text-[10px] leading-4 text-emerald-800"><p className="font-semibold uppercase">Possible paid retry</p><p>Same phone + amount paid on {relatedPaid.orderNumber || relatedPaid.reference} at {new Date(relatedPaid.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}.</p></div>}{payment.inventoryReviewRequired && <div className="mb-2 max-w-[320px] rounded-lg bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-800"><p className="font-semibold uppercase">Paid · inventory review required</p><p>{payment.inventoryReconciliationReason || "Stock could not be reconciled after the confirmed payment."}</p></div>}{canVerify || canRetryInventory ? <button type="button" disabled={reconcilingReference === payment.reference} onClick={() => void reconcilePayment(payment)} className="rounded-full border border-[var(--brand-green)] px-3 py-2 text-[9px] font-semibold uppercase text-[var(--brand-green)] disabled:opacity-50">{reconcilingReference === payment.reference ? "Working…" : canRetryInventory ? "Retry Inventory" : "Verify M-PESA"}</button> : "—"}{result && <div className={`mt-2 max-w-[320px] rounded-lg px-3 py-2 text-[10px] leading-4 ${result.inventoryReviewRequired ? "bg-amber-50 text-amber-800" : result.state === "paid" ? "bg-emerald-50 text-emerald-800" : result.state === "failed" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}><p className="font-semibold uppercase">Safaricom result: {result.state}</p><p className="mt-1">{result.message}</p>{typeof result.providerResultCode === "number" && <p className="mt-1">ResultCode: {result.providerResultCode}</p>}</div>}</td></tr>; })}{reconciliationReady && filteredPayments.length === 0 && <tr><td colSpan={12} className="p-10 text-center text-[var(--muted)]">No reconciliation records match the selected filters.</td></tr>}</tbody></table></div>
        </div>}
        {tab === "audit" && canViewAudit && <SimpleTable headers={["Time","Event","Entity","Actor","Role","Detail"]} rows={audit.map((a)=>[new Date(a.createdAt).toLocaleString("en-KE"),a.eventType.replaceAll("_"," "),a.entityLabel||"—",a.actorName||"System",a.actorRole||"—",a.detail||"—"])} />}
      </main>
      {refundOrder && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="presentation" onMouseDown={(event)=>{ if(event.target === event.currentTarget && !refundSaving) setRefundOrder(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="refund-dialog-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-[var(--paper)] p-5 shadow-xl sm:p-7">
          <h2 id="refund-dialog-title" className="text-xl font-semibold">Return / refund · {refundOrder.receiptNumber}</h2>
          <p className="mt-2 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-xs"><strong>Original receipt: {refundOrder.receiptNumber}</strong> · Order {refundOrder.orderNumber}</p>
          <p className="mt-2 text-xs text-[var(--muted)]">Customer: {refundOrder.customerName} · Payment: {refundOrder.paymentProvider || refundOrder.paymentChannel || "manual"}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">Paid {formatMoney(refundOrder.amountPaid)} · Already refunded {formatMoney(refundOrder.refundedAmount)} · Refundable {formatMoney(Math.max(0,Math.round((Math.min(refundOrder.amountPaid,refundOrder.total)-refundOrder.refundedAmount)*100)/100))}</p>
          <form onSubmit={(event)=>void processRefund(event)} className="mt-5 grid gap-4">
            <label className="grid gap-1 text-xs font-semibold">Refund amount (KES)<input type="number" min="0" step="0.01" max={Math.max(0,Math.round((Math.min(refundOrder.amountPaid,refundOrder.total)-refundOrder.refundedAmount)*100)/100)} value={refundAmount} onChange={(event)=>setRefundAmount(event.target.value)} required className="min-h-11 rounded-lg border hairline bg-white px-3 font-normal" /></label>
            <label className="grid gap-1 text-xs font-semibold">Reason<textarea value={refundReason} onChange={(event)=>setRefundReason(event.target.value)} required rows={2} placeholder="Reason and condition of returned items" className="rounded-lg border hairline bg-white p-3 font-normal" /></label>
            {!refundOrder.id.startsWith("dbk64.order.DBK64-") && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={refundRestock} onChange={(event)=>setRefundRestock(event.target.checked)} className="mt-1"/><span>Return physical items to stock (select quantities below). Do not enable for lost, damaged or unreturned items.</span></label>}
            {refundRestock && !refundOrder.id.startsWith("dbk64.order.DBK64-") && <div className="grid gap-2 rounded-xl border hairline p-3"><p className="text-xs font-semibold">Quantities physically received for receipt {refundOrder.receiptNumber}</p><p className="text-[11px] text-[var(--muted)]">Only actual returned items increase stock. Prior returns for this receipt are also checked before saving; a goodwill refund can be recorded without restocking.</p>{refundLines.map((line)=><label key={line.key} className="flex items-center justify-between gap-3 text-xs"><span>{line.name} {line.variantId ? `(${line.variantId})` : ""} · sold {line.quantity}</span><input type="number" min="0" max={line.quantity} step="1" value={refundQuantities[line.key] || "0"} onChange={(event)=>setRefundQuantities((current)=>({...current,[line.key]:event.target.value}))} className="w-20 rounded-lg border hairline bg-white p-2 text-right" /></label>)}</div>}
            {refundOrder.balanceDue > 0 && !refundOrder.id.startsWith("dbk64.order.DBK64-") && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={refundCancelOutstanding} onChange={(event)=>setRefundCancelOutstanding(event.target.checked)} className="mt-1"/><span>Cancel remaining unpaid balance ({formatMoney(refundOrder.balanceDue)})</span></label>}
            {refundOrder.id.startsWith("dbk64.order.DBK64-") && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">This initiates a real Paystack refund for the customer. The provider may take time to process it. Stock will NOT be restored automatically; record inspected physical returns separately in Inventory.</p>}
            {Number(refundAmount) > 0 && refundOrder.paymentProvider?.toLowerCase() !== "paystack" && <div className="grid gap-3 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950"><p><strong>Manual refund confirmation required.</strong> This app will NOT send money through M-PESA, a bank or cash automatically. First complete the actual refund outside this system, then record its proof here.</p><label className="grid gap-1 font-semibold">External refund reference / receipt<input value={refundManualReference} onChange={(event)=>setRefundManualReference(event.target.value)} placeholder="M-PESA reversal / bank / cash voucher reference" className="min-h-10 rounded-lg border border-amber-300 bg-white px-3 font-normal" /></label><label className="flex gap-2"><input type="checkbox" checked={refundManualConfirmed} onChange={(event)=>setRefundManualConfirmed(event.target.checked)} /><span>I confirm the customer has actually received the refund externally.</span></label></div>}
            {Number(refundAmount) > 0 && refundOrder.paymentProvider?.toLowerCase() === "paystack" && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950">Paystack: submitting requests a provider refund. If submission fails or times out, check the provider dashboard before retrying; a provider refund could already have started. Pending means not yet confirmed.</p>}
            {refundError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-800">{refundError}</p>}
            <div className="flex justify-end gap-3 border-t hairline pt-4"><button type="button" onClick={()=>setRefundOrder(null)} disabled={refundSaving} className="min-h-10 rounded-full border hairline px-4 text-xs">Cancel</button><button type="submit" disabled={refundSaving} className="min-h-10 rounded-full bg-[var(--brand-green)] px-5 text-xs font-semibold !text-soft-cream disabled:opacity-50">{refundSaving ? "Submitting…" : refundOrder.id.startsWith("dbk64.order.DBK64-") ? "Request Paystack refund" : "Confirm return / refund"}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}

function DataPoint({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">{label}</p><p className="mt-1 break-words text-xs font-medium">{value}</p></div>; }

function MobileDataCards({ headers, rows, totalRow }: { headers: string[]; rows: string[][]; totalRow?: string[] }) {
  return <div className="grid gap-3 md:hidden">{rows.map((row, index) => <div key={index} className="rounded-xl border hairline bg-[var(--paper)] p-4"><div className="grid grid-cols-2 gap-x-4 gap-y-3">{row.map((cell, cellIndex) => <DataPoint key={`${index}-${cellIndex}`} label={headers[cellIndex] || `Field ${cellIndex + 1}`} value={cell} />)}</div></div>)}{rows.length === 0 && <p className="rounded-xl border hairline bg-[var(--paper)] p-6 text-center text-xs text-[var(--muted)]">No records available.</p>}{totalRow && <div className="rounded-xl border hairline bg-[var(--paper-2)] p-4 font-semibold"><div className="grid grid-cols-2 gap-x-4 gap-y-3">{totalRow.map((cell, cellIndex) => <DataPoint key={`total-${cellIndex}`} label={headers[cellIndex] || `Field ${cellIndex + 1}`} value={cell} />)}</div></div>}</div>;
}

function ReportTable({ title, headers, rows, totalRow }: { title: string; headers: string[]; rows: string[][]; totalRow?: string[] }) { return <div className="overflow-hidden rounded-2xl border hairline bg-[var(--paper)]"><h3 className="p-4 font-semibold">{title}</h3><div className="px-3 pb-3 md:hidden"><MobileDataCards headers={headers} rows={rows} totalRow={totalRow}/></div><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[420px] text-xs"><thead className="bg-[var(--paper-2)] text-left text-[10px] uppercase text-[var(--muted)]"><tr>{headers.map((header)=><th key={header} className="p-3">{header}</th>)}</tr></thead><tbody className="divide-y hairline">{rows.map((row,index)=><tr key={index}>{row.map((cell,cellIndex)=><td key={cellIndex} className="p-3">{cell}</td>)}</tr>)}{totalRow&&<tr className="bg-[var(--paper-2)] font-bold">{totalRow.map((cell,cellIndex)=><td key={cellIndex} className="p-3">{cell}</td>)}</tr>}</tbody></table></div></div>; }
function ProfitLossStatement({ report }: { report: Report }) {
  const operatingProfitClass = report.operatingProfit >= 0 ? "text-emerald-700" : "text-red-700";
  const summary = [
    { label: "Net sales", value: report.netSales },
    { label: "Gross profit", value: report.grossProfit },
    { label: "Operating profit", value: report.operatingProfit },
  ];
  const StatementRow = ({ label, amount, strong = false, negative = false, highlight = false }: { label: string; amount: number; strong?: boolean; negative?: boolean; highlight?: boolean }) => (
    <div className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 px-3 py-3 sm:gap-6 sm:px-5 text-sm ${strong ? "font-semibold" : ""} ${highlight ? "bg-[var(--paper-2)]" : ""}`}>
      <span className={strong ? "text-[var(--ink)]" : "text-[var(--muted)]"}>{label}</span>
      <span className={`min-w-0 break-words text-right tabular-nums ${strong ? "text-[var(--ink)]" : ""}`}>{negative && amount !== 0 ? `(${formatMoney(Math.abs(amount))})` : formatMoney(amount)}</span>
    </div>
  );

  return <section className="overflow-hidden rounded-2xl border hairline bg-[var(--paper)]">
    <div className="border-b hairline p-5 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="kicker text-[var(--muted)]">Profit &amp; Loss</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-[-0.03em]">Operating statement</h2>
          <p className="mt-2 max-w-3xl text-xs leading-5 text-[var(--muted)]">Revenue comes from completed sales. Cost of goods sold uses product procurement cost. Operating expenses are fetched from Expenditure ledger accounts for this report period; ledger accounts with no transactions are not displayed.</p>
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {summary.map((item) => <div key={item.label} className="dbk-metric rounded-xl border hairline bg-[var(--paper-2)] px-4 py-3"><p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{item.label}</p><p className={`dbk-metric-value mt-1 font-semibold ${item.label === "Operating profit" ? operatingProfitClass : ""}`}>{formatMoney(item.value)}</p></div>)}
      </div>
      {report.cogsFallbackLines > 0 && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-800">{report.cogsFallbackLines} historical sale/return line{report.cogsFallbackLines === 1 ? "" : "s"} did not contain a cost snapshot, so this report uses the product&apos;s current procurement cost for those lines. New sales snapshot procurement cost at the time of sale.</p>}
      {report.cogsUncostedLines > 0 && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-[10px] leading-4 text-red-800">{report.cogsUncostedLines} sale/return line{report.cogsUncostedLines === 1 ? " has" : "s have"} no procurement cost greater than zero. COGS and profit may be understated until those product costs are completed.</p>}
    </div>

    <div className="divide-y hairline">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-6 bg-[var(--paper-2)] px-5 py-2.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]"><span>Statement item</span><span className="min-w-[120px] text-right">Amount</span></div>

      <div>
        <div className="px-5 pb-1 pt-4 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">Revenue</div>
        <StatementRow label="Gross sales" amount={report.grossSales}/>
        <StatementRow label="Discounts and returns" amount={report.discountsAndReturns} negative/>
        <StatementRow label="Net sales" amount={report.netSales} strong highlight/>
      </div>

      <div>
        <div className="px-5 pb-1 pt-4 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">Cost of sales</div>
        <StatementRow label="Cost of goods sold" amount={report.costOfGoodsSold}/>
        <StatementRow label="Gross profit" amount={report.grossProfit} strong highlight/>
      </div>

      <div>
        <div className="px-5 pb-1 pt-4 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">Operating expenses</div>
        {report.expenseBreakdown.length > 0
          ? report.expenseBreakdown.map((row) => <StatementRow key={row.ledgerAccount} label={row.label} amount={row.amount}/>)
          : <div className="px-5 py-3 text-xs text-[var(--muted)]">No operating expenditure was recorded for this period.</div>}
        <StatementRow label="Total operating expenses" amount={report.operatingExpenses} strong highlight/>
      </div>

      <div className="bg-[var(--paper-2)]">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 px-5 py-4">
          <span className="text-base font-bold">Operating profit</span>
          <span className={`min-w-0 break-words text-right text-lg font-bold tabular-nums ${operatingProfitClass}`}>{formatMoney(report.operatingProfit)}</span>
        </div>
      </div>
    </div>
    <div className="border-t hairline px-5 py-3 text-[10px] text-[var(--muted)]">Discounts: {formatMoney(report.discounts)} · Returns: {formatMoney(report.returns)}</div>
  </section>;
}

function ExpenditureReport({ storeId, storeName, refresh }: { storeId: string; storeName: string; refresh: number }) {
  const [dates, setDates] = useState(expenseReportDates);
  const [applied, setApplied] = useState(dates);
  const [type, setType] = useState("");
  const [ledger, setLedger] = useState("");
  const [validation, setValidation] = useState("");
  const [result, setResult] = useState<{ key: string; rows: Expense[]; error?: string } | null>(null);
  const requestKey = JSON.stringify([storeId, applied.from, applied.to, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ from: applied.from, to: applied.to });
    if (storeId) params.set("store", storeId);
    void (async () => {
      try {
        const response = await fetch(`/api/backoffice/pos/expenses?${params}`, { cache: "no-store", signal: controller.signal });
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.expenses)) throw new Error(payload.message || "Unable to load expenditure report.");
        if (!controller.signal.aborted) setResult({ key: requestKey, rows: payload.expenses });
      } catch (cause) {
        if (!controller.signal.aborted) setResult({ key: requestKey, rows: [], error: cause instanceof Error ? cause.message : "Unable to load expenditure report." });
      }
    })();
    return () => controller.abort();
  }, [storeId, applied.from, applied.to, requestKey]);
  const current = result?.key === requestKey ? result : null;
  const accounts = expenseLedgerOptions(current?.rows || []);
  const filtered = filterExpenses(current?.rows || [], type, ledger);
  const dateLabel = (value: string) => new Date(value).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi" });
  const typeLabel = (value: string) => EXPENSE_TYPES.find(item => item.value === value)?.label || value.replaceAll("_", " ");
  const filtersDirty = dates.from !== applied.from || dates.to !== applied.to;
  const inputClass = "min-h-10 w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-xs text-[var(--ink)]";
  const labelClass = "grid min-w-0 gap-1 text-xs font-medium";
  const exportRows = filtered.rows.map(expense => ({ date: dateLabel(expense.expenseDate), store: expense.storeLocationName || "Company-wide", ledger: expense.ledgerAccount, type: typeLabel(expense.expenseType), payee: expense.staffName || "—", description: expense.description, amount: expense.amount, method: expense.paymentMethod || "—", recordedBy: expense.createdByName || "—" }));
  return <section className="min-w-0 space-y-3">
    <div className="rounded-2xl border hairline bg-[var(--paper)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Expenditure report</h2><p className="mt-1 text-xs text-[var(--muted)]">Filter recorded expenses by Kenyan business date, type and ledger account.</p></div>
        <ExportButtons title={`Decor by Kasiwa Expenditure - ${storeName} - ${applied.from} to ${applied.to}${type ? ` - ${typeLabel(type)}` : ""}${ledger ? ` - ${accounts.find(a => a.value === ledger)?.label || ledger}` : ""}`} disabled={!current || Boolean(current.error) || filtersDirty} columns={[{key:"date",label:"Date"},{key:"store",label:"Store"},{key:"ledger",label:"Ledger Account"},{key:"type",label:"Type"},{key:"payee",label:"Staff / Payee"},{key:"description",label:"Description"},{key:"amount",label:"Amount (KES)"},{key:"method",label:"Payment Method"},{key:"recordedBy",label:"Recorded By"}]} rows={exportRows}/>
      </div>
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); try { expenseReportWindow(dates.from, dates.to); setValidation(""); setApplied({...dates}); } catch (cause) { setValidation(cause instanceof Error ? cause.message : "Invalid dates."); } }}>
        <label className={labelClass}>From date<input required type="date" value={dates.from} onChange={event => {setDates(previous => ({...previous, from:event.target.value}));setValidation("");}} className={inputClass}/></label>
        <label className={labelClass}>To date<input required type="date" value={dates.to} onChange={event => {setDates(previous => ({...previous, to:event.target.value}));setValidation("");}} className={inputClass}/></label>
        <label className={labelClass}>Expense type<select value={type} onChange={event => setType(event.target.value)} className={inputClass}><option value="">All expense types</option>{EXPENSE_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className={labelClass}>Ledger account<select value={ledger} onChange={event => setLedger(event.target.value)} className={inputClass}><option value="">All ledger accounts</option>{ledger && !accounts.some(account => account.value === ledger) && <option value={ledger}>{ledger} (no records in period)</option>}{accounts.map(account => <option key={account.value} value={account.value}>{account.label}</option>)}</select></label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" className="min-h-10 rounded-full bg-[var(--brand-green)] px-5 text-xs font-semibold !text-soft-cream">Apply dates</button>
          <button type="button" className="min-h-10 rounded-full border hairline px-5 text-xs font-semibold" onClick={() => {const next = expenseReportDates();setDates(next);setApplied(next);setType("");setLedger("");setValidation("");}}>Reset filters</button>
        </div>
      </form>
      {validation && <p role="alert" className="mt-3 text-xs text-red-700">{validation}</p>}
      {filtersDirty && <p className="mt-3 text-xs text-[var(--muted)]">Apply dates to update the report and its exports.</p>}
      {!current ? <p role="status" className="mt-4 text-xs text-[var(--muted)]">Loading expenditure report…</p> : current.error ? <p role="alert" className="mt-4 text-xs text-red-700">{current.error} Use Refresh to retry.</p> : <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t hairline pt-4"><div><p className="text-xs text-[var(--muted)]">{applied.from} to {applied.to} · {filtered.rows.length} of {current.rows.length} records</p><p className="mt-1 text-xs text-[var(--muted)]">Total for matching expenses</p></div><p className="text-xl font-semibold tabular-nums">{formatMoney(filtered.total)}</p></div>}
    </div>
    {current && !current.error && (filtered.rows.length ? <SimpleTable headers={["Date","Store","Ledger Account","Type","Staff / Payee","Description","Amount","Recorded by"]} rows={filtered.rows.map(expense => [dateLabel(expense.expenseDate),expense.storeLocationName || "Company-wide",expense.ledgerAccount,typeLabel(expense.expenseType),expense.staffName || "—",expense.description,formatMoney(expense.amount),expense.createdByName || "—"])} /> : <p className="rounded-xl border hairline bg-[var(--paper)] p-6 text-center text-xs text-[var(--muted)]">No expenses match the selected filters.</p>)}
  </section>;
}

function SimpleTable({ headers, rows }: { headers: string[]; rows: string[][] }) { return <div className="overflow-hidden rounded-2xl border hairline bg-[var(--paper)]"><div className="p-3 md:hidden"><MobileDataCards headers={headers} rows={rows}/></div><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-xs"><thead className="bg-[var(--paper-2)] text-left text-[10px] uppercase text-[var(--muted)]"><tr>{headers.map((header)=><th key={header} className="p-4">{header}</th>)}</tr></thead><tbody className="divide-y hairline">{rows.map((row,index)=><tr key={index}>{row.map((cell,cellIndex)=><td key={cellIndex} className="p-4">{cell}</td>)}</tr>)}</tbody></table></div></div>; }
