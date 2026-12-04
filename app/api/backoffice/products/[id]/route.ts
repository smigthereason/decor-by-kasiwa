import { dbk109NeonAuthorityRequested } from '@/lib/db/dbk109-cutover-authority';
import { dbk109MaintenanceDecision, dbk109FreezeMessage } from '@/lib/db/dbk109-maintenance';
import { allocationCommitted, allocationPlan, finishAllocation, parsePending, type PendingAllocation } from "@/lib/db/dbk151-allocation";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

import { getApiStaff } from "@/lib/auth/api-authorization";
import { dbk69InventoryEnabled, dbk69ProductBalances } from "@/lib/db/dbk69-inventory-neon";
import { dbk109LegacyInventoryWriteBlocked } from "@/lib/db/dbk109-cutover-authority";
import { dbk69OverlayStock } from "@/lib/db/dbk69-inventory-core";
import { dbk120RegisterCatalogueVariants, dbk120ValidateVariantReadiness } from "@/lib/db/dbk120-variant-registration";
import { toSanityServiceError } from "@/lib/sanity-error";
import { serverClient } from "@/sanity/lib/serverClient";
import { adjustLocationBalance, findLocationBalance, locationOnHand, locationStoreId, type LocationBalance } from "@/lib/inventory/location-stock";

function inventoryDocumentId(productId: string) {
  const safe = productId.replace(/[^a-zA-Z0-9._-]/g, "-");
  return `inventory.${safe}`;
}

function cleanString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function cleanProductName(value: unknown) {
  return cleanString(value).replace(/\s+/g, " ");
}

function numericValue(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function booleanValue(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return ["true", "1", "on", "yes"].includes(value.toLowerCase());
  return undefined;
}

function jsonArray(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return [] as string[];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      : [];
  } catch {
    return [] as string[];
  }
}

