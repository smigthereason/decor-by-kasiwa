"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Send, ShieldCheck } from "lucide-react";

import LiveDataState from "@/components/backoffice/LiveDataState";
import StatusPill from "@/components/backoffice/StatusPill";
import { mutateBackoffice, useLiveOperations } from "@/lib/operations/client";
import type { OrderStatus, PaymentStatus } from "@/lib/operations/types";
import { formatDateTime, formatKes } from "@/lib/operations/selectors";
import { isNeonOnlineOrderId } from "@/lib/db/dbk65-online-fulfilment-core";

type Mode = "admin" | "store";
type StoreLocationOption = { _id: string; name: string; code?: string; locationType?: "MAIN" | "BRANCH" };

const adminStatuses: OrderStatus[] = [
  "pending",
  "paid",
  "processing",
  "ready_for_store",
  "picking",
  "packed",
  "cancelled",
];

const storeStatuses: OrderStatus[] = ["ready_for_store", "picking", "packed"];
const paymentStatuses: PaymentStatus[] = ["pending", "paid", "refunded", "failed"];

export default function ManagerOrderDetailPage({ mode }: { mode: Mode }) {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params.id);
  const { data, loading, error, refresh } = useLiveOperations("orders");
  const order = data?.orders.find((item) => item.id === id);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [storeLocations, setStoreLocations] = useState<StoreLocationOption[]>([]);
  const basePath = mode === "admin" ? "/admin/orders" : "/store/orders";

  useEffect(() => {
    void fetch("/api/backoffice/store-locations", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { locations?: StoreLocationOption[] };
        if (response.ok) setStoreLocations(payload.locations || []);
      })
      .catch(() => undefined);
  }, []);

  if (!data) {
    return <div className="p-4 sm:p-6 lg:p-8"><LiveDataState loading={loading} error={error} onRetry={refresh} /></div>;
  }

  if (!order) {
    return (
      <div className="p-6">
        <Link href={basePath} className="underline">Back to orders</Link>
        <p className="mt-8 text-sm text-[var(--muted)]">Live order not found.</p>
      </div>
    );
  }

  const liveOrderId = order.id;
  const viewerRole = data.viewerRole;
  const isPosSale = order.salesChannel === "POS";
  const canAssignStore = viewerRole === "ADMIN" || viewerRole === "STORE";
  const dispatched = !isPosSale && (Boolean(order.dispatchedAt) || ["dispatched", "delivered"].includes(order.status));
  const neonOrder = isNeonOnlineOrderId(order.id);
  const canDispatch = !isPosSale && order.paymentStatus === "paid" && !dispatched &&
    order.status !== "cancelled" && (!neonOrder || order.status === 'packed');
  const nextNeonStatus: Partial<Record<OrderStatus, OrderStatus>> = {
    paid: 'processing', processing: 'ready_for_store', ready_for_store: 'picking', picking: 'packed',
  };
  const availableStatuses = neonOrder
    ? [order.status, nextNeonStatus[order.status]].filter((v): v is OrderStatus => Boolean(v))
    : mode === "admin" ? adminStatuses : storeStatuses;

  async function update(values: { status?: OrderStatus; paymentStatus?: PaymentStatus; storeLocationId?: string }) {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await mutateBackoffice(`/api/backoffice/orders/${encodeURIComponent(liveOrderId)}`, values);
      await refresh();
      setMessage("Order updated in Sanity.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Update failed.");
    } finally {
      setSaving(false);
    }
  }

  async function dispatchOrder() {
    if (saving || !canDispatch) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await mutateBackoffice(
        `/api/backoffice/orders/${encodeURIComponent(liveOrderId)}/dispatch`,
        {},
        "POST",
      );
      await refresh();
      setMessage(typeof result?.message === "string" ? result.message : "Order dispatched for delivery.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Dispatch failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-full bg-[var(--paper-2)]">
      <div className="border-b hairline bg-[var(--paper)] px-4 py-6 sm:px-6 lg:px-10">
        <Link href={basePath} className="group inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
          <ArrowLeft size={13} className="transition-transform group-hover:-translate-x-1" /> Back to orders
        </Link>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="kicker text-[var(--muted)]">{order.orderNumber}</p>
            <h1 className="mt-2 text-3xl font-medium tracking-[-0.04em]">{order.customerName}</h1>
            <p className="mt-2 text-sm text-[var(--muted)]">{formatDateTime(order.createdAt)} · {order.deliveryLocation}</p>
          </div>
          <div className="flex flex-wrap gap-2"><StatusPill value={order.status} /><StatusPill value={order.paymentStatus} />{Number(order.overpaidAmount || 0) > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-semibold uppercase text-amber-800">Overpaid · {formatKes(Number(order.overpaidAmount))} excess</span>}</div>
        </div>
        {message && <p className="mt-4 text-xs text-[var(--muted)]">{message}</p>}
      </div>

      <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)] lg:p-8">
        <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
          <h2 className="text-lg font-medium">Items</h2>
          <div className="mt-4 divide-y hairline">
            {order.lineItems.map((line) => (
              <div key={line.id} className="flex items-start justify-between gap-4 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[var(--paper-2)]">
                    {line.image ? (
                      <Image src={line.image} alt={line.name} fill sizes="64px" className="object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[9px] font-semibold uppercase text-[var(--muted)]">No image</div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{line.name}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">{line.category}{line.finish ? ` · ${line.finish}` : ""}{line.size ? ` · ${line.size}` : ""} · Qty {line.quantity}</p>
                  </div>
                </div>
                <p className="shrink-0 text-sm font-semibold">{formatKes(line.unitPrice * line.quantity)}</p>
              </div>
            ))}
          </div>
          <div className="mt-5 border-t hairline pt-4 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{formatKes(order.subtotal)}</span></div>
            {Number(order.discountAmount || 0) > 0 && <div className="mt-2 flex justify-between text-[var(--brand-green)]"><span>Discount</span><span>-{formatKes(Number(order.discountAmount || 0))}</span></div>}
            <div className="mt-2 flex justify-between"><span>Delivery</span><span>{formatKes(order.deliveryFee)}</span></div>
            <div className="mt-3 flex justify-between text-base font-semibold"><span>Total</span><span>{formatKes(order.total)}</span></div>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-xl border hairline bg-[var(--paper)] p-5">
            <p className="kicker text-[var(--muted)]">Customer</p>
            <p className="mt-3 text-sm font-semibold">{order.customerName}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">{order.customerEmail}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">{order.customerPhone || "No phone supplied"}</p>
            <p className="mt-3 text-xs leading-5">{order.deliveryLocation}</p>
            {order.customerNote && (
              <div className="mt-4 rounded-lg border hairline bg-[var(--paper-2)] p-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Customer note</p>
                <p className="mt-1 text-sm font-medium">{order.customerNote}</p>
              </div>
            )}
          </section>

          <section className="rounded-xl border hairline bg-[var(--paper)] p-5">
            <p className="kicker text-[var(--muted)]">Workflow</p>

            {isPosSale && (
              <div className="mt-4 rounded-lg border border-[var(--brand-green)]/15 bg-[var(--brand-green)]/[0.04] p-4">
                <p className="text-xs font-semibold text-[var(--brand-green)]">Physical POS sale</p>
                <p className="mt-2 text-[10px] leading-5 text-[var(--muted)]">
                  Sold by {order.soldByName || "staff"}{order.soldByRole ? ` · ${order.soldByRole.replaceAll("_", " ")}` : ""}
                  {order.soldAt ? ` · ${formatDateTime(order.soldAt)}` : ""}.
                </p>
                <p className="mt-2 text-[10px] leading-5 text-[var(--muted)]">
                  Payment channel: {order.paymentChannel === "external" ? "Manual Payment" : order.paymentChannel || "POS"}.
                  {order.paymentStatus === "paid" && order.currentFulfilmentStage
                    ? ` Current fulfilment stage: ${order.currentFulfilmentStage.toLowerCase()}.`
                    : order.paymentStatus !== "paid"
                      ? " Fulfilment has not started because payment was not completed."
                      : ""}
                </p>
              </div>
            )}

            {!isPosSale && !neonOrder && !dispatched && (
              <>
                <label className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Fulfilment store / location</label>
                <div className="relative mt-2 w-full">
                  <select
                    disabled={saving || !canAssignStore}
                    value={order.storeLocationId || ""}
                    onChange={(e) => void update({ storeLocationId: e.target.value })}
                    className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border hairline bg-[var(--paper)] py-2.5 pl-4 pr-11 text-sm font-medium outline-none transition-colors focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green)]/15 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="">Unassigned</option>
                    {storeLocations.map((location) => (
                      <option key={location._id} value={location._id}>
                        {location.name}{location.code ? ` · ${location.code}` : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                </div>
                {!canAssignStore && <p className="mt-2 text-[10px] text-[var(--muted)]">This order is locked to {order.storeLocationName || "your assigned store"}. Admin or Store Manager controls cross-store assignment.</p>}

                <label className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Preparation status</label>
                <div className="relative mt-2 w-full">
                  <select
                    disabled={saving}
                    value={availableStatuses.includes(order.status) ? order.status : availableStatuses[0]}
                    onChange={(e) => void update({ status: e.target.value as OrderStatus })}
                    className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border hairline bg-[var(--paper)] py-2.5 pl-4 pr-11 text-sm font-medium outline-none transition-colors focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green)]/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {availableStatuses.map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}
                  </select>
                  <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                </div>
              </>
            )}

            {mode === "admin" && !isPosSale && !neonOrder && !dispatched && (
              <>
                <label className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Payment status</label>
                <div className="relative mt-2 w-full">
                  <select
                    disabled={saving}
                    value={order.paymentStatus}
                    onChange={(e) => void update({ paymentStatus: e.target.value as PaymentStatus })}
                    className="min-h-11 w-full cursor-pointer appearance-none rounded-lg border hairline bg-[var(--paper)] py-2.5 pl-4 pr-11 text-sm font-medium outline-none transition-colors focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green)]/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {paymentStatuses.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                  <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                </div>
              </>
            )}

            {!isPosSale && !neonOrder && !dispatched ? (
              <button
                type="button"
                disabled={saving || !canDispatch}
                onClick={() => void dispatchOrder()}
                className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--brand-green)] px-4 text-[10px] font-semibold uppercase tracking-[0.08em] !text-soft-cream disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Send size={14} /> {saving ? "Working…" : "Dispatch for delivery"}
              </button>
            ) : !isPosSale && !neonOrder ? (
              <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900">
                <p className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck size={15} /> Dispatched once</p>
                <p className="mt-2 text-[10px] leading-5">
                  {order.dispatchedAt ? formatDateTime(order.dispatchedAt) : "Dispatch recorded"}{order.dispatchedByName ? ` · ${order.dispatchedByName}` : ""}
                </p>
                <p className="mt-2 text-[10px]">This action is locked so the same order cannot be dispatched twice.</p>
              </div>
            ) : null}

            {neonOrder && <div className="mt-4 rounded-lg border hairline bg-[var(--paper-2)] p-4 text-xs">
              <p className="font-semibold">Paid online order — {order.orderNumber}</p>
              <p className="mt-2">Use the assigned Fulfilment Workflow for processing, packing and dispatch. Do not create a second sale or move stock again.</p>
              <Link href={`/${mode}/workflow`} className="mt-3 inline-flex min-h-10 items-center rounded-full bg-[var(--brand-green)] px-4 font-semibold text-white">Open Fulfilment Workflow</Link>
            </div>}
            {!isPosSale && !canDispatch && !dispatched && order.paymentStatus !== "paid" && (
              <p className="mt-3 flex items-center gap-2 text-[10px] text-[var(--muted)]"><Check size={12} /> Dispatch becomes available after payment is confirmed.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
