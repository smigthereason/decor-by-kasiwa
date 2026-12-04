"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ArrowLeft, Boxes, Check, ImagePlus, MapPin, Pencil, Trash2, X } from "lucide-react";

import CatalogueDeletionDialog from "@/components/backoffice/CatalogueDeletionDialog";
import LiveDataState from "@/components/backoffice/LiveDataState";
import StatusPill from "@/components/backoffice/StatusPill";
import { useLiveOperations } from "@/lib/operations/client";
import type { InventoryItem } from "@/lib/operations/types";
import { availableStock, formatKes, stockStatus } from "@/lib/operations/selectors";

type Mode = "admin" | "store";

export default function ProductDetailPage({ mode }: { mode: Mode }) {
  const { data: session } = useSession();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const productId = decodeURIComponent(params.id);
  const { data, loading, error, refresh } = useLiveOperations("products");
  const product = data?.products.find((item) => item.id === productId);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archivedProductId, setArchivedProductId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<InventoryItem | null>(null);
  const [heroImageFile, setHeroImageFile] = useState<File | null>(null);
  const [heroPreviewUrl, setHeroPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (product) setDraft(product);
  }, [product]);

  useEffect(() => {
    if (!heroImageFile) {
      setHeroPreviewUrl(null);
      return;
    }

    const previewUrl = URL.createObjectURL(heroImageFile);
    setHeroPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [heroImageFile]);

  if (!data) {
    return <div className="p-4 sm:p-6 lg:p-8"><LiveDataState loading={loading} error={error} onRetry={refresh} /></div>;
  }

  const basePath = mode === "admin" ? "/admin/products" : "/store/products";
  const limitedSalesStaff = mode === "store" && session?.user?.role === "STORE_STAFF";
  const scopedManager = mode === "store" && session?.user?.role === "MANAGER";
  const hideProcurement = mode === "store" && (session?.user?.role === "MANAGER" || session?.user?.role === "STORE_STAFF");

  if (!product || !draft) {
    return (
      <div className="p-6">
        <Link href={basePath} className="text-sm underline">Back to products</Link>
        <p className="mt-8 text-sm text-[var(--muted)]">Product not found in the live Sanity catalogue.</p>
      </div>
    );
  }

  const liveProductId = product.id;
  const isArchived = product.archived === true || archivedProductId === liveProductId;
  const canArchive = mode === "admin" || session?.user?.role === "STORE" || session?.user?.role === "MANAGER";
  const displayedImage = heroPreviewUrl || product.image;

  function cancelEdit() {
    setDraft(product ?? null);
    setHeroImageFile(null);
    setMessage(null);
    setEditing(false);
  }

  async function archiveProduct() {
    if (!canArchive || archiving || isArchived) return;
    setArchiveConfirm(false);

    setArchiving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/backoffice/products/${encodeURIComponent(liveProductId)}/archive`, {
        method: "POST",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.archived !== true) throw new Error(typeof result?.message === "string" ? result.message : `Archive was not confirmed (HTTP ${response.status}). Reload the product to verify its status before retrying.`);
      setArchivedProductId(liveProductId);
      await refresh();
      setMessage("Product archived. Existing inventory and order history were preserved.");
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to archive the product.");
    } finally {
      setArchiving(false);
    }
  }

  async function save() {
    if (!draft || saving) return;

    if (!draft.name.trim()) {
      setMessage("Product name cannot be empty.");
      return;
    }

    const payload = new FormData();
    payload.set("name", draft.name.trim());
    payload.set("shortDescription", draft.shortDescription || "");
    payload.set("description", draft.description || "");
    if (!limitedSalesStaff) {
      if (!scopedManager) {
        payload.set("onHand", String(draft.onHand));
        payload.set("reserved", String(draft.reserved));
        payload.set("incoming", String(draft.incoming));
        payload.set("reorderPoint", String(draft.reorderPoint));
      }
      if (draft.ecommerceEnabled === false && draft.posEnabled === false) {
        setMessage("Select at least one sales channel: E-commerce or POS.");
        return;
      }
      if (!hideProcurement) payload.set("unitCost", String(draft.unitCost));
      payload.set("ecommerceEnabled", String(draft.ecommerceEnabled !== false));
      payload.set("posEnabled", String(draft.posEnabled !== false));
      payload.set("retailPrice", String(draft.retailPrice));
      if (!scopedManager) payload.set("location", draft.location);
      payload.set("available", String(draft.available !== false));
      payload.set("bestSeller", String(draft.bestSeller === true));
    }
    if (heroImageFile) payload.set("heroImage", heroImageFile);

    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/backoffice/products/${encodeURIComponent(liveProductId)}`, {
        method: "PATCH",
        body: payload,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof result?.message === "string" ? result.message : "Product update failed.");

      await refresh();
      setHeroImageFile(null);
      setEditing(false);
      setMessage(limitedSalesStaff ? "Product catalogue content updated." : "Product details, image and live inventory updated in Sanity.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Update failed.");
    } finally {
      setSaving(false);
    }
  }

  if (limitedSalesStaff) {
    return (
      <div className="min-h-full bg-[var(--paper-2)]">
        <div className="border-b hairline bg-[var(--paper)] px-4 py-6 sm:px-6 lg:px-10">
          <Link href={basePath} className="group mb-3 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]"><ArrowLeft size={13}/> Back to products</Link>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className="kicker text-[var(--muted)]">{product.sku}</p><h1 className="mt-2 text-2xl font-medium tracking-[-0.03em] sm:text-3xl">{editing ? draft.name : product.name}</h1><p className="mt-2 text-sm text-[var(--muted)]">{product.category}</p></div>
            {!editing ? <button type="button" onClick={() => { setMessage(null); setEditing(true); }} className="inline-flex items-center gap-2 rounded-full border hairline px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em]"><Pencil size={14}/> Edit catalogue details</button> : <div className="flex gap-2"><button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-green)] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] !text-soft-cream"><Check size={14}/>{saving ? "Saving…" : "Save"}</button><button type="button" disabled={saving} onClick={cancelEdit} className="inline-flex items-center gap-2 rounded-full border hairline px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em]"><X size={14}/>Cancel</button></div>}
          </div>
          <p className="mt-4 max-w-2xl text-xs leading-5 text-[var(--muted)]">Sales Staff can maintain customer-facing product content. Prices, costs and stock quantities are manager-only and are not shown on this screen.</p>
          {message && <p className="mt-4 text-xs text-[var(--muted)]">{message}</p>}
        </div>
        <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:p-8">
          <section className="rounded-xl border hairline bg-[var(--paper)] p-5">
            <p className="kicker text-[var(--muted)]">Product image</p>
            <div className="mt-4 aspect-[4/3] overflow-hidden rounded-lg border hairline bg-[var(--paper-2)] bg-cover bg-center" style={displayedImage ? { backgroundImage: `url("${displayedImage}")` } : undefined}>{!displayedImage && <div className="grid h-full place-items-center"><Boxes size={32} className="text-[var(--muted)]"/></div>}</div>
            {editing && <label className="mt-4 block rounded-xl border border-dashed hairline bg-[var(--paper-2)] p-4"><span className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]"><ImagePlus size={14}/> Replace hero image</span><input type="file" accept="image/*" onChange={(event) => setHeroImageFile(event.target.files?.[0] || null)} className="mt-3 block w-full text-xs"/></label>}
          </section>
          <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
            <p className="kicker text-[var(--muted)]">Catalogue content</p>
            {editing ? <div className="mt-5 grid gap-4"><label className="grid gap-2"><span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Product name</span><input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="min-h-11 rounded-lg border hairline px-3 text-sm"/></label><label className="grid gap-2"><span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Short description</span><textarea rows={3} value={draft.shortDescription || ""} onChange={(event) => setDraft({ ...draft, shortDescription: event.target.value })} className="rounded-lg border hairline p-3 text-sm leading-6"/></label><label className="grid gap-2"><span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Full description</span><textarea rows={8} value={draft.description || ""} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="rounded-lg border hairline p-3 text-sm leading-6"/></label></div> : <div className="mt-5 space-y-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Short description</p><p className="mt-2 text-sm leading-6">{product.shortDescription || "No short description added yet."}</p></div><div className="border-t hairline pt-4"><p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Full description</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6">{product.description || "No full description added yet."}</p></div></div>}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[var(--paper-2)]">
      {deleting && <CatalogueDeletionDialog productId={liveProductId} scope="*" onClose={()=>setDeleting(false)} onDeleted={()=>{setDeleting(false);router.push(`${basePath}?deleted=1`);router.refresh();}}/>}
      {archiveConfirm && <div role="dialog" aria-modal="true" aria-label="Archive product" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><div className="w-full max-w-md rounded-xl bg-[var(--paper)] p-6"><h2 className="text-lg font-semibold">Archive {product.name}?</h2><p className="mt-3 text-sm">Remove from all sales channels, retaining stock and variants. You can restore this product later.</p><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={()=>setArchiveConfirm(false)} className="rounded-full border hairline px-4 py-2">Cancel</button><button type="button" onClick={()=>void archiveProduct()} className="rounded-full bg-[var(--brand-green)] px-4 py-2 text-white">Archive</button></div></div></div>}
      <div className="border-b hairline bg-[var(--paper)] px-4 py-6 sm:px-6 lg:px-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link href={basePath} className="group mb-3 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
              <ArrowLeft size={13} className="transition-transform group-hover:-translate-x-1" /> Back to products
            </Link>
            <p className="kicker text-[var(--muted)]">{product.sku}</p>
            <h1 className="mt-2 text-2xl font-medium tracking-[-0.03em] sm:text-3xl lg:text-4xl">{editing ? draft.name : product.name}</h1>
            <p className="mt-2 text-sm text-[var(--muted)]">{product.category}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!editing ? (
              <>
                <Link href={`${basePath}/${encodeURIComponent(liveProductId)}/edit`} className="inline-flex items-center gap-2 rounded-full border hairline px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] transition hover:border-[var(--brand-green)]">
                  <Pencil size={14} /> Edit all details
                </Link>
                {canArchive && <button type="button" disabled={archiving} onClick={()=>setDeleting(true)} className="inline-flex items-center gap-2 rounded-full border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700"><Trash2 size={14}/> Delete product</button>}
                {canArchive && !isArchived && (
                  <button type="button" disabled={archiving} onClick={() => setArchiveConfirm(true)} className="inline-flex items-center gap-2 rounded-full border border-red-200 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-red-700 transition hover:bg-red-50 disabled:opacity-50">
                    <Trash2 size={14} /> {archiving ? "Archiving…" : "Archive"}
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-green)] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] !text-soft-cream disabled:opacity-50">
                  <Check size={14} /> {saving ? "Saving…" : "Save product"}
                </button>
                <button type="button" disabled={saving} onClick={cancelEdit} className="inline-flex items-center gap-2 rounded-full border hairline px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] disabled:opacity-50">
                  <X size={14} /> Cancel
                </button>
              </>
            )}
          </div>
        </div>
        {isArchived && <p className="mt-4 text-xs font-semibold text-[var(--muted)]">Archived — removed from active sales. Edit all details to restore sales channels.</p>}
        {message && <p role="status" className="mt-4 text-xs text-[var(--muted)]">{message}</p>}
      </div>

      <div className="grid grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.5fr)] lg:p-8">
        <div className="space-y-4">
          <div className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
            <p className="kicker text-[var(--muted)]">Product image</p>
            <div
              className="mt-4 aspect-[4/3] overflow-hidden rounded-lg border hairline bg-[var(--paper-2)] bg-cover bg-center"
              style={displayedImage ? { backgroundImage: `url("${displayedImage}")` } : undefined}
            >
              {!displayedImage && <div className="grid h-full place-items-center"><Boxes size={32} className="text-[var(--muted)]" /></div>}
            </div>
            {editing && (
              <label className="mt-4 block rounded-xl border border-dashed hairline bg-[var(--paper-2)] p-4">
                <span className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]"><ImagePlus size={14} /> Replace hero image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => setHeroImageFile(event.target.files?.[0] || null)}
                  className="mt-3 block w-full text-xs"
                />
                <span className="mt-2 block text-[10px] leading-4 text-[var(--muted)]">Leave empty to keep the current image. Maximum 12 MB.</span>
              </label>
            )}
            <div className="mt-4 flex items-center justify-between">
              <StatusPill value={stockStatus(product)} />
              <p className="text-sm font-semibold">{formatKes(draft.retailPrice)}</p>
            </div>
          </div>

          <div className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
            <p className="kicker text-[var(--muted)]">Location</p>
            {editing ? (
              <input value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} className="mt-3 w-full rounded-lg border hairline px-4 py-3 text-sm outline-none transition focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green)]/10" />
            ) : (
              <p className="mt-3 flex items-center gap-3 text-sm"><MapPin size={16} className="text-[var(--muted)]" />{product.location}</p>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="kicker text-[var(--muted)]">Catalogue content</p>
                <h2 className="mt-2 text-lg font-medium tracking-[-0.02em]">Product details</h2>
              </div>
              {!editing && <span className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Customer-facing</span>}
            </div>

            {editing ? (
              <div className="mt-5 grid gap-4">
                <label className="grid gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Product name</span>
                  <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-h-11 rounded-lg border hairline px-3 text-sm outline-none transition focus:border-[var(--brand-green)]" />
                </label>
                <label className="grid gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Short description</span>
                  <textarea rows={3} value={draft.shortDescription || ""} onChange={(e) => setDraft({ ...draft, shortDescription: e.target.value })} className="rounded-lg border hairline p-3 text-sm leading-6 outline-none transition focus:border-[var(--brand-green)]" />
                </label>
                <label className="grid gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Full description</span>
                  <textarea rows={7} value={draft.description || ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="rounded-lg border hairline p-3 text-sm leading-6 outline-none transition focus:border-[var(--brand-green)]" />
                </label>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Short description</p>
                  <p className="mt-2 text-sm leading-6 text-[var(--ink)]">{product.shortDescription || "No short description added yet."}</p>
                </div>
                <div className="border-t hairline pt-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Full description</p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--ink)]">{product.description || "No full description added yet."}</p>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border hairline bg-[var(--paper)] p-5 sm:p-6">
            <h2 className="text-lg font-medium tracking-[-0.02em]">Live stock details</h2>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {([[
                "On Hand", "onHand",
              ], [
                "Reserved", "reserved",
              ], [
                "Incoming", "incoming",
              ], [
                "Reorder", "reorderPoint",
              ]] as const).map(([label, field]) => (
                <div key={field} className="rounded-lg border hairline p-4">
                  <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">{label}</p>
                  {editing && !scopedManager ? (
                    <input type="number" min={0} value={draft[field]} onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })} className="mt-2 w-full rounded-md border hairline px-3 py-2.5 text-sm outline-none transition focus:border-[var(--brand-green)]" />
                  ) : (
                    <p className="mt-2 text-2xl font-medium">{product[field]}</p>
                  )}
                </div>
              ))}
            </div>

            {scopedManager && editing ? <p className="mt-5 rounded-lg border hairline bg-[var(--paper-2)] p-3 text-xs text-[var(--muted)]">Branch stock is managed from Inventory so quantities stay tied to your assigned store/location.</p> : null}

            <div className="mt-6 grid gap-4 border-t hairline pt-5 sm:grid-cols-4">
              {!hideProcurement && <div>
                <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Cost of production / initial cost</p>
                {editing ? (
                  <input type="number" min={0} value={draft.unitCost} onChange={(e) => setDraft({ ...draft, unitCost: Number(e.target.value) })} className="mt-2 w-full rounded-md border hairline px-3 py-2.5 text-sm outline-none transition focus:border-[var(--brand-green)]" />
                ) : (
                  <p className="mt-2 text-lg font-semibold">{formatKes(product.unitCost)}</p>
                )}
              </div>}
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Available</p>
                <p className="mt-2 text-lg font-semibold">{availableStock(product)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Retail price</p>
                {editing ? (
                  <input type="number" min={0} value={draft.retailPrice} onChange={(e) => setDraft({ ...draft, retailPrice: Number(e.target.value) })} className="mt-2 w-full rounded-md border hairline px-3 py-2.5 text-sm outline-none transition focus:border-[var(--brand-green)]" />
                ) : (
                  <p className="mt-2 text-lg font-semibold">{formatKes(product.retailPrice)}</p>
                )}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Sales channels</p>
                {editing ? (
                  <div className="mt-3 grid gap-2 text-sm">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={draft.ecommerceEnabled !== false} onChange={(e) => setDraft({ ...draft, ecommerceEnabled: e.target.checked })} /> E-commerce</label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={draft.posEnabled !== false} onChange={(e) => setDraft({ ...draft, posEnabled: e.target.checked })} /> POS</label>
                  </div>
                ) : (
                  <p className="mt-2 text-sm font-semibold">{isArchived ? "Disabled (archived)" : [product.ecommerceEnabled !== false ? "E-commerce" : null, product.posEnabled !== false ? "POS" : null].filter(Boolean).join(" + ") || "Disabled"}</p>
                )}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">Shop visibility</p>
                {editing ? (
                  <div className="mt-3 grid gap-2 text-sm">
                    <label className="flex items-center gap-2"><input type="checkbox" checked={draft.available !== false} onChange={(e) => setDraft({ ...draft, available: e.target.checked })} /> Available</label>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={draft.bestSeller === true} onChange={(e) => setDraft({ ...draft, bestSeller: e.target.checked })} /> Best seller</label>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className="text-lg font-semibold">{isArchived || product.available === false ? "Hidden" : "Available"}</span>
                    {product.bestSeller && <span className="self-center rounded-full bg-[var(--brand-green)] px-2.5 py-1 text-[9px] font-semibold uppercase !text-soft-cream">Best seller</span>}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
