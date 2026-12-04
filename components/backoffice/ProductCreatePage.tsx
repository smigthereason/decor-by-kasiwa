"use client";

import CatalogueDeletionDialog from "@/components/backoffice/CatalogueDeletionDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ImagePlus, LoaderCircle, Plus, Save, Trash2 } from "lucide-react";
import { validateAllocation, type LegacyLocation } from "@/lib/db/dbk151-allocation-core";
import { dbk143ProductCreatePreflight } from "@/lib/products/dbk143-product-create-validation";

type Option = { _id: string; title: string; slug?: string };
type StoreLocationOption = { _id: string; name: string; code?: string; locationType?: "MAIN" | "BRANCH" };
type OptionsPayload = { categories: Option[]; collections: Option[]; spaces: Option[]; styles: Option[]; products: Option[]; storeLocations: StoreLocationOption[]; stockAuthority?: "neon" | "sanity" };
type ExistingGalleryImage = { _key: string; assetRef: string; url?: string };
type VariantDraft = {
  _key?: string;
  title: string;
  colour: string;
  size: string;
  sku: string;
  price: string;
  stockQuantity: string;
  retired?: boolean;
  existingImageAssetRef?: string;
  imageUrl?: string;
  image?: File;
};
type EditorProduct = {
  _id: string;
  _rev?: string;
  name?: string;
  price?: number;
  wholesalePrice?: number;
  wholesaleMinQuantity?: number;
  procurementCost?: number;
  compareAtPrice?: number;
  rating?: number;
  reviewCount?: number;
  primaryCategory?: string;
  primaryCategoryTitle?: string;
  stockLocationIds?: string[];
  categories?: string[];
  collections?: string[];
  spaces?: string[];
  styles?: string[];
  pairings?: string[];
  merchandisedSamples?: string[];
  salePrice?: number;
  saleStartAt?: string;
  saleEndAt?: string;
  heroImage?: { assetRef?: string; url?: string } | null;
  gallery?: ExistingGalleryImage[];
  shortDescription?: string;
  description?: string;
  colours?: string[];
  variants?: Array<{
    _key?: string;
    title?: string;
    colour?: string;
    size?: string;
    sku?: string;
    price?: number;
    stockQuantity?: number;
    retired?: boolean;
    imageAssetRef?: string;
    imageUrl?: string;
  }>;
  materials?: string[];
  dimensions?: string;
  careInstructions?: string;
  initialStock?: number;
  nonVariantStock?: { onHand: number; incoming: number };
  legacyStockLocations?:LegacyLocation[];
  dbk190AllocationOtherStores?:boolean;
  dbk189DeletedVariants?:string[];
  dbk151Pending?:boolean; dbk151VariantAllocated?:boolean; dbk151AllocationCommitted?:boolean;
  ecommerceEnabled?: boolean;
  posEnabled?: boolean;
  featured?: boolean;
  newArrival?: boolean;
  bestSeller?: boolean;
  onSale?: boolean;
  available?: boolean;
  dbk189Archived?: boolean;
  inventory?: { _rev?: string; locationBalances?: Array<{ store?: { _ref?: string }; storeId?: string; onHand?: number; variants?: Array<{ variantId?: string; onHand?: number }> }>; location?: string; defaultStoreId?: string; defaultStoreName?: string; defaultStoreCode?: string; defaultStoreType?: "MAIN" | "BRANCH"; reserved?: number; incoming?: number; reorderPoint?: number; unitCost?: number } | null;
};

// Stable key from the first click: a repeated save is an update, never a new
// server-generated variant identity for the same user draft.
const blankVariant = (): VariantDraft => ({ _key: crypto.randomUUID().replace(/-/g, "").slice(0, 12), title: "", colour: "", size: "", sku: "", price: "", stockQuantity: "" });

function toLocalDateTimeInput(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const MAX_BACKOFFICE_UPLOAD_BYTES = 4 * 1024 * 1024;

async function readApiResponse<T extends Record<string, unknown>>(response: Response): Promise<T & { message?: string }> {
  const text = await response.text();
  if (!text.trim()) return {} as T & { message?: string };

  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as T & { message?: string };
    }
  } catch {
    // Some hosting/proxy errors are plain text rather than JSON. Handle them below.
  }

  const compact = text.replace(/\s+/g, " ").trim();
  if (/^\s*<(!doctype\s+html|html|head|body)\b/i.test(text) || response.headers.get("content-type")?.includes("text/html")) {
    return { message: `The server returned an unexpected page (${response.status}). Reload to verify the product before retrying.` } as T & { message?: string };
  }
  if (/request entity too large|payload too large|function_payload_too_large/i.test(compact)) {
    return {
      message: "The selected image upload is too large for the server. Keep the combined new image uploads below 4 MB and try again.",
    } as T & { message?: string };
  }

  return {
    message: compact.slice(0, 240) || `Request failed with status ${response.status}.`,
  } as T & { message?: string };
}