function textList(value: unknown) {
  return cleanString(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function references(ids: string[]) {
  return ids.map((id) => ({ _key: randomUUID().slice(0, 12), _type: "reference", _ref: id }));
}

async function uploadImage(file: File | null) {
  if (!file || file.size === 0) return undefined;
  if (!file.type.startsWith("image/")) throw new Error(`${file.name || "Upload"} is not an image.`);
  if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name || "Image"} is larger than 12 MB.`);

  const asset = await serverClient.assets.upload("image", Buffer.from(await file.arrayBuffer()), {
    filename: file.name || `product-${Date.now()}`,
    contentType: file.type || undefined,
  });

  return {
    _type: "image",
    asset: { _type: "reference", _ref: asset._id },
  };
}

type VariantInput = {
  _key?: string;
  title?: string;
  colour?: string;
  size?: string;
  sku?: string;
  retired?: boolean;
  price?: number | null;
  stockQuantity?: number | null;
  existingImageAssetRef?: string;
};

type GalleryInput = { key?: string; assetRef?: string };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER", "STORE_STAFF"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status });

  const { id } = await context.params;
  const productId = decodeURIComponent(id);

  const product = await serverClient.fetch(
    `*[_type == "product" && _id == $productId][0]{
      _id,
      _rev,
      dbk151Pending,
      dbk151VariantAllocated,
      name,
      sku,
      "slug": slug.current,
      price,
      wholesalePrice,
      wholesaleMinQuantity,
      procurementCost,
      compareAtPrice,
      salePrice,
      saleStartAt,
      saleEndAt,
      rating,
      reviewCount,
      "primaryCategory": primaryCategory._ref,
      "primaryCategoryTitle": primaryCategory->title,
      "categories": categories[]._ref,
      "collections": collections[]._ref,
      "spaces": spaces[]._ref,
      "styles": styles[]._ref,
      "pairings": pairings[]._ref,
      "merchandisedSamples": merchandisedSamples[]._ref,
      "heroImage": select(defined(heroImage.asset) => {"assetRef": heroImage.asset._ref, "url": heroImage.asset->url}, null),
      "gallery": gallery[]{_key, "assetRef": asset._ref, "url": asset->url},
      shortDescription,
      description,
      colours,
      "variants": variants[]{_key,title,colour,size,sku,retired,price,stockQuantity,"imageAssetRef":image.asset._ref,"imageUrl":image.asset->url},
      materials,
      dimensions,
      careInstructions,
      initialStock,
      ecommerceEnabled,
      posEnabled,
      featured,
      newArrival,
      bestSeller,
      onSale,
      available,
      dbk189Archived,dbk189Deleted,dbk189DeletedVariants,
      "inventory": *[_type == "inventoryRecord" && product._ref == ^._id][0]{
        _rev,
        location,
        "defaultStoreId": defaultStore._ref,
        "defaultStoreName": defaultStore->name,
        "defaultStoreCode": defaultStore->code,
        "defaultStoreType": defaultStore->locationType,
        reserved,
        incoming,
        reorderPoint,
        unitCost,
        "locationBalances": locationBalances[]{_key,store,storeId,storeName,storeCode,onHand,incoming,variants[]{_key,variantId,variantLabel,onHand,incoming}}
      }
    }`,
    { productId },
    { cache: "no-store" },
  );

  if (!product || product.dbk189Deleted === true) return NextResponse.json({ message: "Product not found." }, { status: 404 });
  if (staff.role === "MANAGER") {
    if (!staff.storeLocationId || product.inventory?.defaultStoreId !== staff.storeLocationId) {
      return NextResponse.json({ message: "This product is not assigned to your store." }, { status: 403 });
    }
  }
  // Display up-to-date Neon stock even though catalogue metadata remains in Sanity.
  if (dbk69InventoryEnabled() || dbk109LegacyInventoryWriteBlocked()) {
    const stockRows = await dbk69ProductBalances(productId);
    const mapped = dbk69OverlayStock({
      allowUnclassifiedVariantStock: true,
      id:productId,onHand:Number(product.initialStock || 0),incoming:Number(product.inventory?.incoming || 0),
      available:product.available,
      variants:(product.variants || []).map((variant: { _key?: string; stockQuantity?: number }) => ({
        id:variant._key || '',stockQuantity:Number(variant.stockQuantity || 0),
      })),
      locationBalances:product.inventory?.locationBalances || [],
    },stockRows,staff.role === "MANAGER" ? staff.storeLocationId : undefined);
    product.stockLocationIds = [...new Set(stockRows.map(row => row.location_id).filter(id => id !== "__UNALLOCATED__"))];
    // Expose only aggregate quantities from the authoritative ledger for the editor.
    product.nonVariantStock = stockRows.filter(row => row.variant_id === "").reduce(
      (total, row) => ({ onHand: total.onHand + Number(row.on_hand), incoming: total.incoming + Number(row.incoming) }),
      { onHand: 0, incoming: 0 },
    );
    product.legacyStockLocations = stockRows.filter(row=>row.variant_id==='').map(row=>({locationId:row.location_id,onHand:Number(row.on_hand),incoming:Number(row.incoming)}));
    // The marker stores restoration metadata, not credentials. Only the pending
    // status is returned to the editor; allocation permission is checked on PATCH.
    const pending = parsePending(product.dbk151Pending);
    product.dbk151AllocationCommitted = pending ? await allocationCommitted(productId,pending.id) : false;
    product.dbk151Pending = Boolean(pending);
    product.initialStock = mapped.onHand;
    // The editor owns the catalogue visibility flag, not stock-derived availability.
    // Saving an out-of-stock product must not silently disable it in the catalogue.
    product.variants = (product.variants || []).map((variant: { _key?: string; stockQuantity?: number }) => ({
      ...variant,stockQuantity:mapped.variants?.find((v: { id: string; stockQuantity: number }) => v.id === variant._key)?.stockQuantity || 0,
    }));
    if (product.inventory) {
      product.inventory.incoming=mapped.incoming;
      product.inventory.locationBalances=mapped.locationBalances;
    }
  }
  // Managers may see stock levels but never procurement/production cost.
  // Redact at the API boundary, not only in the product editor.
  if (staff.role === "MANAGER") {
    const { procurementCost: _cost, inventory, ...safe } = product;
    const { unitCost: _unitCost, ...safeInventory } = inventory || {};
    const scope = staff.storeLocationId;
    const locationBalances = (safeInventory.locationBalances || []).filter((balance: {storeId?:string;store?:{_ref?:string}}) => (balance.storeId || balance.store?._ref) === scope);
    // In legacy mode the company-wide inventory fields are not safe to show to a branch Manager.
    const balance = locationBalances[0];
    const neon = dbk69InventoryEnabled() || dbk109LegacyInventoryWriteBlocked();
    return NextResponse.json({ product: {
      ...safe,
      initialStock: neon ? safe.initialStock : Number(balance?.onHand || 0),
      variants: neon ? safe.variants : (safe.variants || []).map((v: {_key?:string}) => ({...v,stockQuantity:Number(balance?.variants?.find((line: {variantId?:string}) => line.variantId === v._key)?.onHand || 0)})),
      stockLocationIds: (safe.stockLocationIds || []).filter((id: string) => id === scope),
      // Allocation needs the legacy identity balances, not the company totals.
      legacyStockLocations: (safe.legacyStockLocations || []).filter((row: {locationId:string}) => row.locationId === scope),
      dbk190AllocationOtherStores: (safe.legacyStockLocations || []).some((row: {locationId:string;onHand:number;incoming:number}) => row.locationId !== scope && (row.onHand !== 0 || row.incoming !== 0)),
      nonVariantStock: undefined,
      inventory: inventory ? {...safeInventory, locationBalances, reserved:undefined, incoming:neon ? safeInventory.incoming : Number(balance?.incoming || 0),location:safeInventory.defaultStoreName || "Assigned store"} : null,
    }, stockAuthority: dbk69InventoryEnabled() ? "neon" : "sanity" });
  }
  return NextResponse.json({ product, stockAuthority: dbk69InventoryEnabled() ? "neon" : "sanity" });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const maintenance = await dbk109MaintenanceDecision();
  if (maintenance !== 'OPEN') {
    return NextResponse.json({code:'DBK109_CUTOVER_FREEZE',retryable:false,
      message:dbk109FreezeMessage(maintenance)},
      {status:503,headers:{'Cache-Control':'private, no-store'}});
  }

  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER", "STORE_STAFF"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status });

  const { id } = await context.params;
  const productId = decodeURIComponent(id);

  if (staff.role === "MANAGER") {
    const assignedStoreId = await serverClient.fetch<string | null>(
      `*[_type == "inventoryRecord" && product._ref == $productId][0].defaultStore._ref`,
      { productId }, { cache: "no-store" },
    );
    if (!staff.storeLocationId || assignedStoreId !== staff.storeLocationId) {
      return NextResponse.json({ message: "Managers can only edit products assigned to their store." }, { status: 403 });
    }
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let body: Record<string, unknown> = {};
    let form: FormData | null = null;

    if (contentType.includes("multipart/form-data")) {
      form = await request.formData();
      for (const key of [
        "name", "shortDescription", "description", "onHand", "initialStock", "reserved", "incoming", "reorderPoint",
        "unitCost", "procurementCost", "ecommerceEnabled", "posEnabled", "retailPrice", "price", "wholesalePrice", "wholesaleMinQuantity", "compareAtPrice", "salePrice",
        "rating", "reviewCount", "location", "storeLocationId", "available", "featured", "newArrival", "bestSeller", "onSale", "saleStartAt", "saleEndAt",
        "primaryCategory", "categories", "collections", "spaces", "styles", "pairings", "merchandisedSamples", "colours", "materials", "dimensions",
        "careInstructions", "variants", "galleryExisting", "productRevision", "inventoryRevision", "variantAllocation",
      ]) {
        if (form.has(key)) body[key] = form.get(key);
      }
    } else {
      body = (await request.json()) as Record<string, unknown>;
    }

    const neonInventory = dbk69InventoryEnabled();
    const allocationRequested = body.variantAllocation !== undefined;
    const canAllocate = ['ADMIN', 'STORE', 'MANAGER'].includes(staff.role);
    // The product assignment was checked above. Never take allocation scope from the request.
    const allocationStoreScope = staff.role === 'MANAGER' ? staff.storeLocationId : undefined;
    if (allocationRequested && (!neonInventory || !canAllocate || (staff.role === 'MANAGER' && !allocationStoreScope))) return NextResponse.json({message:'Variant stock allocation requires an authorised management role and Neon inventory.'},{status:403});
    const allocationState = neonInventory ? await serverClient.fetch<{_rev:string;dbk151Pending?:string;dbk151VariantAllocated?:boolean;dbk189Archived?:boolean;dbk189Deleted?:boolean;dbk189DeletedVariants?:string[];dbk189CreateFinished?:boolean;available?:boolean;posEnabled?:boolean;ecommerceEnabled?:boolean;variants?:Array<{_key:string}>} | null>(
      `*[_type=="product" && _id==$productId][0]{_rev,dbk151Pending,dbk151VariantAllocated,dbk189Archived,dbk189Deleted,dbk189DeletedVariants,dbk189CreateFinished,available,posEnabled,ecommerceEnabled,variants[]{_key}}`,{productId},{cache:'no-store'}) : null;
    if (neonInventory && process.env.DBK189_DELETION_ENABLED === 'YES') {
      const {dbk189DeletedScopes}=await import('@/lib/db/dbk189-catalogue-deletion');
      const deleted=await dbk189DeletedScopes(productId);
      if (deleted.includes('*')) return NextResponse.json({message:"Deleted products cannot be edited or restored."},{status:410});
      if (deleted.some(v=>!allocationState?.dbk189DeletedVariants?.includes(v))) return NextResponse.json({message:"Finish the pending variant deletion before editing this product."},{status:409});
    }
    if (allocationState?.dbk189Deleted) return NextResponse.json({message:"Deleted products cannot be edited or restored."},{status:410});
    if (allocationState?.dbk189CreateFinished === false) return NextResponse.json({code:"DBK189_CREATE_PENDING",message:"Product registration is incomplete. Finish the original creation request before editing."},{status:409});
    const existingPending = parsePending(allocationState?.dbk151Pending);
    if (existingPending) {
      if (!allocationRequested || !canAllocate) return NextResponse.json({message:'Variant allocation is pending. An authorised manager must finish it before other product edits.'},{status:409});
      if (body.productRevision!==allocationState?._rev || JSON.stringify((allocationState?.variants||[]).map(v=>v._key))!==JSON.stringify(existingPending.keys)) return NextResponse.json({message:'Product changed. Reload the pending allocation before retrying.'},{status:409});
      try {
        await finishAllocation(productId,allocationState!._rev,existingPending,body.variantAllocation,staff.customerId,allocationStoreScope);
      } catch (e) {
        console.error('DBK151 allocation resume failed',e);
        return NextResponse.json({code:'DBK151_PENDING',message:'Allocation not finished. Product sales remain paused. '+(e instanceof Error && /Allocate exactly|outstanding|quarantined|registered variant|stock changed|unresolved|migration is not installed|allocation requires|assigned branch/i.test(e.message)?e.message:'Reload and retry allocation; contact support if it persists.')},{status:409});
      }
      revalidatePath('/'); revalidatePath('/shop'); return NextResponse.json({ok:true});
    }
    // DBK-120: variant metadata can be edited, but company stock, incoming
    // and location balances must NEVER be rewritten from the catalogue form.
    if ((neonInventory || dbk109LegacyInventoryWriteBlocked()) && [
      'onHand','initialStock','incoming','reserved','location',
    ].some(key => body[key] !== undefined)) {
      return NextResponse.json({message:'Stock, variants and inventory location changes must use the Neon ledger; edit stock using Inventory instead.'},{status:409});
    }
    if (!neonInventory && dbk109LegacyInventoryWriteBlocked() &&
        ['variants','storeLocationId','inventoryRevision'].some(key=>body[key]!==undefined)) {
      return NextResponse.json({message:'Neon authority is incomplete: refusing legacy variant and inventory writes.'},{status:503});
    }
    if (neonInventory) {
      // These form fields are bookkeeping metadata only; never patch the old
      // inventory location document while Neon holds the active quantities.
      delete body.inventoryRevision;
    }

    if (staff.role === "STORE_STAFF") {
      const salesStaffEditableFields = new Set(["name", "shortDescription", "description"]);
      const restrictedField = Object.keys(body).find((key) => !salesStaffEditableFields.has(key));
      if (restrictedField) {
        return NextResponse.json({ message: "Sales Staff can edit catalogue descriptions only. Prices and inventory quantities are manager-only." }, { status: 403 });
      }
    } else if (staff.role === "MANAGER") {
      if (!staff.storeLocationId || (body.storeLocationId !== undefined && cleanString(body.storeLocationId) !== staff.storeLocationId)) {
        return NextResponse.json({ message: "Managers can only edit products at their assigned store." }, { status: 403 });
      }
      const managerEditableFields = new Set([
        "name", "shortDescription", "description",
        "ecommerceEnabled", "posEnabled", "retailPrice", "price", "wholesalePrice", "wholesaleMinQuantity", "compareAtPrice", "salePrice",
        "rating", "reviewCount", "storeLocationId", "available", "featured", "newArrival", "bestSeller", "onSale", "saleStartAt", "saleEndAt",
        "primaryCategory", "categories", "collections", "spaces", "styles", "pairings", "merchandisedSamples", "colours", "materials", "dimensions",
        "careInstructions", "variants", "galleryExisting", "productRevision", "inventoryRevision", "variantAllocation",
      ]);
      const restrictedField = Object.keys(body).find((key) => !managerEditableFields.has(key));
      if (restrictedField) return NextResponse.json({ message: `Managers cannot change ${restrictedField}.` }, { status: 403 });
    } else if (staff.role !== "ADMIN") {
      const storeEditableFields = new Set([
        "name", "shortDescription", "description", "onHand", "reserved", "incoming", "reorderPoint",
        "unitCost", "procurementCost", "ecommerceEnabled", "posEnabled", "retailPrice", "location", "storeLocationId", "available", "bestSeller",
        // Store Manager may manage catalogue variants and their non-stock metadata.
        // Neon stock quantities remain write-protected above and in variant registration.
        "price", "wholesalePrice", "wholesaleMinQuantity", "compareAtPrice", "salePrice",
        "rating", "reviewCount", "featured", "newArrival", "onSale", "saleStartAt", "saleEndAt",
        "primaryCategory", "categories", "collections", "spaces", "styles", "pairings", "merchandisedSamples",
        "colours", "materials", "dimensions", "careInstructions", "variants", "galleryExisting", "productRevision", "inventoryRevision", "variantAllocation",
      ]);
      const restrictedField = Object.keys(body).find((key) => !storeEditableFields.has(key));
      if (restrictedField) {
        return NextResponse.json({ message: "Only Admin users can edit the full product catalogue." }, { status: 403 });
      }
    }

    if (neonInventory && body.storeLocationId !== undefined) {
      const existingStoreId = await serverClient.fetch<string | null>(
        `*[_type == "inventoryRecord" && product._ref == $id][0].defaultStore._ref`,
        { id: productId }, { cache: "no-store" },
      );
      if (cleanString(body.storeLocationId) !== (existingStoreId || "")) {
        return NextResponse.json({message:'Use the Neon inventory workflow to change locations. Existing assignment was preserved.'},{status:409});
      }
      delete body.storeLocationId;
    }

    const productPatch: Record<string, unknown> = {};
    const productUnset: string[] = [];

    if (body.name !== undefined) {
      const name = cleanProductName(body.name);
      if (!name) return NextResponse.json({ message: "Product name cannot be empty." }, { status: 400 });
      productPatch.name = name;
    }
    if (body.shortDescription !== undefined) productPatch.shortDescription = cleanString(body.shortDescription);
    if (body.description !== undefined) productPatch.description = cleanString(body.description);

    const stock = numericValue(body.initialStock ?? body.onHand);
    if (stock !== undefined) productPatch.initialStock = Math.max(0, stock);

    const retailPrice = numericValue(body.price ?? body.retailPrice);
    if (retailPrice !== undefined) {
      if (!(retailPrice > 0)) return NextResponse.json({ message: "Retail price must be greater than zero." }, { status: 400 });
      productPatch.price = retailPrice;
    }

    for (const field of ["available", "featured", "newArrival", "bestSeller", "onSale"] as const) {
      if (body[field] !== undefined) {
        const value = booleanValue(body[field]);
        if (value !== undefined) productPatch[field] = value;
      }
    }

    const ecommerceEnabled = booleanValue(body.ecommerceEnabled);
    const posEnabled = booleanValue(body.posEnabled);
    if (ecommerceEnabled !== undefined) productPatch.ecommerceEnabled = ecommerceEnabled;
    if (posEnabled !== undefined) productPatch.posEnabled = posEnabled;
    if (body.available !== undefined || body.ecommerceEnabled !== undefined || body.posEnabled !== undefined) {
      const previousChannels = allocationState ?? await serverClient.fetch<{_rev:string; dbk189Archived?:boolean; available?:boolean; ecommerceEnabled?:boolean; posEnabled?:boolean} | null>(
        `*[_type == "product" && _id == $productId][0]{_rev,dbk189Archived,available,ecommerceEnabled,posEnabled}`, { productId }, { cache: "no-store" });
      const nextAvailable = productPatch.available ?? (previousChannels?.available !== false);
      const nextEcommerce = ecommerceEnabled ?? (previousChannels?.ecommerceEnabled !== false);
      const nextPos = posEnabled ?? (previousChannels?.posEnabled !== false);
      if (nextAvailable && !nextEcommerce && !nextPos) return NextResponse.json({code:"DBK189_CHANNEL_REQUIRED",message:"Select at least one sales channel: E-commerce or POS. Use Archive to remove a product from all sales channels."},{status:400});
      // Existing disabled products (including the last-variant safety state) may
      // be edited without becoming sellable. Do not allow a new inactive state
      // via the ordinary editor: removing products from sales is Archive's job.
      const unchangedDisabled = previousChannels?.available === false && !nextAvailable &&
        nextEcommerce === (previousChannels.ecommerceEnabled !== false) &&
        nextPos === (previousChannels.posEnabled !== false);
      if (!nextAvailable && !unchangedDisabled) return NextResponse.json({code:"DBK191_ACTIVE_REQUIRED",message:"Keep the product enabled for sales, or use Archive to remove it from sales."},{status:400});
      if (allocationState?.dbk189DeletedVariants?.length && allocationState.variants?.every(v=>allocationState.dbk189DeletedVariants!.includes(v._key)) && body.variants===undefined && (nextAvailable||nextEcommerce||nextPos)) return NextResponse.json({message:"Add a new variant before publishing this product."},{status:409});
      if (previousChannels?.dbk189Archived === true && (nextAvailable || nextEcommerce || nextPos)) {
        if (body.productRevision !== previousChannels._rev || productPatch.available !== true || (ecommerceEnabled !== true && posEnabled !== true)) return NextResponse.json({code:"DBK189_RESTORE_REQUIRED",message:"Reload the archived product, enable visibility and at least one sales channel, and save to restore it."},{status:409});
        productPatch.dbk189Archived = false;
      }
    }

    const wholesaleFieldsProvided = body.wholesalePrice !== undefined || body.wholesaleMinQuantity !== undefined;
    if (wholesaleFieldsProvided) {
      // Partial API updates retain the other wholesale field. Explicit blank/zero
      // price disables wholesale and removes a stale threshold as well.
      const previous = body.wholesalePrice === undefined || body.wholesaleMinQuantity === undefined
        ? await serverClient.fetch<{ wholesalePrice?: number; wholesaleMinQuantity?: number } | null>(
            `*[_type == "product" && _id == $productId][0]{wholesalePrice,wholesaleMinQuantity}`,
            { productId }, { cache: "no-store" }) : null;
      const rawPrice = body.wholesalePrice === undefined ? previous?.wholesalePrice : body.wholesalePrice;
      const rawMinimum = body.wholesaleMinQuantity === undefined ? previous?.wholesaleMinQuantity : body.wholesaleMinQuantity;
      const wholesalePrice = numericValue(rawPrice);
      if (rawPrice === undefined || rawPrice === null || (typeof rawPrice === "string" && !rawPrice.trim()) || wholesalePrice === 0) {
        productUnset.push("wholesalePrice", "wholesaleMinQuantity");
      } else {
        const wholesaleMinQuantity = numericValue(rawMinimum);
        if (wholesalePrice === undefined || wholesalePrice <= 0) {
          return NextResponse.json({ code: "DBK181_WHOLESALE_PRICE", message: "Wholesale price must be greater than zero." }, { status: 400 });
        }
        if (wholesaleMinQuantity === undefined || !Number.isSafeInteger(wholesaleMinQuantity) || wholesaleMinQuantity < 2) {
          return NextResponse.json({ code: "DBK181_WHOLESALE_MINIMUM", message: "Wholesale minimum quantity must be a whole number of at least 2 when a wholesale price is set." }, { status: 400 });
        }
        const currentRetailPrice = retailPrice ?? await serverClient.fetch<number | null>(
          `*[_type == "product" && _id == $productId][0].price`,
          { productId }, { cache: "no-store" },
        );
        if (!(currentRetailPrice && wholesalePrice < currentRetailPrice)) {
          return NextResponse.json({ code: "DBK181_WHOLESALE_PRICE_ORDER", message: "Wholesale price must be lower than the retail price." }, { status: 400 });
        }
        productPatch.wholesalePrice = wholesalePrice;
        productPatch.wholesaleMinQuantity = wholesaleMinQuantity;
      }
    }

    const procurementCost = numericValue(body.procurementCost ?? body.unitCost);
    if (procurementCost !== undefined) productPatch.procurementCost = Math.max(0, procurementCost);

    if (body.salePrice !== undefined) {
      const value = numericValue(body.salePrice);
      const retail = numericValue(body.retailPrice ?? body.price);
      if (value !== undefined && value > 0 && retail !== undefined && value >= retail) {
        return NextResponse.json({ message: "Sale price must be lower than the retail price." }, { status: 400 });
      }
      if (value !== undefined && value > 0) productPatch.salePrice = value; else productUnset.push("salePrice");
    }

    if (body.saleStartAt !== undefined || body.saleEndAt !== undefined) {
      const start = cleanString(body.saleStartAt);
      const end = cleanString(body.saleEndAt);
      if (start && end && new Date(end).getTime() <= new Date(start).getTime()) {
        return NextResponse.json({ message: "Sale end must be after sale start." }, { status: 400 });
      }
      if (start) productPatch.saleStartAt = start; else productUnset.push("saleStartAt");
      if (end) productPatch.saleEndAt = end; else productUnset.push("saleEndAt");
    }

    if (body.compareAtPrice !== undefined) {
      const value = numericValue(body.compareAtPrice);
      const retail = numericValue(body.retailPrice ?? body.price);
      if (value !== undefined && value > 0 && retail !== undefined && value <= retail) {
        return NextResponse.json({ message: "Compare-at price must be higher than the retail price." }, { status: 400 });
      }
      if (value !== undefined && value > 0) productPatch.compareAtPrice = value;
      else productUnset.push("compareAtPrice");
    }
    if (body.rating !== undefined) {
      const value = numericValue(body.rating);
      if (value !== undefined && value >= 4 && value <= 4.8) productPatch.rating = value;
      else productUnset.push("rating");
    }
    if (body.reviewCount !== undefined) {
      const value = numericValue(body.reviewCount);
      if (value !== undefined && value > 0) productPatch.reviewCount = Math.floor(value);
      else productUnset.push("reviewCount");
    }

    if (body.primaryCategory !== undefined) {
      const primaryCategory = cleanString(body.primaryCategory);
      if (!primaryCategory) return NextResponse.json({ code: "DBK181_PRIMARY_CATEGORY_REQUIRED", message: "Primary category is required." }, { status: 400 });
      const categoryExists = await serverClient.fetch<string | null>(
        `*[_type == "category" && _id == $primaryCategory][0]._id`, { primaryCategory }, { cache: "no-store" });
      if (!categoryExists) return NextResponse.json({ code: "DBK181_PRIMARY_CATEGORY_INVALID", message: "The selected primary category no longer exists. Reload the product and select an existing category." }, { status: 400 });
      productPatch.primaryCategory = { _type: "reference", _ref: primaryCategory };
    }
    if (body.categories !== undefined) {
      const primaryCategory = body.primaryCategory === undefined
        ? await serverClient.fetch<string | null>(`*[_type == "product" && _id == $productId][0].primaryCategory._ref`, { productId }, { cache: "no-store" })
        : cleanString(body.primaryCategory);
      productPatch.categories = references(jsonArray(body.categories).filter((categoryId) => categoryId !== primaryCategory));
    }
    if (body.collections !== undefined) productPatch.collections = references(jsonArray(body.collections));
    if (body.spaces !== undefined) productPatch.spaces = references(jsonArray(body.spaces));
    if (body.styles !== undefined) productPatch.styles = references(jsonArray(body.styles));
    if (body.pairings !== undefined) productPatch.pairings = references(jsonArray(body.pairings).filter((id) => id !== productId));
    if (body.merchandisedSamples !== undefined) productPatch.merchandisedSamples = references(jsonArray(body.merchandisedSamples).filter((id) => id !== productId));
    if (body.colours !== undefined) productPatch.colours = textList(body.colours);
    if (body.materials !== undefined) productPatch.materials = textList(body.materials);
    if (body.dimensions !== undefined) productPatch.dimensions = cleanString(body.dimensions);
    if (body.careInstructions !== undefined) productPatch.careInstructions = cleanString(body.careInstructions);

    if (form) {
      const heroCandidate = form.get("heroImage");
      const heroImage = await uploadImage(heroCandidate instanceof File && heroCandidate.size > 0 ? heroCandidate : null);
      if (heroImage) productPatch.heroImage = heroImage;
    }

    const hasNewGalleryFiles = Boolean(
      form?.getAll("galleryImages").some((entry) => entry instanceof File && entry.size > 0),
    );
    // Image deletion is restricted to ADMIN/STORE even through the legacy
    // product-edit PATCH. A Manager may add/replace images, but must retain
    // every existing gallery image reference and its key.
    if (staff.role === "MANAGER" && body.galleryExisting !== undefined) {
      const existing = await serverClient.fetch<Array<{ _key?: string; assetRef?: string }>>(
        `*[_type == "product" && _id == $productId][0].gallery[]{_key,"assetRef":asset._ref}`,
        { productId }, { cache: "no-store" },
      );
      let retained: Array<{ key?: string; assetRef?: string }>;
      try { retained = JSON.parse(cleanString(body.galleryExisting)) as Array<{ key?: string; assetRef?: string }>; }
      catch { return NextResponse.json({ message: "Invalid gallery selection." }, { status: 400 }); }
      if (!Array.isArray(retained) || (existing || []).some((image) =>
        !retained.some((kept) => kept.key === image._key && kept.assetRef === image.assetRef)
      )) return NextResponse.json({ message: "Only Admin or Store Manager may delete gallery images." }, { status: 403 });
    }
    if (body.galleryExisting !== undefined || hasNewGalleryFiles) {
      let existingGallery: GalleryInput[] = [];
      try {
        const raw = cleanString(body.galleryExisting);
        existingGallery = raw ? JSON.parse(raw) as GalleryInput[] : [];
        if (!Array.isArray(existingGallery)) existingGallery = [];
      } catch {
        return NextResponse.json({ message: "Existing gallery data is invalid." }, { status: 400 });
      }

      const retained = existingGallery
        .filter((image) => typeof image?.assetRef === "string" && image.assetRef.trim())
        .map((image) => ({
          _key: image.key?.trim() || randomUUID().slice(0, 12),
          _type: "image",
          asset: { _type: "reference", _ref: image.assetRef!.trim() },
        }));
      const newFiles = form
        ? form.getAll("galleryImages").filter((entry): entry is File => entry instanceof File && entry.size > 0)
        : [];
      const uploaded = (await Promise.all(newFiles.map((file) => uploadImage(file))))
        .filter((image): image is NonNullable<typeof image> => Boolean(image))
        .map((image) => ({ ...image, _key: randomUUID().slice(0, 12) }));
      productPatch.gallery = [...retained, ...uploaded];
    }

    let dbk120DesiredVariantKeys: string[] | null = null;
    let neonExistingVariantKeys: string[] = [];
    let managerProductRevision: string | undefined;
    if (body.variants !== undefined) {
      let variants: VariantInput[] = [];
      try {
        const raw = cleanString(body.variants);
        variants = raw ? JSON.parse(raw) as VariantInput[] : [];
        if (!Array.isArray(variants)) variants = [];
      } catch {
        return NextResponse.json({ message: "Product variants are invalid." }, { status: 400 });
      }

      const managerVariants = staff.role === "MANAGER";
      const currentVariantStock = new Map<string, number>();
      let neonCurrentVariants = new Map<string, { stockQuantity: number }>();
      const currentVariantRetired = new Map<string, boolean>();
      if (neonInventory) {
        const current = await serverClient.fetch<{
          _rev:string; variants?:Array<{_key?:string;stockQuantity?:number;retired?:boolean}>;
        } | null>(
          `*[_type == "product" && _id == $id][0]{_rev,variants[]{_key,stockQuantity,retired}}`,
          {id:productId}, {cache:"no-store"},
        );
        if (!current) return NextResponse.json({message:'Product not found.'},{status:404});
        if (!body.productRevision || body.productRevision !== current._rev) {
          return NextResponse.json({code:'DBK141_PRODUCT_REVISION_STALE',message:'This product changed in another session. Reload it before saving variant changes.'},{status:409,headers:{'Cache-Control':'private, no-store'}});
        }
        const existingKeys = (current.variants || []).map(v=>v._key).filter((k):k is string=>Boolean(k));
        neonExistingVariantKeys = existingKeys;
        for (const existingVariant of current.variants || []) {
          if (existingVariant._key) currentVariantRetired.set(existingVariant._key, existingVariant.retired === true);
        }
        // Registered identities remain forever, but an unused zero-stock identity
        // may be removed from sales without erasing past inventory/sales records.
        if (variants.some(v=>v._key && allocationState?.dbk189DeletedVariants?.includes(v._key) && v.retired===false)) return NextResponse.json({message:"Deleted variants cannot be restored."},{status:409});
        const changingRetirement = variants.filter(v => v._key && existingKeys.includes(v._key) &&
          v.retired !== undefined && (v.retired === true) !== currentVariantRetired.get(v._key));
        if (changingRetirement.length && !["ADMIN", "STORE"].includes(staff.role)) {
          return NextResponse.json({message:'Only Admin or Store Manager may remove or restore a registered variant from sales.'},{status:403});
        }
        if (changingRetirement.some(v=>v.retired === true)) {
          const balances = await dbk69ProductBalances(productId);
          for (const variant of changingRetirement.filter(v=>v.retired === true)) {
            if (balances.some(row => row.variant_id === variant._key &&
              (Number(row.on_hand) !== 0 || Number(row.incoming) !== 0))) {
              return NextResponse.json({code:'DBK140_VARIANT_HAS_STOCK',
                message:'This variant still has on-hand or incoming stock. Move or complete that stock before removing it from sales.'},
                {status:409,headers:{'Cache-Control':'private, no-store'}});
            }
          }
        }
        if ((booleanValue(body.available)!==false || booleanValue(body.ecommerceEnabled)!==false || booleanValue(body.posEnabled)!==false) && variants.length > 0 && variants.every(v => v.retired === true ||
          (v.retired === undefined && currentVariantRetired.get(v._key || '') === true))) {
          return NextResponse.json({message:'Keep at least one sellable variant. Archive the product if it is no longer sold.'},{status:409});
        }
        const requestedKeys = variants.map(v=>v._key || "").filter(Boolean);
        if (new Set(requestedKeys).size !== requestedKeys.length) {
          return NextResponse.json({message:'Variant identifiers must be unique.'},{status:400});
        }
        if (existingKeys.some(k=>!requestedKeys.includes(k))) {
          return NextResponse.json({code:'DBK120_REGISTERED_VARIANT_REMOVAL',
            message:'This saved variant has a registered stock identity. Reload the product and retain existing variants; only new unsaved variants can be removed.'},
            {status:409,headers:{'Cache-Control':'private, no-store'}});
        }
        if (variants.length>100) return NextResponse.json({message:'Maximum 100 variants per product.'},{status:400});
        const existing = new Set(existingKeys);
        if (variants.some(v=>!v._key && Number(v.stockQuantity || 0)>0) ||
            variants.some(v=>v._key && !existing.has(v._key) && Number(v.stockQuantity || 0)>0)) {
          return NextResponse.json({message:'New variants must start with zero stock. Purchase and receive stock through Inventory.'},{status:409});
        }
        neonCurrentVariants = new Map<string, {stockQuantity:number}>(
          (current.variants || []).filter(v=>v._key).map(v=>[
            v._key as string, {stockQuantity:Number(v.stockQuantity || 0)}
          ] as [string, {stockQuantity:number}]),
        );
        managerProductRevision = current._rev;
      }
      const currentVariantImages = new Map<string, string>();
      if (managerVariants) {
        const current = await serverClient.fetch<{ _rev: string; initialStock?: number; variants?: Array<{ _key?: string; stockQuantity?: number; imageAssetRef?: string }> } | null>(
          `*[_type == "product" && _id == $id][0]{_rev,initialStock,variants[]{_key,stockQuantity,"imageAssetRef":image.asset._ref}}`,
          { id: productId }, { cache: "no-store" },
        );
        if (!current) return NextResponse.json({ message: "Product not found." }, { status: 404 });
        if (!body.productRevision || body.productRevision !== current._rev) {
          return NextResponse.json({ message: "This product changed. Reload before editing its variants." }, { status: 409 });
        }
        managerProductRevision = current._rev;
        for (const variant of current.variants || []) {
          if (variant._key) currentVariantStock.set(variant._key, Number(variant.stockQuantity || 0));
          if (variant._key && variant.imageAssetRef) currentVariantImages.set(variant._key, variant.imageAssetRef);
        }
        if ([...currentVariantImages].some(([key, assetRef]) => {
          const index = variants.findIndex((variant) => variant._key === key);
          if (index < 0) return true;
          const replacement = form?.get(`variantImage-${index}`);
          return variants[index].existingImageAssetRef !== assetRef && !(replacement instanceof File && replacement.size > 0);
        })) return NextResponse.json({ message: "Only Admin or Store Manager may delete variant images." }, { status: 403 });
        if (variants.some(v => v.stockQuantity !== undefined && v.stockQuantity !== null)) {
          return NextResponse.json({ message: "Managers cannot edit variant stock quantities." }, { status: 403 });
        }
        if (!neonInventory && !(current.variants || []).length && variants.length && Number(current.initialStock || 0) > 0) {
          return NextResponse.json({ message: "Move or allocate existing stock before changing this product to variants." }, { status: 403 });
        }
        const requestedKeys = new Set(variants.map(v => v._key).filter(Boolean));
        if (requestedKeys.size !== variants.filter(x => x._key).length) {
          return NextResponse.json({ message: "Every variant must have a unique identifier." }, { status: 400 });
        }
        if ([...currentVariantStock].some(([id, amount]) => !requestedKeys.has(id) && amount > 0)) {
          return NextResponse.json({ message: "Managers cannot remove a variant while it has stock." }, { status: 403 });
        }
        const removedKeys = [...currentVariantStock.keys()].filter(id => !requestedKeys.has(id));
        if (removedKeys.length) {
          const allocated = await serverClient.fetch<Array<{ locationBalances?: Array<{ variants?: Array<{ variantId?: string; onHand?: number; incoming?: number }> }> }>>(
            `*[_type == "inventoryRecord" && product._ref == $id]{locationBalances[]{variants[]{variantId,onHand,incoming}}}`,
            { id: productId }, { cache: "no-store" },
          );
          if (allocated.some(record => (record.locationBalances || []).some(balance =>
            (balance.variants || []).some(v => removedKeys.includes(v.variantId || "") &&
              (Number(v.onHand || 0) > 0 || Number(v.incoming || 0) > 0))))) {
            return NextResponse.json({ message: "Managers cannot remove a variant with allocated or incoming stock." }, { status: 403 });
          }
        }
      }
      const variantDocuments = [];
      for (let index = 0; index < variants.length; index += 1) {
        const variant = variants[index];
        const candidate = form?.get(`variantImage-${index}`);
        const uploadedImage = await uploadImage(candidate instanceof File && candidate.size > 0 ? candidate : null);
        const existingImage = !uploadedImage && variant.existingImageAssetRef?.trim()
          ? { _type: "image", asset: { _type: "reference", _ref: variant.existingImageAssetRef.trim() } }
          : undefined;
        const image = uploadedImage || existingImage;
        variantDocuments.push({
          _key: variant._key?.trim() || randomUUID().slice(0, 12),
          _type: "object",
          title: variant.title?.trim() || undefined,
          colour: variant.colour?.trim() || undefined,
          size: variant.size?.trim() || undefined,
          sku: variant.sku?.trim() || undefined,
          // Never un-retire an existing variant just because an older client
          // omitted the new field; preserve the stored catalogue status.
          retired: variant.retired === undefined
            ? currentVariantRetired.get(variant._key || '') === true
            : variant.retired === true,
          price: typeof variant.price === "number" && variant.price > 0 ? variant.price : undefined,
          stockQuantity: neonInventory
            ? neonCurrentVariants.get(variant._key || "")?.stockQuantity ?? 0
            : managerVariants
              ? currentVariantStock.get(variant._key || "") ?? 0
              : typeof variant.stockQuantity === "number" && variant.stockQuantity >= 0 ? variant.stockQuantity : undefined,
          ...(image ? { image } : {}),
        });
      }
      productPatch.variants = variantDocuments;
      if (neonInventory) {
        if (!variantDocuments.length && neonExistingVariantKeys.length) {
          return NextResponse.json({message:'Cannot switch a Neon-registered product to a non-variant product. Retain the variant identifiers.'},{status:409});
        }
        // Register new keys only; existing metadata edits do not need registration.
        const registeredRows = await dbk69ProductBalances(productId);
        const registeredKeys = new Set(registeredRows
          .map(row => row.variant_id)
          .filter(key => key && key !== '__UNALLOCATED_VARIANT__'));
        if (variantDocuments.some(v => !neonExistingVariantKeys.includes(v._key) || !registeredKeys.has(v._key))) {
          dbk120DesiredVariantKeys = variantDocuments.map(v=>v._key);
        }
      }
      if (variantDocuments.length > 0 && !managerVariants && !neonInventory) {
        productPatch.initialStock = variantDocuments.reduce(
          (total, variant) => total + (typeof variant.stockQuantity === "number" ? variant.stockQuantity : 0),
          0,
        );
      }
    }

    let neonMetadataInventoryId: string | undefined;
    let neonMetadataInventoryRevision: string | undefined;
    const inventoryPatch: Record<string, unknown> = {};
    const inventoryUnset: string[] = [];
    if (body.storeLocationId !== undefined) {
      const storeLocationId = cleanString(body.storeLocationId);
      if (storeLocationId) {
        const storeLocation = await serverClient.fetch<{ _id: string; name?: string } | null>(
          `*[_type == "storeLocation" && _id == $storeLocationId && active != false][0]{_id,name}`,
          { storeLocationId },
          { cache: "no-store" },
        );
        if (!storeLocation) return NextResponse.json({ message: "Select an active inventory location." }, { status: 400 });
        inventoryPatch.defaultStore = { _type: "reference", _ref: storeLocation._id };
        inventoryPatch.location = storeLocation.name || "Assigned store";
      } else {
        inventoryPatch.location = "Unassigned";
        inventoryUnset.push("defaultStore");
      }
    } else if (body.location !== undefined) {
      inventoryPatch.location = cleanString(body.location) || "Unassigned";
    }
    const reserved = numericValue(body.reserved);
    if (reserved !== undefined) inventoryPatch.reserved = Math.max(0, reserved);
    const incoming = numericValue(body.incoming);
    if (incoming !== undefined) inventoryPatch.incoming = Math.max(0, incoming);
    const reorderPoint = numericValue(body.reorderPoint);
    if (reorderPoint !== undefined) inventoryPatch.reorderPoint = Math.max(0, reorderPoint);
    if (procurementCost !== undefined) inventoryPatch.unitCost = Math.max(0, procurementCost);

    // Older clients submit these fields even when unchanged. Avoid unnecessary
    // legacy inventory writes, but retain explicit cost/reorder edits and their
    // existing authorization. Never create an inventory document just for defaults.
    if (neonInventory && (inventoryPatch.reorderPoint !== undefined || inventoryPatch.unitCost !== undefined)) {
      const records = await serverClient.fetch<Array<{ _id: string; _rev: string; reorderPoint?: number; unitCost?: number }>>(
        `*[_type == "inventoryRecord" && product._ref == $id]{_id,_rev,reorderPoint,unitCost}`,
        { id: productId }, { cache: "no-store" },
      );
      if (records.length > 1) return NextResponse.json({code:"DBK148_DUPLICATE_INVENTORY",message:"Multiple inventory records exist for this product. Inventory metadata was not changed."},{status:409});
      const record = records[0];
      if (inventoryPatch.reorderPoint === (record?.reorderPoint ?? 5)) delete inventoryPatch.reorderPoint;
      if (inventoryPatch.unitCost === (record?.unitCost ?? 0)) delete inventoryPatch.unitCost;
      if (Object.keys(inventoryPatch).length && !record) return NextResponse.json({code:"DBK148_INVENTORY_METADATA_MISSING",message:"The inventory metadata record is missing. Save catalogue changes separately and review the inventory record before editing cost or reorder level."},{status:409});
      if (record) {
        neonMetadataInventoryId = record._id;
        neonMetadataInventoryRevision = record._rev;
      }
    }

    // Variant metadata saves must be revision-bound too: an in-flight POS sale
    // must not have its newly reduced variant quantities overwritten.
    let stockProductRevision: string | undefined = typeof managerProductRevision === "string"
      ? managerProductRevision
      : neonInventory && typeof body.productRevision === "string" && body.productRevision.trim()
        ? body.productRevision : neonInventory && (body.available !== undefined || body.ecommerceEnabled !== undefined || body.posEnabled !== undefined)
          ? allocationState?._rev : undefined;
    let stockInventoryRevision: string | undefined = neonMetadataInventoryRevision;
    let stockInventoryId: string | undefined = neonMetadataInventoryId;
    // Product quantities are company totals, while POS uses locationBalances. On an
    // explicit editor stock submission, place only the *unallocated* remainder at
    // the selected default store. Never take stock away from another branch.
    if (!neonInventory && staff.role !== "MANAGER" && (productPatch.initialStock !== undefined || productPatch.variants !== undefined)) {
      const [currentProduct, inventoryRecords] = await Promise.all([
        serverClient.fetch<{ _rev: string; initialStock?: number; variants?: Array<{ _key?: string; stockQuantity?: number }> } | null>(
          `*[_type == "product" && _id == $id][0]{_rev,initialStock,variants[]{_key,stockQuantity}}`, { id: productId }, { cache: "no-store" },
        ),
        serverClient.fetch<Array<{ _id: string; _rev: string; defaultStoreId?: string; locationBalances?: LocationBalance[] }>>(
          `*[_type == "inventoryRecord" && product._ref == $id]{_id,_rev,"defaultStoreId":defaultStore._ref,locationBalances[]{_key,store,storeId,storeName,storeCode,onHand,incoming,variants[]{_key,variantId,variantLabel,onHand,incoming}}}`,
          { id: productId }, { cache: "no-store" },
        ),
      ]);
      if (!currentProduct) return NextResponse.json({ message: "Product not found." }, { status: 404 });
      if (inventoryRecords.length > 1) {
        return NextResponse.json({ message: "Multiple inventory records were found. Resolve this conflict before editing stock." }, { status: 409 });
      }
      if (body.productRevision && body.productRevision !== currentProduct._rev) {
        return NextResponse.json({ message: "This product changed since you opened it (possibly due to a sale). Reload before editing stock." }, { status: 409 });
      }
      if (body.inventoryRevision && body.inventoryRevision !== inventoryRecords[0]?._rev) {
        return NextResponse.json({ message: "Store inventory changed since you opened this product. Reload before editing stock." }, { status: 409 });
      }
      const inventory = inventoryRecords[0];
      const selectedStoreId = cleanString(body.storeLocationId) || inventory?.defaultStoreId || "";
      if (!selectedStoreId) return NextResponse.json({ message: "Assign this product to a store before saving stock quantities." }, { status: 400 });
      const store = await serverClient.fetch<{ _id: string; name: string; code?: string } | null>(
        `*[_type == "storeLocation" && _id == $id && active != false][0]{_id,name,code}`, { id: selectedStoreId }, { cache: "no-store" },
      );
      if (!store) return NextResponse.json({ message: "Selected inventory store is not active." }, { status: 400 });
      const balances = inventory?.locationBalances || [];
      const storeSnapshot = { id: store._id, name: store.name, code: store.code };
      let nextBalances = balances;
      if (Array.isArray(productPatch.variants) && productPatch.variants.length > 0) {
        const documents = productPatch.variants as Array<{ _key: string; title?: string; colour?: string; size?: string; stockQuantity?: number }>;
        const keys = new Set(documents.map((variant) => variant._key));
        if (keys.size !== documents.length || documents.some((variant) => typeof variant.stockQuantity !== "number")) {
          return NextResponse.json({ message: "Every variant must have a unique identifier and a stock quantity." }, { status: 400 });
        }
        for (const balance of balances) {
          if (balance.variants?.some((variant) => !keys.has(variant.variantId || "") && Number(variant.onHand || 0) > 0)) {
            return NextResponse.json({ message: "A stocked variant cannot be removed until its location stock is transferred or cleared." }, { status: 409 });
          }
          if ((!balance.variants || balance.variants.length === 0) && Number(balance.onHand || 0) > 0) {
            return NextResponse.json({ message: "Move existing non-variant location stock before converting this product to variants." }, { status: 409 });
          }
        }
        for (const variant of documents) {
          const atOtherStores = balances.filter((row) => locationStoreId(row) !== store._id).reduce(
            (sum, row) => sum + locationOnHand(row, variant._key), 0,
          );
          const desired = variant.stockQuantity || 0;
          if (desired < atOtherStores) return NextResponse.json({ message: `Variant ${variant.title || variant._key} has ${atOtherStores} units at other stores. The company total cannot be lower.` }, { status: 409 });
          const current = locationOnHand(findLocationBalance(nextBalances, store._id), variant._key);
          nextBalances = adjustLocationBalance(nextBalances, storeSnapshot, {
            variantId: variant._key,
            variantLabel: variant.title || [variant.colour, variant.size].filter(Boolean).join(" / "),
            onHandDelta: desired - atOtherStores - current,
          });
        }
      } else if ((productPatch.variants !== undefined && (productPatch.variants as unknown[]).length === 0) || body.initialStock !== undefined) {
        if ((currentProduct.variants || []).length && balances.some((row) => (row.variants || []).some((variant) => Number(variant.onHand || 0) > 0))) {
          return NextResponse.json({ message: "Transfer or clear variant inventory before switching to a single stock quantity." }, { status: 409 });
        }
        const other = balances.filter((row) => locationStoreId(row) !== store._id).reduce((sum, row) => sum + locationOnHand(row), 0);
        const desired = Number(productPatch.initialStock ?? currentProduct.initialStock ?? 0);
        if (desired < other) return NextResponse.json({ message: `Other stores have ${other} units; company stock cannot be less.` }, { status: 409 });
        const current = locationOnHand(findLocationBalance(nextBalances, store._id));
        nextBalances = adjustLocationBalance(nextBalances, storeSnapshot, { onHandDelta: desired - other - current });
      }
      if (body.incoming !== undefined && (!currentProduct.variants || currentProduct.variants.length === 0)) {
        const totalIncoming = numericValue(body.incoming);
        if (totalIncoming === undefined || totalIncoming < 0) {
          return NextResponse.json({ message: "Incoming stock must be zero or higher." }, { status: 400 });
        }
        const incomingAtOthers = balances.filter((row) => locationStoreId(row) !== store._id).reduce(
          (sum, row) => sum + Math.max(0, Number(row.incoming || 0)), 0,
        );
        if (totalIncoming < incomingAtOthers) {
          return NextResponse.json({ message: `Other stores have ${incomingAtOthers} incoming units; total incoming cannot be lower.` }, { status: 409 });
        }
        const current = Math.max(0, Number(findLocationBalance(nextBalances, store._id)?.incoming || 0));
        nextBalances = adjustLocationBalance(nextBalances, storeSnapshot, { incomingDelta: totalIncoming - incomingAtOthers - current });
      }
      inventoryPatch.locationBalances = nextBalances;
      inventoryPatch.defaultStore = { _type: "reference", _ref: store._id };
      inventoryPatch.location = store.name;
      // Check revisions to avoid overwriting a sale that happened while editing.
      stockProductRevision = currentProduct._rev;
      stockInventoryRevision = inventory?._rev;
      stockInventoryId = inventory?._id;
    }

    // Preserve revision protection for metadata-only variant edits.
    if (neonInventory && managerProductRevision && body.variants !== undefined) {
      stockProductRevision = managerProductRevision;
    }
    let pendingAllocation:PendingAllocation|null=null;
    if (allocationRequested) {
      const docs=productPatch.variants as Array<{_key:string;retired?:boolean}>|undefined;
      if (!allocationState || body.productRevision!==allocationState._rev || !docs?.length) return NextResponse.json({message:'Reload product and submit its variants with the allocation.'},{status:409});
      pendingAllocation={id:'dbk151-'+randomUUID(),keys:docs.map(v=>v._key),sellableKeys:docs.filter(v=>!v.retired).map(v=>v._key),
        available:typeof productPatch.available==='boolean'?productPatch.available:allocationState.available!==false,
        posEnabled:typeof productPatch.posEnabled==='boolean'?productPatch.posEnabled:allocationState.posEnabled!==false,
        ecommerceEnabled:typeof productPatch.ecommerceEnabled==='boolean'?productPatch.ecommerceEnabled:allocationState.ecommerceEnabled!==false};
      try { await allocationPlan(productId,pendingAllocation,body.variantAllocation,allocationStoreScope); }
      catch(e){ console.error('DBK151 allocation preflight',e); return NextResponse.json({message:e instanceof Error && /Allocate exactly|whole-unit|allocation|incoming stock|registered variant|Quarantined|outstanding|invalid variant|disabled|assigned branch/i.test(e.message)?e.message:'Allocation preflight failed. No product changes saved.'},{status:409}); }
      // Stage catalogue metadata before the Neon commit; keep this product off
      // both sales channels until SQL succeeds, including after a lost response.
      productPatch.dbk151Pending=JSON.stringify(pendingAllocation);
      productPatch.available=false; productPatch.posEnabled=false; productPatch.ecommerceEnabled=false;
      stockProductRevision=allocationState._rev;
    }
    if (neonInventory && dbk120DesiredVariantKeys && !pendingAllocation) {
      try {
        await dbk120ValidateVariantReadiness(productId, dbk120DesiredVariantKeys);
      } catch (preflightError) {
        console.error('DBK120 variant safety preflight:', preflightError);
        return NextResponse.json({code:'DBK120_VARIANT_STOCK_CONFLICT',
          message:preflightError instanceof Error && /non-variant stock|historical stock transactions|Quarantined stock|Existing Neon variant identifiers/.test(preflightError.message)
            ? preflightError.message + ' Save catalogue changes only if you do not need to change variants now.'
            : 'Variant stock reconciliation is required before saving variant changes. No product changes were saved.'},
          {status:409,headers:{'Cache-Control':'private, no-store'}});
      }
    }

    const transaction = serverClient.transaction();

    if (Object.keys(productPatch).length > 0 || productUnset.length > 0) {
      transaction.patch(productId, (patch) => {
        let next = stockProductRevision ? patch.ifRevisionId(stockProductRevision) : patch;
        if (Object.keys(productPatch).length > 0) next = next.set(productPatch);
        if (productUnset.length > 0) next = next.unset([...new Set(productUnset)]);
        return next;
      });
    }

    if (Object.keys(inventoryPatch).length > 0 || inventoryUnset.length > 0) {
      const inventoryId = stockInventoryId || inventoryDocumentId(productId);
      if (!stockInventoryId) transaction.createIfNotExists({
        _id: inventoryId,
        _type: "inventoryRecord",
        product: { _type: "reference", _ref: productId },
        location: "Unassigned",
        reserved: 0,
        incoming: 0,
        reorderPoint: 5,
        unitCost: 0,
      });
      transaction.patch(inventoryId, (patch) => {
        let next = stockInventoryRevision ? patch.ifRevisionId(stockInventoryRevision) : patch;
        if (Object.keys(inventoryPatch).length > 0) next = next.set(inventoryPatch);
        if (inventoryUnset.length > 0) next = next.unset(inventoryUnset);
        return next;
      });
    }

    await transaction.commit();
    if (pendingAllocation) {
      try {
        const staged=await serverClient.fetch<{_rev:string;dbk151Pending?:string}|null>(`*[_type=="product" && _id==$productId][0]{_rev,dbk151Pending}`,{productId},{cache:'no-store'});
        if (!staged || parsePending(staged.dbk151Pending)?.id!==pendingAllocation.id) throw new Error('Staged catalogue not confirmed');
        await finishAllocation(productId,staged._rev,pendingAllocation,body.variantAllocation,staff.customerId,allocationStoreScope);
      } catch(e) {
        console.error('DBK151 allocation incomplete',e);
        return NextResponse.json({code:'DBK151_PENDING',message:'Variant catalogue staged; this product is paused for sales until allocation finishes. Reload and finish allocation. '+(e instanceof Error && /Allocate exactly|outstanding|stock changed|unresolved|allocation requires|assigned branch/i.test(e.message)?e.message:'')},{status:409});
      }
      revalidatePath('/'); revalidatePath('/shop'); return NextResponse.json({ok:true});
    }
    // Sanity holds only variant names/images/prices. The new Neon keys are
    // registered at zero balance, never copied from stale Sanity quantities.
    // If registration fails, the catalogue is already saved: return an honest
    // incomplete status. Repeating the metadata save can safely retry it.
    if (dbk120DesiredVariantKeys) {
      try {
        await dbk120RegisterCatalogueVariants(productId, dbk120DesiredVariantKeys);
      } catch (registrationError) {
        console.error('DBK120 variant registration incomplete:', registrationError);
        return NextResponse.json({code:'DBK120_NEON_REGISTRATION_PENDING',
          message:'Variant details were saved, but zero-stock Neon registration is incomplete. Do not purchase this variant yet; reload and retry the save.'},
          {status:503,headers:{'Cache-Control':'private, no-store'}});
      }
    }
    revalidatePath("/");
    revalidatePath("/shop");

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Product update failed:", error);
    const detail = error instanceof Error ? error.message : "";
    const code = error && typeof error === 'object' ? (error as { statusCode?: number; status?: number }) : null;
    if (code?.statusCode === 409 || code?.status === 409 ||
        /revision.*(mismatch|changed|conflict)|conflict.*revision/i.test(detail)) {
      return NextResponse.json({code:'DBK141_PRODUCT_REVISION_STALE',
        message:'The product was changed by another operation. Your changes were not applied. Reload and retry.'},
        {status:409,headers:{'Cache-Control':'private, no-store'}});
    }
    const failure = toSanityServiceError(error, "Product update failed.");
    return NextResponse.json({ message: failure.message }, { status: failure.status });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const maintenance = await dbk109MaintenanceDecision();
  if (maintenance !== 'OPEN') {
    return NextResponse.json({code:'DBK109_CUTOVER_FREEZE',retryable:false,
      message:dbk109FreezeMessage(maintenance)},
      {status:503,headers:{'Cache-Control':'private, no-store'}});
  }

  const staff = await getApiStaff(["ADMIN"]);
  if (!staff.ok) return NextResponse.json({ message: "Access denied." }, { status: staff.status });
  if (dbk69InventoryEnabled() || dbk109NeonAuthorityRequested()) {
    return NextResponse.json({message:'Product deletion is blocked once any Neon sales channel is selected. Disable sales channels instead.'},{status:409});
  }

  const { id } = await context.params;
  const productId = decodeURIComponent(id);

  try {
    const blockers = await serverClient.fetch<Array<{ _id: string; _type: string }>>(
      `*[references($productId) && !(_type in ["inventoryRecord", "inventoryMovement", "restockRequest"])]{_id,_type}`,
      { productId },
      { cache: "no-store" },
    );

    if (blockers.length > 0) {
      const types = [...new Set(blockers.map((item) => item._type))].join(", ");
      return NextResponse.json(
        {
          message: `This product is already referenced by ${types}. To preserve order/content history, hide it from E-commerce/POS instead of deleting it.`,
        },
        { status: 409 },
      );
    }

    const dependentIds = await serverClient.fetch<string[]>(
      `*[references($productId) && _type in ["inventoryRecord", "inventoryMovement", "restockRequest"]]._id`,
      { productId },
      { cache: "no-store" },
    );

    const transaction = serverClient.transaction();
    for (const dependentId of dependentIds) transaction.delete(dependentId);
    transaction.delete(productId);
    transaction.delete(`drafts.${productId}`);
    await transaction.commit();
    revalidatePath("/");
    revalidatePath("/shop");

    return NextResponse.json({ ok: true });
  } catch (cause) {
    console.error("Product deletion failed:", cause);
    const failure = toSanityServiceError(cause, "Product deletion failed.");
    return NextResponse.json({ message: failure.message }, { status: failure.status });
  }
}