export default function ProductCreatePage({ productId, mode = "admin", assignedStoreId }: { productId?: string; mode?: "admin" | "manager" | "store"; assignedStoreId?: string }) {
  const router = useRouter();
  const [deleteVariantKey,setDeleteVariantKey]=useState<string|null>(null);
  const { data: session } = useSession();
  const canDeleteVariant = ["ADMIN","STORE","MANAGER"].includes(session?.user?.role || "");
  const canRemoveImages = session?.user?.role === "ADMIN" || session?.user?.role === "STORE";
  const [removingImage, setRemovingImage] = useState<string | null>(null);
  const isEditing = Boolean(productId);
  const managerMode = mode === "manager";
  const storeMode = mode !== "admin";
  const productBase = storeMode ? "/store/products" : "/admin/products";
  const [options, setOptions] = useState<OptionsPayload>({ categories: [], collections: [], spaces: [], styles: [], products: [], storeLocations: [] });
  const [product, setProduct] = useState<EditorProduct | null>(null);
  const [primaryCategory, setPrimaryCategory] = useState("");
  const [wholesalePriceInput, setWholesalePriceInput] = useState("");
  const [wholesaleMinimumInput, setWholesaleMinimumInput] = useState("");
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingProduct, setLoadingProduct] = useState(isEditing);
  const [neonInventory, setNeonInventory] = useState(false);
  const [saving, setSaving] = useState(false);
  const createRequestIdRef = useRef<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [allocation,setAllocation]=useState<Record<string,string>>({});
  const [showRemovedVariants, setShowRemovedVariants] = useState(false);
  // If Sanity committed the catalogue but Neon registration failed, a retry
  // must submit the SAME variant IDs with a fresh Sanity revision.
  const [retryVariantRegistration, setRetryVariantRegistration] = useState(false);
  const persistedVariantKeys = new Set((product?.variants || [])
    .map(variant => variant._key)
    .filter((key): key is string => Boolean(key)));
  const legacyLocations=product?.legacyStockLocations || [];
  const allocationVariants=(product?.dbk151Pending ? product.variants || [] : variants).filter(v=>!v.retired && v._key);
  const needsAllocation=isEditing && neonInventory && (Boolean(product?.dbk151Pending) || (variants.length>0 && (legacyLocations.length>0 || product?.dbk190AllocationOtherStores) && (!product?.dbk151VariantAllocated || product?.dbk190AllocationOtherStores || legacyLocations.some(l=>l.onHand>0||l.incoming>0) || variants.some(v=>!v._key||!persistedVariantKeys.has(v._key)))));
  const allocationRoleAllowed=['ADMIN','STORE','MANAGER'].includes(session?.user?.role || '');
  const allocationOtherStores=managerMode && Boolean(product?.dbk190AllocationOtherStores) && !product?.dbk151AllocationCommitted;
  const canAllocate=allocationRoleAllowed && !allocationOtherStores;
  const allocationRestriction=allocationOtherStores
    ? 'This product has legacy stock outside your assigned branch. A Store Manager or Admin must complete the full allocation.'
    : 'Variant stock allocation requires an authorised management role.';
  const [existingGallery, setExistingGallery] = useState<ExistingGalleryImage[]>([]);
  const [salesChannels, setSalesChannels] = useState({ ecommerce: true, pos: true });
  const [visibility, setVisibility] = useState({ available: true, featured: false, newArrival: false, bestSeller: false, onSale: false });
  const variantStockTotal = variants.reduce((total, variant) => {
    const quantity = Number(variant.stockQuantity);
    return total + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
  }, 0);
  const [selected, setSelected] = useState({
    categories: [] as string[],
    collections: [] as string[],
    spaces: [] as string[],
    styles: [] as string[],
    pairings: [] as string[],
    merchandisedSamples: [] as string[],
  });

  useEffect(() => {
    void fetch("/api/backoffice/products", { cache: "no-store" })
      .then(async (response) => {
        const payload = await readApiResponse<OptionsPayload>(response);
        if (!response.ok) throw new Error(payload.message || "Unable to load product options.");
        setOptions(payload);
        if (!isEditing) setNeonInventory(payload.stockAuthority === 'neon');
      })
      .catch((cause) => { setOptionsFailed(true); setMessage(cause instanceof Error ? cause.message : "Unable to load product options."); })
      .finally(() => setLoadingOptions(false));
  }, []);

  useEffect(() => {
    if (!productId) return;
    void fetch(`/api/backoffice/products/${encodeURIComponent(productId)}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await readApiResponse<{ product?: EditorProduct; stockAuthority?: string }>(response);
        if (!response.ok || !payload.product) throw new Error(payload.message || "Unable to load product.");
        const next = payload.product;
        setNeonInventory(payload.stockAuthority === "neon");
        setProduct(next);
        setPrimaryCategory(next.primaryCategory || "");
        setWholesalePriceInput(next.wholesalePrice != null && next.wholesalePrice !== 0 ? String(next.wholesalePrice) : "");
        setWholesaleMinimumInput(next.wholesalePrice && next.wholesalePrice > 0 && next.wholesaleMinQuantity ? String(next.wholesaleMinQuantity) : "");
        setSelected({
          categories: next.categories || [],
          collections: next.collections || [],
          spaces: next.spaces || [],
          styles: next.styles || [],
          pairings: next.pairings || [],
          merchandisedSamples: next.merchandisedSamples || [],
        });
        setSalesChannels({ ecommerce: next.ecommerceEnabled !== false, pos: next.posEnabled !== false });
        setVisibility({
          available: next.available !== false,
          featured: next.featured === true,
          newArrival: next.newArrival === true,
          bestSeller: next.bestSeller === true,
          onSale: next.onSale === true,
        });
        setExistingGallery(next.gallery || []);
        setVariants((next.variants || []).map((variant) => ({
          _key: variant._key,
          title: variant.title || "",
          colour: variant.colour || "",
          size: variant.size || "",
          sku: variant.sku || "",
          price: typeof variant.price === "number" ? String(variant.price) : "",
          stockQuantity: typeof variant.stockQuantity === "number" ? String(variant.stockQuantity) : "",
          retired: variant.retired === true,
          existingImageAssetRef: variant.imageAssetRef,
          imageUrl: variant.imageUrl,
        })));
      })
      .catch((cause) => setMessage(cause instanceof Error ? cause.message : "Unable to load product."))
      .finally(() => setLoadingProduct(false));
  }, [productId]);

  async function removeExistingImage(kind: "hero" | "gallery" | "variant", key?: string) {
    if (!canRemoveImages || !productId || !product?._rev || removingImage) return;
    if (!window.confirm("Remove this image from the product? This does not delete the original uploaded file.")) return;
    const target = `${kind}:${key || ""}`;
    setRemovingImage(target);
    setMessage(null);
    try {
      const response = await fetch(`/api/backoffice/products/${encodeURIComponent(productId)}/images`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, key, expectedRevision: product._rev }),
      });
      const payload = await readApiResponse<{ revision?: string }>(response);
      if (!response.ok || !payload.revision) throw new Error(payload.message || "Unable to remove image.");
      setProduct((current) => current && ({
        ...current, _rev: payload.revision,
        ...(kind === "hero" ? { heroImage: null } : {}),
        ...(kind === "gallery" ? { gallery: (current.gallery || []).filter((image) => image._key !== key) } : {}),
        ...(kind === "variant" ? { variants: (current.variants || []).map((variant) => variant._key === key ? { ...variant, imageUrl: undefined, imageAssetRef: undefined } : variant) } : {}),
      }));
      if (kind === "gallery") setExistingGallery((current) => current.filter((image) => image._key !== key));
      if (kind === "variant") setVariants((current) => current.map((variant) => variant._key === key ? { ...variant, existingImageAssetRef: undefined, imageUrl: undefined, image: undefined } : variant));
      setMessage("Image removed. Other product changes can still be saved normally.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to remove image.");
    } finally {
      setRemovingImage(null);
    }
  }

  // Saved variants must not be removed via the whole-product PATCH: a stale
  // product revision would reject an otherwise safe zero-stock retirement.
  async function updateRegisteredVariantStatus(variantKey: string, retired: boolean) {
    if (!productId || !canRemoveImages || saving) return;
    if (!product?._rev) { setMessage("Reload the product before changing variant status."); return; }
    if (!window.confirm(`${retired ? 'Remove this zero-stock variant from sales' : 'Restore this variant to sales'} now? This action saves immediately and reloads the editor. Other unsaved product edits will be discarded; save those first if needed.`)) return;
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/backoffice/products/${encodeURIComponent(productId)}/variant-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variantKey, retired, expectedRevision: product._rev }),
        cache: 'no-store',
      });
      const payload = await readApiResponse<{ revision?: string; code?: string; ok?: boolean }>(response);
      if (!response.ok || !payload.ok) {
        throw new Error(`${payload.message || 'Unable to change variant status.'}${payload.code ? ` (${payload.code})` : ''}`);
      }
      // An absent revision requires a full product reload before any further
      // whole-product save; never keep a known-stale revision in memory.
      let revision = payload.revision;
      if (!revision) {
        const freshResponse = await fetch(`/api/backoffice/products/${encodeURIComponent(productId)}`, { cache: 'no-store' });
        const fresh = await readApiResponse<{ product?: EditorProduct }>(freshResponse);
        revision = freshResponse.ok ? fresh.product?._rev : undefined;
      }
      setProduct(current => current ? {
        ...current, _rev: revision || undefined,
        variants: (current.variants || []).map(variant => variant._key === variantKey ? { ...variant, retired } : variant),
      } : current);
      setVariants(current => current.map(variant => variant._key === variantKey ? { ...variant, retired } : variant));
      // The product may also have changed in another session. Reload all fields
      // after the narrow write rather than allowing a stale full-form submit
      // to overwrite those changes with a freshly minted revision.
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to change variant status.');
    } finally {
      setSaving(false);
    }
  }

  function toggle(group: keyof typeof selected, id: string) {
    setSelected((current) => ({
      ...current,
      [group]: current[group].includes(id) ? current[group].filter((value) => value !== id) : [...current[group], id],
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loadingOptions || optionsFailed) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const catalogueOnly = isEditing && neonInventory && submitter?.getAttribute("data-save-mode") === "catalogue-only";
    if (catalogueOnly && !window.confirm("Save catalogue changes only? All unsaved variant edits and variant image selections will be discarded. Existing variants and stock are unchanged.")) return;
    setSaving(true);
    setMessage(null);
    setPricingError(null);
    if(product?.dbk151Pending && productId){
      try{
        if(!canAllocate) throw new Error(allocationRestriction);
        const plan=product.dbk151AllocationCommitted ? [] : validateAllocation(legacyLocations,(product.variants||[]).map(v=>v._key||''),legacyLocations.filter(l=>l.onHand>0).flatMap(l=>allocationVariants.map(v=>({locationId:l.locationId,variantId:v._key!,quantity:Number(allocation[JSON.stringify([l.locationId,v._key])]||0)}))));
        if(!window.confirm('Finish the pending allocation? Other unsaved catalogue edits are not applied.')){setSaving(false);return;}
        const res=await fetch(`/api/backoffice/products/${encodeURIComponent(productId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({productRevision:product._rev,variantAllocation:JSON.stringify(plan)})});
        const payload=await readApiResponse<{ok?:boolean}>(res);
        if(!res.ok) throw new Error(payload.message||'Allocation is pending. Reload and retry.');
        router.push(`${productBase}/${encodeURIComponent(productId)}`);router.refresh();
      }catch(e){setMessage(e instanceof Error?e.message:'Allocation could not finish.');setSaving(false);}
      return;
    }
    // Neon may already have stock rows, sales or audit records attached to a
    // registered variant ID. Never submit a draft that silently drops one.
    if (isEditing && neonInventory && !catalogueOnly) {
      const requestedKeys = new Set(variants.map(variant => variant._key).filter(Boolean));
      const missing = [...persistedVariantKeys].filter(key => !requestedKeys.has(key));
      if (missing.length) {
        setMessage("A registered variant was removed from this form. Reload to restore it before saving. Existing variant identities cannot be deleted; only unsaved new variants can be removed.");
        setSaving(false);
        return;
      }
    }
    const form = new FormData(event.currentTarget);
    if (managerMode && !isEditing) {
      // Read-only controls are still submitted by browsers. Never send inventory
      // fields that the manager create endpoint deliberately forbids.
      for (const key of ["onHand", "initialStock", "incoming", "reserved", "reorderPoint", "unitCost", "procurementCost"]) form.delete(key);
      if (assignedStoreId) form.set("storeLocationId", assignedStoreId);
    }
    if (!isEditing) {
      if (!createRequestIdRef.current) createRequestIdRef.current = crypto.randomUUID();
      form.set('createRequestId', createRequestIdRef.current);
    }
    // DBK-120: the live Neon ledger owns all stock and allocations. The product
    // editor may update variant metadata but must never submit cached quantities.
    if (isEditing && neonInventory) {
      for (const key of ["initialStock", "onHand", "incoming", "reserved", "location", "storeLocationId", "inventoryRevision"]) {
        form.delete(key);
      }
      // Do not send unchanged legacy inventory metadata on a catalogue edit.
      // The defaults are the same ones rendered by the inputs below.
      const unchangedNumber = (key: string, original: number) => {
        const raw = form.get(key);
        if (typeof raw === "string" && raw.trim() && Number(raw) === original) form.delete(key);
      };
      unchangedNumber("reorderPoint", product?.inventory?.reorderPoint ?? 5);
      unchangedNumber("procurementCost", product?.procurementCost ?? product?.inventory?.unitCost ?? 0);
    }
    if (isEditing) {
      if (product?._rev) form.set("productRevision", product._rev);
      if (!neonInventory && product?.inventory?._rev) form.set("inventoryRevision", product.inventory._rev);
    }
    // Never let a disabled select or a legacy orphan threshold corrupt the payload.
    if (!primaryCategory) {
      setMessage("Select a primary category before saving.");
      setSaving(false);
      event.currentTarget.querySelector<HTMLSelectElement>('[name="primaryCategory"]')?.focus();
      return;
    }
    if (isEditing && primaryCategory === product?.primaryCategory) form.delete("primaryCategory");
    else form.set("primaryCategory", primaryCategory);
    form.set("wholesalePrice", wholesalePriceInput);
    form.set("wholesaleMinQuantity", wholesalePriceInput.trim() && Number(wholesalePriceInput) !== 0 ? wholesaleMinimumInput : "");
    const retailPrice = Number(form.get("price"));
    const compareAtPrice = Number(form.get("compareAtPrice"));
    if (compareAtPrice > 0 && retailPrice > 0 && compareAtPrice <= retailPrice) {
      const error = "Compare-at price must be higher than the retail price.";
      setPricingError(error);
      setMessage(error);
      setSaving(false);
      event.currentTarget.querySelector<HTMLInputElement>('[name="compareAtPrice"]')?.focus();
      return;
    }
    // DBK181: apply the existing wholesale rules to both creation and editing.
    // Never guess a wholesale threshold: the business must choose when the price applies.
    const createIssue = dbk143ProductCreatePreflight({
      retailPrice,
      wholesalePrice: String(form.get("wholesalePrice") || ""),
      wholesaleMinQuantity: String(form.get("wholesaleMinQuantity") || ""),
      storeLocationId: String(form.get("storeLocationId") || ""),
      requiresInventoryLocation: !isEditing && !managerMode && neonInventory,
    });
    if (createIssue) {
      setMessage(createIssue.message);
      setSaving(false);
      event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${createIssue.field}"]`)?.focus();
      return;
    }
    // Preserve the existing references on unrelated edits; changing the primary
    // category still re-filters additional categories at the server boundary.
    if (isEditing && primaryCategory === product?.primaryCategory &&
        JSON.stringify(selected.categories) === JSON.stringify(product?.categories || [])) form.delete("categories");
    else form.set("categories", JSON.stringify(selected.categories));
    form.set("collections", JSON.stringify(selected.collections));
    form.set("spaces", JSON.stringify(selected.spaces));
    form.set("styles", JSON.stringify(selected.styles));
    form.set("pairings", JSON.stringify(selected.pairings.filter((id) => id !== productId)));
    form.set("merchandisedSamples", JSON.stringify(selected.merchandisedSamples.filter((id) => id !== productId)));
    for (const field of ["saleStartAt", "saleEndAt"] as const) {
      const value = form.get(field);
      if (!visibility.onSale) {
        form.set(field, "");
      } else if (typeof value === "string" && value.trim()) {
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) {
          setMessage(field === "saleStartAt" ? "Enter a valid sale start date and time." : "Enter a valid sale end date and time.");
          setSaving(false);
          event.currentTarget.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
          return;
        }
        form.set(field, date.toISOString());
      }
    }
    const saleStart = String(form.get("saleStartAt") || "");
    const saleEnd = String(form.get("saleEndAt") || "");
    if (saleStart && saleEnd && new Date(saleEnd).getTime() <= new Date(saleStart).getTime()) {
      setMessage("Sale end must be after sale start.");
      setSaving(false);
      event.currentTarget.querySelector<HTMLInputElement>('[name="saleEndAt"]')?.focus();
      return;
    }
    const salePrice = Number(form.get("salePrice"));
    if (salePrice > 0 && retailPrice > 0 && salePrice >= retailPrice) {
      setMessage("Sale price must be lower than the retail price.");
      setSaving(false);
      event.currentTarget.querySelector<HTMLInputElement>('[name="salePrice"]')?.focus();
      return;
    }
    form.set("galleryExisting", JSON.stringify(existingGallery.map((image) => ({ key: image._key, assetRef: image.assetRef }))));

    const unchangedDisabled = isEditing && product?.available === false && !visibility.available &&
      salesChannels.ecommerce === (product.ecommerceEnabled !== false) &&
      salesChannels.pos === (product.posEnabled !== false);
    if (!salesChannels.ecommerce && !salesChannels.pos && !unchangedDisabled) {
      setMessage("Select at least one sales channel: E-commerce or POS. Use Archive to remove a product from sales.");
      setSaving(false);
      return;
    }
    if (!visibility.available && !unchangedDisabled) {
      setMessage("Enable sales and select at least one sales channel, or keep the existing disabled settings.");
      setSaving(false);
      return;
    }
    form.set("ecommerceEnabled", String(salesChannels.ecommerce));
    form.set("posEnabled", String(salesChannels.pos));
    for (const [key, value] of Object.entries(visibility)) form.set(key, String(value));

    // DBK132: avoid unnecessary Neon variant registration.
    const signature = (v: {
      _key?: string; title?: string; colour?: string; size?: string;
      sku?: string; price?: string | number | null; retired?: boolean;
      existingImageAssetRef?: string; imageAssetRef?: string;
    }) => JSON.stringify([
      v._key || "", (v.title || "").trim(),
      (v.colour || "").trim(), (v.size || "").trim(),
      (v.sku || "").trim(),
      v.price === undefined || v.price === null || v.price === ""
        ? null : Number(v.price),
      v.existingImageAssetRef || v.imageAssetRef || "", v.retired === true,
    ]);

    const originals = product?.variants || [];
    const changed = !isEditing ||
      variants.length !== originals.length ||
      variants.some((v, i) =>
        Boolean(v.image) ||
        signature(v) !== signature(originals[i] || {})
      );

    if (!catalogueOnly && needsAllocation) {
      if (!canAllocate) {setMessage(allocationRestriction);setSaving(false);return;}
      try {
        const rows=legacyLocations.filter(l=>l.onHand>0).flatMap(l=>allocationVariants.map(v=>({locationId:l.locationId,variantId:v._key!,quantity:Number(allocation[JSON.stringify([l.locationId,v._key])] || '0')})));
        const plan=validateAllocation(legacyLocations,variants.map(v=>v._key||''),rows);
        if(!window.confirm(product?.dbk151Pending?'Finish the pending variant allocation? Other unsaved catalogue edits are not applied on resume.':'Confirm the physical quantities for every store. This changes stock identities, not the total number of units. Product sales will pause briefly during conversion.')) {setSaving(false);return;}
        form.set('variantAllocation',JSON.stringify(plan));
      } catch(e){setMessage(e instanceof Error?e.message:'Invalid stock allocation.');setSaving(false);return;}
    }
    if (!catalogueOnly && (changed || retryVariantRegistration || needsAllocation)) {
      form.set("variants", JSON.stringify(variants.map(({ image: _image, imageUrl: _imageUrl, stockQuantity: _stockQuantity, ...variant }) => ({
        ...variant,
        price: variant.price ? Number(variant.price) : null,
        ...(!managerMode && !neonInventory ? { stockQuantity: _stockQuantity !== "" ? Number(_stockQuantity) : 0 } : {}),
      }))));
    } else {
      form.delete("variants");
    }
    if (!catalogueOnly) variants.forEach((variant, index) => {
      if (variant.image) form.set(`variantImage-${index}`, variant.image);
    });

    const selectedUploads = Array.from(form.values()).filter(
      (value): value is File => value instanceof File && value.size > 0,
    );
    const totalUploadBytes = selectedUploads.reduce((total, file) => total + file.size, 0);
    if (totalUploadBytes > MAX_BACKOFFICE_UPLOAD_BYTES) {
      setMessage("The selected new images are too large to upload together. Keep the combined upload below 4 MB, then save again.");
      setSaving(false);
      return;
    }

    try {
      const endpoint = isEditing && productId ? `/api/backoffice/products/${encodeURIComponent(productId)}` : "/api/backoffice/products";
      let requestBody: BodyInit = form;
      const headers: HeadersInit = {};

      // Normal catalogue edits do not need multipart data. Sending JSON keeps the
      // request small and avoids proxy/serverless multipart payload limits.
      if (isEditing && selectedUploads.length === 0) {
        const jsonBody: Record<string, string> = {};
        for (const [key, value] of form.entries()) {
          if (typeof value === "string") jsonBody[key] = value;
        }
        requestBody = JSON.stringify(jsonBody);
        headers["Content-Type"] = "application/json";
      }

      const response = await fetch(endpoint, {
        method: isEditing ? "PATCH" : "POST",
        body: requestBody,
        headers,
      });
      const payload = await readApiResponse<{ productId?: string; code?: string }>(response);
      if (!response.ok) {
        if (payload.message?.includes("Compare-at price")) setPricingError(payload.message);
        if (!isEditing && payload.code === 'DBK142_STOCK_REGISTRATION_PENDING') {
          throw new Error(payload.message || 'Product setup is incomplete. Click Create Product again to resume.');
        }
        if (payload.code === 'DBK151_PENDING') {
          setMessage(payload.message || 'Allocation pending. Reload the editor before continuing.');
          setSaving(false);
          return;
        }
        if (isEditing && productId && payload.code === "DBK120_NEON_REGISTRATION_PENDING") {
          // Sanity saved successfully; refresh only its revision while keeping
          // unsaved UI draft content and immutable variant keys intact.
          const freshResponse = await fetch(`/api/backoffice/products/${encodeURIComponent(productId)}`,
            { cache: "no-store" });
          const fresh = await readApiResponse<{ product?: EditorProduct }>(freshResponse);
          if (freshResponse.ok && fresh.product?._rev) {
            setProduct(current => current ? { ...current, _rev: fresh.product!._rev } : current);
            setRetryVariantRegistration(true);
            throw new Error("The catalogue saved, but stock registration is incomplete. Variant IDs are preserved. Click Save again to retry registration.");
          }
          throw new Error("The catalogue saved but stock registration was not confirmed. Reload the product before retrying.");
        }
        const fallback = response.status === 409
          ? (isEditing ? 'Product changes were rejected. If you are adding variants to existing stock, reconcile the stock first. For non-variant edits, use Save catalogue changes only. Otherwise reload and retry.' : 'A product conflict was detected. Check existing products before retrying.')
          : response.status === 400
            ? 'The server rejected this product save (HTTP 400) without a specific validation message. Your changes are still in the editor. Contact support with the product ID and error code from the browser console.'
            : response.status === 403
              ? "Your account is not authorised to save this product. Check your role and assigned store with Admin. Your entered details are still here."
              : `Unable to ${isEditing ? "update" : "create"} product (${response.status}).`;
        const generic = !payload.message || /^(?:error\s*40[039]|bad request|request failed)$/i.test(payload.message.trim());
        // Diagnostic codes remain in the browser console, not the customer-facing message.
        console.warn('[Product save rejected]', {status:response.status, code:payload.code || 'UNSPECIFIED', productId});
        throw new Error(generic ? fallback : payload.message);
      }
      setRetryVariantRegistration(false);
      const destinationId = productId || payload.productId;
      if (!destinationId) throw new Error("Product saved but its ID was not returned.");
      router.push(`${productBase}/${encodeURIComponent(destinationId)}`);
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : `Unable to ${isEditing ? "update" : "create"} product.`);
      setSaving(false);
    }
  }

  if (loadingProduct || (isEditing && loadingOptions)) {
    return <div className="grid min-h-[50vh] place-items-center bg-[var(--paper-2)]"><div className="flex items-center gap-2 text-sm text-[var(--muted)]"><LoaderCircle size={16} className="animate-spin"/>Loading product editor…</div></div>;
  }

  if (isEditing && !product) {
    return <div className="p-8"><Link href={productBase} className="text-sm underline">Back to products</Link><p className="mt-6 text-sm text-red-700">{message || "Product could not be loaded."}</p></div>;
  }

  const inventory = product?.inventory;
  const stockLocationIds = product?.stockLocationIds || (inventory?.locationBalances || [])
    .map(row => row.store?._ref || row.storeId || "").filter(Boolean);
  const locationName = (id: string) => options.storeLocations.find(location => location._id === id)?.name
    || (id === inventory?.defaultStoreId ? inventory?.defaultStoreName : undefined) || id;
  const currentLocationBalance = inventory?.locationBalances?.find((row) =>
    (row.store?._ref || row.storeId) === inventory.defaultStoreId,
  );

  return (
    <div className="min-h-full bg-[var(--paper-2)]">
      {deleteVariantKey && productId && <CatalogueDeletionDialog productId={productId} scope={deleteVariantKey} onClose={()=>setDeleteVariantKey(null)} onDeleted={()=>window.location.reload()}/>}
      <header className="border-b hairline bg-[var(--paper)] px-4 py-6 sm:px-6 lg:px-10">
        <Link href={isEditing && productId ? `${productBase}/${encodeURIComponent(productId)}` : productBase} className="group inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]"><ArrowLeft size={13} className="transition-transform group-hover:-translate-x-1"/>{isEditing ? "Back to product" : "Back to products"}</Link>
        <p className="kicker mt-5 text-[var(--muted)]">Product catalogue</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.04em]">{isEditing ? `Edit ${product?.name || "product"}` : "Add a new product"}</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)]">{managerMode ? "Managers can edit catalogue details and prices. Stock quantities are read-only and production cost is hidden." : (isEditing ? "Every catalogue section available during product creation can be updated here." : "Create a product directly in the Decor By Kasiwa catalogue. New products start with zero stock; add inventory after saving.")}</p>
      </header>

      <form onSubmit={submit} className="mx-auto grid max-w-[1500px] gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:p-8">
        <div className="space-y-5">
          <Card title="Product details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Product name *" className="sm:col-span-2"><input name="name" defaultValue={product?.name || ""} required /></Field>
              <Field label="Retail price (KES) *"><input name="price" type="number" min="1" step="0.01" defaultValue={product?.price ?? ""} required /></Field>
              <div>
                <Field label="Compare-at price" hint="Original price shown crossed out during a sale"><input name="compareAtPrice" type="number" min="0" step="0.01" defaultValue={product?.compareAtPrice ?? ""} aria-invalid={Boolean(pricingError)} onChange={() => setPricingError(null)} /></Field>
                {pricingError && <p role="alert" className="mt-2 text-xs font-medium text-red-700">{pricingError}</p>}
              </div>
              <Field label="Wholesale price (KES)" hint="Optional discounted unit price"><input name="wholesalePrice" type="number" min="0" step="0.01" value={wholesalePriceInput} onChange={event => setWholesalePriceInput(event.target.value)} /></Field>
              <Field label="Wholesale minimum quantity" hint="Required when wholesale price is set. Choose 2 or more units."><input name="wholesaleMinQuantity" type="number" min="2" step="1" value={wholesaleMinimumInput} disabled={!(Number(wholesalePriceInput) > 0)} required={Number(wholesalePriceInput) > 0} onChange={event => setWholesaleMinimumInput(event.target.value)} /></Field>
              <p className="sm:col-span-2 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-[11px] leading-5 text-[var(--muted)]">Retail-only products: leave wholesale price blank (or zero); no minimum quantity is needed. When a wholesale price is set, quantities below the threshold use the retail price. At the threshold and above, the wholesale unit price applies automatically in cart, checkout and POS.</p>
              <Field label="Primary category *" className="sm:col-span-2"><select name="primaryCategory" required disabled={loadingOptions || optionsFailed} value={primaryCategory} onChange={event => setPrimaryCategory(event.target.value)}><option value="">Select category</option>{product?.primaryCategory && !options.categories.some(item => item._id === product.primaryCategory) && <option value={product.primaryCategory}>{product.primaryCategoryTitle || "Existing category (not in current options)"}</option>}{options.categories.map((item)=><option key={item._id} value={item._id}>{item.title}</option>)}</select></Field>
              <Field label="Short description" className="sm:col-span-2"><textarea name="shortDescription" rows={3} defaultValue={product?.shortDescription || ""}/></Field>
              <Field label="Full description" className="sm:col-span-2"><textarea name="description" rows={6} defaultValue={product?.description || ""}/></Field>
            </div>
          </Card>

          <Card title="Images">
            {product?.heroImage?.url && <div className="mb-4"><p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Current hero image</p><img src={product.heroImage.url} alt="Current product hero" className="h-36 w-36 rounded-xl border hairline object-cover" />{canRemoveImages && <button type="button" disabled={Boolean(removingImage) || saving} onClick={() => void removeExistingImage("hero")} className="ml-3 inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-2 text-xs text-red-700 disabled:opacity-50"><Trash2 size={13}/>Remove hero image</button>}</div>}
            <div className="grid gap-4 sm:grid-cols-2">
              <FileField label={isEditing ? "Replace hero image" : "Hero image"} name="heroImage" />
              <FileField label={isEditing ? "Add gallery images" : "Gallery images"} name="galleryImages" multiple />
            </div>
            {isEditing && existingGallery.length > 0 && <div className="mt-5"><p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">Current gallery</p><div className="flex flex-wrap gap-3">{existingGallery.map((image, index)=><div key={image._key} className="relative"><div className="h-24 w-24 overflow-hidden rounded-xl border hairline bg-[var(--paper-2)]">{image.url ? <img src={image.url} alt={`Gallery ${index+1}`} className="h-full w-full object-cover"/> : null}</div>{canRemoveImages && <button type="button" disabled={Boolean(removingImage) || saving} onClick={()=>void removeExistingImage("gallery", image._key)} className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full border bg-[var(--paper)] shadow disabled:opacity-50" aria-label={`Remove gallery image ${index+1}`}><Trash2 size={12}/></button>}</div>)}</div></div>}
          </Card>

          <Card title="Product details & care">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Colours" hint="Comma or new-line separated"><textarea name="colours" rows={3} defaultValue={(product?.colours || []).join(", ")}/></Field>
              <Field label="Materials / finishes" hint="Comma or new-line separated"><textarea name="materials" rows={3} defaultValue={(product?.materials || []).join(", ")}/></Field>
              <Field label="Dimensions"><input name="dimensions" defaultValue={product?.dimensions || ""} /></Field>
              <Field label="Care instructions"><textarea name="careInstructions" rows={3} defaultValue={product?.careInstructions || ""}/></Field>
            </div>
          </Card>

          <Card title="Variants" action={<div className="flex items-center gap-2">
            {variants.some(v=>v.retired && !product?.dbk189DeletedVariants?.includes(v._key || "")) && <button type="button" onClick={()=>setShowRemovedVariants(v=>!v)} className="rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase">{showRemovedVariants ? 'Hide removed' : `Show removed (${variants.filter(v=>v.retired && !product?.dbk189DeletedVariants?.includes(v._key || "")).length})`}</button>}
            <button type="button" disabled={Boolean(product?.dbk151Pending)} onClick={()=>setVariants((current)=>[...current,blankVariant()])} className="inline-flex items-center gap-2 rounded-full border hairline px-3 py-2 text-[9px] font-semibold uppercase"><Plus size={12}/>Add variant</button>
          </div>}>
            <p className="mb-4 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-[11px] leading-5 text-[var(--muted)]">{neonInventory
              ? "Stock is managed through Inventory. New products and variants start with zero stock. Saved variant identifiers are retained to protect stock and sales history."
              : "Stock quantities are company totals. Saving allocates the unassigned remainder to the selected inventory location; stock already at other stores is preserved."}</p>
            {variants.length === 0 ? <p className="text-sm text-[var(--muted)]">No variants. The product will use its main price and stock.</p> : <div className="space-y-3">{variants.map((variant,index)=>product?.dbk189DeletedVariants?.includes(variant._key || "") || (variant.retired && !showRemovedVariants) ? null : <div key={variant._key || index} className="rounded-xl border hairline bg-[var(--paper-2)] p-4"><div className="mb-3 flex items-center justify-between"><p className="text-xs font-semibold">Variant {index+1}{variant.retired ? ' · Removed from sales' : ''}</p>{isEditing && neonInventory && variant._key && persistedVariantKeys.has(variant._key)
  ? (variant.retired
    ? (canRemoveImages ? <button type="button" disabled={saving} onClick={()=>void updateRegisteredVariantStatus(variant._key!, false)} className="rounded-full border hairline px-3 py-1 text-xs">Restore variant</button> : <span className="text-xs text-[var(--muted)]">Retained · restoration restricted</span>)
    : canDeleteVariant ? <button type="button" disabled={saving} onClick={()=>setDeleteVariantKey(variant._key!)} className="inline-flex items-center gap-1 text-xs text-red-700"><Trash2 size={13}/>Delete variant</button> : <span className="text-xs text-[var(--muted)]">Registered</span>)
  : <button type="button" onClick={()=>setVariants((current)=>current.filter((_,i)=>i!==index))} aria-label={`Remove unsaved variant ${index+1}`}><Trash2 size={14}/></button>}</div>{variant.imageUrl && !variant.image && <div className="mb-3 flex items-center gap-2"><img src={variant.imageUrl} alt="Current variant" className="h-20 w-20 rounded-lg border hairline object-cover"/>{canRemoveImages && variant._key && <button type="button" disabled={Boolean(removingImage) || saving} onClick={() => void removeExistingImage("variant", variant._key)} className="inline-flex items-center gap-1 rounded-full border border-red-200 px-3 py-2 text-xs text-red-700 disabled:opacity-50"><Trash2 size={13}/>Remove variant image</button>}</div>}<div className="grid gap-3 sm:grid-cols-3">{(["title","colour","size","sku","price","stockQuantity"] as const).map((key)=><Field key={key} label={key === "stockQuantity" ? "Stock (read-only)" : key[0].toUpperCase()+key.slice(1)}><input type={["price","stockQuantity"].includes(key)?"number":"text"} min={["price","stockQuantity"].includes(key)?0:undefined} value={variant[key]} readOnly={(managerMode || neonInventory) && key === "stockQuantity"} aria-readonly={(managerMode || neonInventory) && key === "stockQuantity"} onChange={(e)=>{if ((managerMode || neonInventory) && key === "stockQuantity") return;setVariants((current)=>current.map((item,i)=>i===index?{...item,[key]:e.target.value}:item));}}/></Field>)}</div><label className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">{variant.imageUrl ? "Replace variant image" : "Variant image"}<input type="file" accept="image/*" onChange={(e)=>setVariants((current)=>current.map((item,i)=>i===index?{...item,image:e.target.files?.[0]}:item))} className="mt-2 block w-full text-xs normal-case tracking-normal"/></label>{variant.image && <button type="button" onClick={() => setVariants((current) => current.map((item, i) => i === index ? { ...item, image: undefined } : item))} className="mt-2 inline-flex items-center gap-1 text-xs text-red-700"><Trash2 size={12}/>Clear selected variant image</button>}</div>)}</div>}
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Inventory">
            {isEditing && inventory?.defaultStoreId && <p className="mb-4 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-xs text-[var(--muted)]">
              Currently allocated to {inventory.defaultStoreName || "this store"}: <strong>{currentLocationBalance?.onHand ?? 0} unit(s)</strong>.
              {managerMode ? "Stock quantities are read-only and scoped to your assigned branch." : "The stock fields below show company-wide totals; saving will assign only the unallocated balance to this store. Other stores are preserved."}
            </p>}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {variants.length > 0 ? (
                <Field label="Total stock" hint="Calculated automatically from variant quantities">
                  <input key="variant-total" type="number" min="0" value={variantStockTotal} readOnly aria-readonly="true" />
                </Field>
              ) : (
                <Field label="Initial stock" hint={neonInventory ? 'New products start at zero; use Inventory to add stock.' : 'Company total; unallocated units will be assigned to the selected store on save'}>
                  <input key="initial-stock" name={managerMode ? undefined : "initialStock"} type="number" min="0" readOnly={managerMode || neonInventory} aria-readonly={managerMode || neonInventory} defaultValue={product?.initialStock ?? 0} />
                </Field>
              )}
              <Field label="Incoming"><input name={managerMode ? undefined : "incoming"} type="number" min="0" readOnly={managerMode || neonInventory} aria-readonly={managerMode || neonInventory} defaultValue={inventory?.incoming ?? 0} /></Field>
              <Field label="Reorder level"><input name={managerMode ? undefined : "reorderPoint"} type="number" min="0" readOnly={managerMode} aria-readonly={managerMode} defaultValue={inventory?.reorderPoint ?? 5} /></Field>
              {!managerMode && <Field label="Cost of Production / Initial Cost (KES)" hint="Used as procurement cost / COGS in profit & loss"><input name="procurementCost" type="number" min="0" step="0.01" defaultValue={product?.procurementCost ?? inventory?.unitCost ?? 0} /></Field>}
              {isEditing && neonInventory ? (
                <div className="sm:col-span-2 space-y-2 rounded-xl border hairline p-3 text-sm">
                  <p className="font-semibold">Inventory locations (read-only)</p>
                  <p>Default store: {inventory?.defaultStoreId ? locationName(inventory.defaultStoreId) : "No default store recorded"}</p>
                  <p>{managerMode ? "Your registered stock location" : "Registered stock locations"}: {stockLocationIds.length ? stockLocationIds.map(locationName).join(", ") : "No allocated stock locations"}</p>
                  <p className="text-xs text-[var(--muted)]">Existing location assignments and stock balances are retained when saving catalogue changes. Use Inventory to manage stock locations and transfers.</p>
                </div>
              ) : (
              <Field label={!isEditing && neonInventory ? "Inventory location *" : "Inventory location"} hint={!isEditing && neonInventory ? "Required for new products. Starting stock is zero; add stock through Inventory after saving." : "Default assignment; stock balances are still tracked per location"} className="sm:col-span-2 lg:col-span-1 xl:col-span-2">
                <div className="relative">
                  <select name="storeLocationId" value={assignedStoreId} defaultValue={assignedStoreId ? undefined : inventory?.defaultStoreId || ""} disabled={managerMode} required={!isEditing && !managerMode && neonInventory} className="min-h-11 w-full appearance-none rounded-lg border bg-[var(--paper)] pl-4 pr-11 text-sm">
                    <option value="">{!isEditing && neonInventory ? "Select an inventory location" : "Unassigned (default)"}</option>
                    {assignedStoreId && !options.storeLocations.some(location => location._id === assignedStoreId) && <option value={assignedStoreId}>Assigned store (not in active locations)</option>}
                    {inventory?.defaultStoreId && !options.storeLocations.some(location => location._id === inventory.defaultStoreId) && <option value={inventory.defaultStoreId}>{inventory.defaultStoreName || "Existing default store"} (not in active locations)</option>}
                    {options.storeLocations.map((location) => <option key={location._id} value={location._id}>{location.name}{location.locationType ? ` · ${location.locationType === "MAIN" ? "Main" : "Branch"}` : ""}{location.code ? ` · ${location.code}` : ""}</option>)}
                  </select>
                  {managerMode && isEditing && <input type="hidden" name="storeLocationId" value={inventory?.defaultStoreId || ""} />}
                  <ChevronDown size={15} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"/>
                </div>
              </Field>
              )}
            </div>
          </Card>

          <Card title="Merchandising">
            <OptionGroup title="Additional categories" items={options.categories} selected={selected.categories} onToggle={(id)=>toggle("categories",id)} />
            <OptionGroup title="Collections" items={options.collections} selected={selected.collections} onToggle={(id)=>toggle("collections",id)} />
            <OptionGroup title="Shop by Space" items={options.spaces} selected={selected.spaces} onToggle={(id)=>toggle("spaces",id)} />
            <OptionGroup title="Shop by Style" items={options.styles} selected={selected.styles} onToggle={(id)=>toggle("styles",id)} />
            <OptionGroup title="Pair it with" searchable items={options.products.filter((item) => item._id !== productId)} selected={selected.pairings} onToggle={(id)=>toggle("pairings",id)} />
            <p className="-mt-3 mb-5 text-[10px] leading-4 text-[var(--muted)]">Curate complementary products, for example flowers that should be suggested with a vase.</p>
            <OptionGroup title="Merchandised samples" searchable items={options.products.filter((item) => item._id !== productId)} selected={selected.merchandisedSamples} onToggle={(id)=>toggle("merchandisedSamples",id)} />
            <p className="-mt-3 text-[10px] leading-4 text-[var(--muted)]">Choose products that demonstrate a styled or merchandised arrangement alongside this item.</p>
          </Card>

          <Card title="Sales channels">
            <p className="mb-4 text-xs leading-5 text-[var(--muted)]">Choose at least one sales channel. Keep both enabled to sell online and at the POS. Use Archive to remove a product from all sales channels.</p>
            {isEditing && product?.dbk189Archived === true && !product.dbk151Pending && <p className="mb-4 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-xs">Archived from active sales. You can save catalogue edits with both channels off. To restore sales, select the intended channels and Enable sales below, then save.</p>}
            {isEditing && product?.available === false && !product.dbk189Archived && !product.dbk151Pending && <p className="mb-4 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-xs">Sales are currently disabled for this product. To enable sales, select a channel and Enable sales below, then save. Existing settings are retained unless you explicitly enable sales.</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <ChannelToggle label="E-commerce" description="Customer-facing online shop" checked={salesChannels.ecommerce} onChange={(checked) => setSalesChannels((current) => ({ ...current, ecommerce: checked }))} />
              <ChannelToggle label="Point of Sale" description="Admin/store POS only" checked={salesChannels.pos} onChange={(checked) => setSalesChannels((current) => ({ ...current, pos: checked }))} />
            </div>
          </Card>

          <Card title="Visibility">
            <p className="mb-4 rounded-xl border hairline bg-[var(--paper-2)] p-3 text-[11px] leading-5 text-[var(--muted)]">Pricing order: <strong className="text-[var(--ink)]">Compare-at price</strong> is the original/reference price and must be above <strong className="text-[var(--ink)]">Retail price</strong>. When <strong className="text-[var(--ink)]">On sale</strong> is enabled, <strong className="text-[var(--ink)]">Sale price</strong> must be below Retail price. The storefront and POS calculate and display the saving percentage automatically.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {isEditing && product?.available === false && <VisibilityToggle label="Enable sales" checked={visibility.available} onChange={(checked)=>setVisibility((current)=>({...current,available:checked}))}/>}
              <VisibilityToggle label="Featured" checked={visibility.featured} onChange={(checked)=>setVisibility((current)=>({...current,featured:checked}))}/>
              <VisibilityToggle label="New arrival" checked={visibility.newArrival} onChange={(checked)=>setVisibility((current)=>({...current,newArrival:checked}))}/>
              <VisibilityToggle label="Best seller" checked={visibility.bestSeller} onChange={(checked)=>setVisibility((current)=>({...current,bestSeller:checked}))}/>
              <VisibilityToggle label="On sale (promotional discount)" checked={visibility.onSale} onChange={(checked)=>setVisibility((current)=>({...current,onSale:checked}))}/>
            </div>
            {visibility.onSale && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <Field label="Sale price" hint="Must be lower than retail price"><input name="salePrice" type="number" min="0" step="0.01" defaultValue={product?.salePrice ?? ""} /></Field>
                <Field label="Sale starts" hint="Optional"><input name="saleStartAt" type="datetime-local" defaultValue={toLocalDateTimeInput(product?.saleStartAt)} /></Field>
                <Field label="Sale ends" hint="Optional"><input name="saleEndAt" type="datetime-local" defaultValue={toLocalDateTimeInput(product?.saleEndAt)} /></Field>
              </div>
            )}
          </Card>

          <Card title="Social proof (optional)">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"><Field label="Display rating (4.0–4.8)"><input name="rating" type="number" min="4" max="4.8" step="0.1" defaultValue={product?.rating ?? ""} /></Field><Field label="Review count"><input name="reviewCount" type="number" min="0" step="1" defaultValue={product?.reviewCount ?? ""} /></Field></div>
          </Card>

          {needsAllocation && <Card title="Allocate existing stock to variants">
            <div className="space-y-4 text-sm">
              <p className="text-[var(--muted)]">{managerMode ? 'Enter the physical quantity of each colour or size at your assigned branch.' : 'Enter the physical quantity of each colour or size at every store.'} Quantities must match the current stock exactly. Nothing is transferred between stores.</p>
              {product?.dbk151Pending && <p role="status" className="rounded-xl bg-amber-50 p-3 text-amber-900">A conversion is pending. Sales are paused for this product. Reload after any failed attempt, then finish allocation. Other edits are not saved during resume.</p>}
              {!canAllocate && <p role="alert" className="text-red-700">{allocationRestriction}</p>}
              {!product?.dbk151AllocationCommitted && legacyLocations.some(l=>l.incoming>0) && <p role="alert" className="text-red-700">Stock allocation is blocked by {legacyLocations.filter(l=>l.incoming>0).map(l=>`${l.incoming.toLocaleString()} incoming units at ${options.storeLocations.find(s=>s._id===l.locationId)?.name || (l.locationId==='__UNALLOCATED__'?'Unallocated company stock':l.locationId)}`).join("; ")}. In <Link href={storeMode ? "/store/inventory" : "/admin/inventory"} className="underline font-semibold">Inventory</Link>, receive only stock that has physically arrived or correct an erroneous purchase movement, then reload this product. Existing purchase identities must be preserved.</p>}
              {product?.dbk151AllocationCommitted && <p className="font-semibold text-green-700">Stock allocation already committed. Finish to restore the saved sales settings. Any later returned stock can be allocated separately.</p>}
              {!product?.dbk151AllocationCommitted && legacyLocations.filter(l=>l.onHand>0).map(location=>{
                const total=allocationVariants.reduce((sum,v)=>sum+Number(allocation[JSON.stringify([location.locationId,v._key])]||0),0);
                const name=options.storeLocations.find(s=>s._id===location.locationId)?.name || (location.locationId==='__UNALLOCATED__'?'Unallocated company stock':location.locationId);
                return <div key={location.locationId} className="space-y-3 rounded-xl border hairline p-4"><div className="flex justify-between gap-2 font-semibold"><span>{name}</span><span>{location.onHand} units</span></div>
                  {allocationVariants.map(v=>{const key=JSON.stringify([location.locationId,v._key]);return <label key={key} className="flex items-center justify-between gap-3"><span>{[v.title,v.colour,v.size,v.sku].filter(Boolean).join(' / ')||v._key}</span><input type="number" min="0" max={location.onHand} step="1" value={allocation[key]??''} onChange={e=>setAllocation(prev=>({...prev,[key]:e.target.value}))} disabled={!canAllocate||saving||legacyLocations.some(l=>l.incoming>0)} placeholder="0" className="w-24 rounded-lg border hairline p-2"/></label>;})}
                  <p className={total===location.onHand?'font-semibold text-green-700':'font-semibold text-amber-800'}>Allocated {total} / {location.onHand} · Remaining {location.onHand-total}</p></div>;
              })}
              {!legacyLocations.some(l=>l.onHand>0||l.incoming>0) && <p>No remaining legacy units. Save to register or finish the variant identities.</p>}
            </div>
          </Card>}
          {message && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">{message}</p>}
          <button type="submit" formNoValidate={Boolean(product?.dbk151Pending)} disabled={saving || loadingOptions || optionsFailed || (needsAllocation && (!canAllocate || (!product?.dbk151AllocationCommitted && legacyLocations.some(l=>l.incoming>0))))} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--brand-green)] px-6 text-[10px] font-semibold uppercase tracking-[0.08em] !text-soft-cream disabled:opacity-50"><Save size={14}/>{saving ? (isEditing ? "Saving product…" : "Creating product…") : (isEditing ? (needsAllocation ? (product?.dbk151Pending ? "Finish pending allocation" : "Allocate stock & save variants") : "Save all product changes") : "Create product")}</button>
          {isEditing && neonInventory && !retryVariantRegistration && !product?.dbk151Pending && <button type="submit" data-save-mode="catalogue-only" disabled={saving || loadingOptions || optionsFailed || !product?._rev} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border hairline px-6 text-xs font-semibold disabled:opacity-50">Save catalogue changes only</button>}
        </div>
      </form>
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) { return <section className="rounded-2xl border hairline bg-[var(--paper)] p-5 sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold tracking-[-0.02em]">{title}</h2>{action}</div>{children}</section>; }
function Field({ label, hint, className="", children }: { label: string; hint?: string; className?: string; children: ReactNode }) { return <label className={`block ${className}`}><span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">{label}</span>{hint&&<span className="ml-2 text-[9px] text-[var(--muted)]">{hint}</span>}<div className="mt-2 [&_input]:min-h-11 [&_input]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:px-3 [&_input]:text-sm [&_select]:min-h-11 [&_select]:w-full [&_select]:rounded-lg [&_select]:border [&_select]:bg-[var(--paper)] [&_select]:px-3 [&_select]:text-sm [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:p-3 [&_textarea]:text-sm">{children}</div></label>; }
function FileField({ label, name, multiple=false }: { label: string; name: string; multiple?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  function removeFile(index: number) {
    const remaining = files.filter((_, i) => i !== index);
    if (input.current) {
      // Keep the actual file input in sync, because submit() reads FormData.
      if (remaining.length && typeof DataTransfer !== "undefined") {
        const next = new DataTransfer();
        for (const file of remaining) next.items.add(file);
        input.current.files = next.files;
      } else {
        input.current.value = "";
        if (remaining.length) { setFiles([]); return; }
      }
    }
    setFiles(remaining);
  }
  return <div className="rounded-xl border border-dashed hairline bg-[var(--paper-2)] p-4">
    <label className="block"><span className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]"><ImagePlus size={14}/>{label}</span><input ref={input} type="file" name={name} accept="image/*" multiple={multiple} onChange={(event) => setFiles(Array.from(event.currentTarget.files || []))} className="mt-3 block w-full text-xs"/></label>
    {files.length > 0 && <div className="mt-3 space-y-2">{files.map((file, index) => <div key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{file.name}</span><button type="button" onClick={() => removeFile(index)} aria-label={`Remove selected image ${file.name}`} className="flex shrink-0 items-center gap-1 text-red-700"><Trash2 size={12}/>Remove</button></div>)}</div>}
  </div>;
}
function VisibilityToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked:boolean)=>void }) { return <label className="flex min-h-11 items-center gap-3 rounded-xl border hairline p-3 text-xs font-medium"><input type="checkbox" checked={checked} onChange={(event)=>onChange(event.target.checked)} className="size-4 accent-[var(--brand-green)]"/>{label}</label>; }
function OptionGroup({ title, items, selected, onToggle, searchable = false }: { title: string; items: Option[]; selected: string[]; onToggle: (id:string)=>void; searchable?: boolean }) {
  const [query, setQuery] = useState("");
  if (!items.length) return null;
  const filter = query.trim().toLocaleLowerCase();
  const visible = searchable && filter ? items.filter((item) => item.title.toLocaleLowerCase().includes(filter) || item._id.toLocaleLowerCase().includes(filter)) : items;
  return <div className="mb-5 last:mb-0">
    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--muted)]">{title}{searchable ? ` (${selected.length} selected)` : ""}</p>
    {searchable && <input type="search" aria-label={`Search ${title}`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by product name or ID" className="mb-2 min-h-11 w-full rounded-lg border hairline bg-[var(--paper)] px-3 text-sm" />}
    <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-xl border hairline p-3">
      {visible.map((item)=><button key={item._id} type="button" aria-pressed={selected.includes(item._id)} onClick={()=>onToggle(item._id)} className={`rounded-full border px-3 py-2 text-[9px] font-semibold ${selected.includes(item._id)?"border-[var(--brand-green)] bg-[var(--brand-green)] !text-soft-cream":"hairline bg-[var(--paper)]"}`}>{item.title}</button>)}
      {visible.length === 0 && <p className="text-xs text-[var(--muted)]">No matching products. Try a different search.</p>}
    </div>
  </div>;
}

function ChannelToggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-16 items-center justify-between gap-4 rounded-xl border hairline p-3 text-left">
    <span><span className="block text-xs font-semibold">{label}</span><span className="mt-1 block text-[10px] text-[var(--muted)]">{description}</span></span>
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-[var(--brand-green)]" : "bg-black/15"}`}><span className={`absolute top-1 size-4 rounded-full bg-white transition ${checked ? "left-6" : "left-1"}`} /></span>
  </button>;
}
