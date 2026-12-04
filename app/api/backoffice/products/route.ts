import { dbk109MaintenanceDecision, dbk109FreezeMessage } from '@/lib/db/dbk109-maintenance';
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { getApiStaff } from "@/lib/auth/api-authorization";
import { dbk69InventoryEnabled } from "@/lib/db/dbk69-inventory-neon";
import { dbk142RegisterZeroStockProduct } from "@/lib/db/dbk142-new-product";
import { dbk109LegacyInventoryWriteBlocked } from "@/lib/db/dbk109-cutover-authority";
import { toSanityServiceError } from "@/lib/sanity-error";
import { generateProductSku } from "@/sanity/lib/sku";
import { serverClient } from "@/sanity/lib/serverClient";

export const dynamic = "force-dynamic";

type ReferenceOption = { _id: string; title: string; slug?: string };
type StoreLocationOption = { _id: string; name: string; code?: string; locationType?: "MAIN" | "BRANCH" };
type VariantInput = {
  title?: string;
  colour?: string;
  size?: string;
  sku?: string;
  price?: number | null;
  stockQuantity?: number | null;
};

// Safe, non-sensitive rejection logging so Vercel logs identify the failed rule.
function productCreateInvalid(code: string, message: string) {
  console.warn('[DBK product create validation]', {code});
  return NextResponse.json({code, message}, {status:400,headers:{'Cache-Control':'private, no-store'}});
}

function clean(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

function cleanProductName(value: FormDataEntryValue | null) {
  return clean(value).replace(/\s+/g, " ");
}

function numberValue(value: FormDataEntryValue | null, fallback = 0) {
  const number = Number(clean(value));
  return Number.isFinite(number) ? number : fallback;
}

function booleanValue(value: FormDataEntryValue | null, fallback = false) {
  if (value === null) return fallback;
  return ["true", "1", "on", "yes"].includes(clean(value).toLowerCase());
}

function jsonArray(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value.trim()) return [] as string[];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
  } catch {
    return [] as string[];
  }
}

function textList(value: FormDataEntryValue | null) {
  return clean(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "product";
}

function references(ids: string[]) {
  return ids.map((id) => ({ _key: randomUUID().slice(0, 12), _type: "reference", _ref: id }));
}

function inventoryDocumentId(productId: string) {
  return `inventory.${productId.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
}

async function uploadImage(file: File | null) {
  if (!file || file.size === 0) return undefined;
  if (!file.type.startsWith("image/")) throw new Error(`${file.name || "Upload"} is not an image.`);
  if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name || "Image"} is larger than 12 MB.`);
  const asset = await serverClient.assets.upload("image", Buffer.from(await file.arrayBuffer()), {
    filename: file.name || `product-${Date.now()}`,
    contentType: file.type || undefined,
  });
  return { _type: "image", asset: { _type: "reference", _ref: asset._id } };
}

async function uniqueSlug(name: string) {
  const base = slugify(name);
  const exists = await serverClient.fetch<boolean>(`count(*[_type == "product" && slug.current == $slug]) > 0`, { slug: base });
  return exists ? `${base}-${randomUUID().slice(0, 6).toLowerCase()}` : base;
}

function productAccessDenied(status: 401 | 403, code = "PRODUCT_ROLE_REQUIRED", message?: string) {
  console.warn("[DBK188] product access rejected", { status, code });
  return NextResponse.json({ code, message: message || (status === 401 ? "Sign in to manage products." : "Only Admin or a Manager assigned to a store may create products.") }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER"]);
  if (!staff.ok) return productAccessDenied(staff.status);

  const [categories, collections, spaces, styles, products, storeLocations] = await Promise.all([
    serverClient.fetch<ReferenceOption[]>(`*[_type == "category"] | order(title asc){_id,title,"slug":slug.current}`, {}, { cache: "no-store" }),
    serverClient.fetch<ReferenceOption[]>(`*[_type == "collection"] | order(title asc){_id,title,"slug":slug.current}`, {}, { cache: "no-store" }),
    serverClient.fetch<ReferenceOption[]>(`*[_type == "shopSpace"] | order(title asc){_id,title,"slug":slug.current}`, {}, { cache: "no-store" }),
    serverClient.fetch<ReferenceOption[]>(`*[_type == "shopStyle"] | order(title asc){_id,title,"slug":slug.current}`, {}, { cache: "no-store" }),
    serverClient.fetch<ReferenceOption[]>(`*[_type == "product"] | order(name asc){_id,"title":name,"slug":slug.current}`, {}, { cache: "no-store" }),
    serverClient.fetch<StoreLocationOption[]>(`*[_type == "storeLocation" && active != false] | order(name asc){_id,name,code,locationType}`, {}, { cache: "no-store" }),
  ]);

  return NextResponse.json({ categories, collections, spaces, styles, products, storeLocations, stockAuthority: dbk69InventoryEnabled() ? "neon" : "sanity" });
}

export async function POST(request: Request) {
  let pendingProductId: string | null = null;
  const maintenance = await dbk109MaintenanceDecision();
  if (maintenance !== 'OPEN') {
    return NextResponse.json({code:'DBK109_CUTOVER_FREEZE',retryable:false,
      message:dbk109FreezeMessage(maintenance)},
      {status:503,headers:{'Cache-Control':'private, no-store'}});
  }

  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER"]);
  if (!staff.ok) return productAccessDenied(staff.status);
  // Fail closed if legacy inventory is blocked but the live inventory backend is not available.
  if (!dbk69InventoryEnabled() && dbk109LegacyInventoryWriteBlocked()) {
    return NextResponse.json({code:'DBK142_INVENTORY_UNAVAILABLE',
      message:'Product creation is temporarily unavailable while inventory is being prepared.'},
      {status:503,headers:{'Cache-Control':'private, no-store'}});
  }

  try {
    const form = await request.formData();
    const manager = staff.role === "MANAGER";
    const neonCreation = dbk69InventoryEnabled();
    const createRequestId = clean(form.get("createRequestId"));
    if (neonCreation && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(createRequestId)) {
      return productCreateInvalid('DBK143_EXPIRED_FORM', 'Product form expired. Refresh and try again.');
    }
    if (manager && !staff.storeLocationId) {
      return productAccessDenied(403, "PRODUCT_STORE_REQUIRED", "Manager must be assigned to a store before creating products.");
    }
    if (manager && ["onHand", "initialStock", "incoming", "reserved", "reorderPoint", "unitCost", "procurementCost"].some(field => form.has(field))) {
      return productAccessDenied(403, "PRODUCT_STOCK_FIELDS_FORBIDDEN", "Managers cannot edit stock quantities or production costs. Reopen the Manager product form.");
    }
    const name = cleanProductName(form.get("name"));
    const price = numberValue(form.get("price"));
    const wholesalePriceText = clean(form.get("wholesalePrice"));
    const wholesaleQuantityText = clean(form.get("wholesaleMinQuantity"));
    const wholesalePrice = wholesalePriceText ? Number(wholesalePriceText) : 0;
    const wholesaleMinQuantity = wholesalePrice !== 0 && wholesaleQuantityText ? Number(wholesaleQuantityText) : 0;
    const primaryCategory = clean(form.get("primaryCategory"));

    if (!name) return productCreateInvalid('DBK143_NAME_REQUIRED', 'Product name is required.');
    if (!(price > 0)) return productCreateInvalid('DBK143_RETAIL_PRICE', 'Retail price must be greater than zero.');
    if (wholesalePrice !== 0) {
      if (!Number.isFinite(wholesalePrice) || !(wholesalePrice > 0)) return productCreateInvalid('DBK143_WHOLESALE_PRICE', 'Wholesale price must be greater than zero.');
      if (wholesalePrice >= price) return productCreateInvalid('DBK143_WHOLESALE_PRICE_ORDER', 'Wholesale price must be lower than the retail price.');
      if (!Number.isSafeInteger(wholesaleMinQuantity) || wholesaleMinQuantity < 2) return productCreateInvalid('DBK143_WHOLESALE_MINIMUM', 'Wholesale minimum quantity is required and must be at least 2.');
    }
    if (!primaryCategory) return productCreateInvalid('DBK143_PRIMARY_CATEGORY', 'Primary category is required.');
    const categoryExists = await serverClient.fetch<string | null>(
      `*[_type == "category" && _id == $primaryCategory][0]._id`, { primaryCategory }, { cache: "no-store" });
    if (!categoryExists) return productCreateInvalid('DBK181_PRIMARY_CATEGORY_INVALID', 'Select an existing primary category.');

    if (manager && form.has("storeLocationId") && clean(form.get("storeLocationId")) && clean(form.get("storeLocationId")) !== staff.storeLocationId) {
      return productAccessDenied(403, "PRODUCT_STORE_SCOPE", "Managers can only create products at their assigned store.");
    }
    const storeLocationId = manager ? staff.storeLocationId! : clean(form.get("storeLocationId"));
    const selectedLocation = storeLocationId
      ? await serverClient.fetch<StoreLocationOption | null>(
          `*[_type == "storeLocation" && _id == $storeLocationId && active != false][0]{_id,name,code,locationType}`,
          { storeLocationId },
          { cache: "no-store" },
        )
      : null;
    if (storeLocationId && !selectedLocation) return productCreateInvalid('DBK143_INVALID_LOCATION', 'Select an active inventory location.');
    const mainLocations = !storeLocationId
      ? await serverClient.fetch<StoreLocationOption[]>(
          `*[_type == "storeLocation" && active != false && locationType == "MAIN"]{_id,name,code,locationType}`,
          {}, { cache: "no-store" },
        ) : [];
    // Only auto-select when the client has created exactly one MAIN store.
    // Multiple MAIN stores are valid, so require an explicit choice then.
    const storeLocation = selectedLocation || (mainLocations.length === 1 ? mainLocations[0] : null);
    if (!storeLocation && mainLocations.length > 1) {
      return productCreateInvalid('DBK143_MAIN_LOCATION_REQUIRED', 'Select the Main inventory location for this product.');
    }

    // A browser retry resumes the same product rather than generating another catalogue identity.
    const productId = `product.${(neonCreation ? createRequestId : randomUUID()).replaceAll("-", "")}`;
    const inventoryId = inventoryDocumentId(productId);
    // Check whether a previous request already saved this draft before any asset uploads.
    const existing = neonCreation ? await serverClient.fetch<{
      product: {_id:string;_rev:string;_type:string;name:string;price:number;wholesalePrice?:number;
        wholesaleMinQuantity?:number;primaryCategory?:string;dbk142CreateRequestId?:string;
        variantKeys?:string[];available?:boolean;ecommerceEnabled?:boolean;posEnabled?:boolean;dbk189Archived?:boolean;dbk189Deleted?:boolean;dbk189CreateFinished?:boolean;slug?:string;sku?:string} | null;
      inventory: {_id:string;_rev:string;storeId?:string} | null;
    }>(`{
      "product": *[_id == $productId][0]{_id,_rev,_type,name,price,wholesalePrice,wholesaleMinQuantity,
        "primaryCategory":primaryCategory._ref,dbk142CreateRequestId,"variantKeys":variants[]._key,
        available,ecommerceEnabled,posEnabled,dbk189Archived,dbk189Deleted,dbk189CreateFinished,"slug":slug.current,sku},
      "inventory": *[_id == $inventoryId][0]{_id,_rev,"storeId":defaultStore._ref}
    }`, {productId,inventoryId}, {cache:'no-store'}) : {product:null,inventory:null};
    if (existing.product?.dbk189Deleted) return NextResponse.json({message:"This product was deleted. Start a fresh product form."},{status:410});
    if (existing.product?.dbk189Archived === true || (existing.product?.dbk189CreateFinished !== true && existing.product?.available === false && existing.product.ecommerceEnabled === false && existing.product.posEnabled === false && (booleanValue(form.get("ecommerceEnabled"),true) || booleanValue(form.get("posEnabled"),true)))) {
      return NextResponse.json({code:'DBK189_CREATE_ARCHIVED',message:'This product has been archived. Open its catalogue record to restore it, or start a fresh product form.'}, {status:409,headers:{'Cache-Control':'private, no-store'}});
    }
    if (existing.product || existing.inventory) {
      if (!existing.product || !existing.inventory || existing.product._type !== 'product' ||
          existing.product.dbk142CreateRequestId !== createRequestId ||
          existing.product.name !== name || Number(existing.product.price) !== price ||
          Number(existing.product.wholesalePrice || 0) !== wholesalePrice ||
          Number(existing.product.wholesaleMinQuantity || 0) !== wholesaleMinQuantity ||
          existing.product.primaryCategory !== primaryCategory ||
          existing.inventory.storeId !== storeLocation?._id) {
        return NextResponse.json({code:'DBK142_CREATE_REQUEST_CONFLICT',
          message:'This product form was already used for a different product. Open a fresh form to continue.'},
          {status:409,headers:{'Cache-Control':'private, no-store'}});
      }
    }
    // New products must be ready for at least one sales channel. Internal
    // stock-registration staging below remains unavailable until it completes.
    const ecommerceEnabled = booleanValue(form.get("ecommerceEnabled"), true);
    const posEnabled = booleanValue(form.get("posEnabled"), true);
    const requestedAvailable = booleanValue(form.get("available"), true);
    if (!ecommerceEnabled && !posEnabled) {
      return productCreateInvalid('DBK143_CHANNEL_REQUIRED', 'Select at least one sales channel: E-commerce or POS.');
    }
    if (!requestedAvailable) {
      return productCreateInvalid('DBK191_ACTIVE_REQUIRED', 'New products must be enabled for sales. Use Archive after creating a product if it needs to be removed from sales.');
    }
    const slug = existing.product?.slug || await uniqueSlug(name);
    const sku = existing.product?.sku || generateProductSku(name, productId);
    const now = new Date().toISOString();
    const heroImage = existing.product ? undefined : await uploadImage(form.get("heroImage") instanceof File ? form.get("heroImage") as File : null);
    const galleryFiles = form.getAll("galleryImages").filter((entry): entry is File => entry instanceof File && entry.size > 0);
    const gallery = (await Promise.all((existing.product ? [] : galleryFiles).map((file) => uploadImage(file))))
      .filter((image): image is NonNullable<typeof image> => Boolean(image))
      .map((image) => ({ ...image, _key: randomUUID().slice(0, 12) }));

    let variants: VariantInput[] = [];
    try {
      const raw = clean(form.get("variants"));
      variants = raw ? JSON.parse(raw) as VariantInput[] : [];
      if (!Array.isArray(variants)) variants = [];
    } catch {
      return productCreateInvalid('DBK143_VARIANTS_INVALID', 'Product variants are invalid.');
    }

    const variantDocuments = [];
    for (let index = 0; index < variants.length; index += 1) {
      const variant = variants[index];
      const image = existing.product ? undefined : await uploadImage(form.get(`variantImage-${index}`) instanceof File ? form.get(`variantImage-${index}`) as File : null);
      if (manager && variant.stockQuantity !== undefined && variant.stockQuantity !== null) {
        return productAccessDenied(403, "PRODUCT_VARIANT_STOCK_FORBIDDEN", "Managers cannot set variant stock quantities.");
      }
      variantDocuments.push({
        _key: randomUUID().slice(0, 12),
        _type: "object",
        title: variant.title?.trim() || undefined,
        colour: variant.colour?.trim() || undefined,
        size: variant.size?.trim() || undefined,
        sku: variant.sku?.trim() || undefined,
        price: typeof variant.price === "number" && variant.price > 0 ? variant.price : undefined,
        stockQuantity: manager ? 0 : typeof variant.stockQuantity === "number" && variant.stockQuantity >= 0 ? variant.stockQuantity : undefined,
        ...(image ? { image } : {}),
      });
    }

    const variantStockTotal = variantDocuments.reduce(
      (total, variant) => total + (typeof variant.stockQuantity === "number" ? variant.stockQuantity : 0),
      0,
    );
    const initialStock = manager ? 0 : variantDocuments.length > 0
      ? variantStockTotal
      : Math.max(0, numberValue(form.get("initialStock")));
    // All new inventory-authoritative products must begin at ZERO physical stock.
    // Stock is added afterwards using the audited Purchase/Receive workflow.
    if (neonCreation && (initialStock !== 0 || numberValue(form.get("incoming")) !== 0 ||
        variantDocuments.some(v => Number(v.stockQuantity || 0) !== 0))) {
      return productCreateInvalid('DBK142_STOCK_MUST_START_AT_ZERO',
        'New products start with zero stock. Create the product first, then add stock through Inventory.');
    }
    if (neonCreation && !storeLocation) {
      return productCreateInvalid('DBK143_LOCATION_REQUIRED', 'Choose an inventory location before creating the product.');
    }
    const procurementCost = manager ? 0 : Math.max(0, numberValue(form.get("procurementCost")));
    const compareAtPrice = numberValue(form.get("compareAtPrice"));
    const salePrice = numberValue(form.get("salePrice"));
    const retailPriceForSale = numberValue(form.get("retailPrice")) || numberValue(form.get("price"));
    if (compareAtPrice > 0 && retailPriceForSale > 0 && compareAtPrice <= retailPriceForSale) {
      return productCreateInvalid('DBK143_COMPARE_AT_PRICE', 'Compare-at price must be higher than the retail price.');
    }
    if (salePrice > 0 && retailPriceForSale > 0 && salePrice >= retailPriceForSale) {
      return productCreateInvalid('DBK143_SALE_PRICE', 'Sale price must be lower than the retail price.');
    }
    const saleStartAt = clean(form.get("saleStartAt"));
    const saleEndAt = clean(form.get("saleEndAt"));
    if (saleStartAt && saleEndAt && new Date(saleEndAt).getTime() <= new Date(saleStartAt).getTime()) {
      return productCreateInvalid('DBK143_SALE_DATES', 'Sale end must be after sale start.');
    }
    const rating = numberValue(form.get("rating"));
    const reviewCount = Math.max(0, Math.floor(numberValue(form.get("reviewCount"))));

    const productDocument = {
      _id: productId,
      _type: "product",
      name,
      slug: { _type: "slug", current: slug },
      sku,
      price,
      ...(wholesalePrice > 0 && wholesaleMinQuantity >= 2 ? { wholesalePrice, wholesaleMinQuantity } : {}),
      procurementCost,
      ecommerceEnabled,
      posEnabled,
      dbk189Archived: false,
      ...(neonCreation ? { dbk189CreateFinished: false } : {}),
      ...(compareAtPrice > 0 ? { compareAtPrice } : {}),
      ...(rating >= 4 && rating <= 4.8 ? { rating } : {}),
      ...(reviewCount > 0 ? { reviewCount } : {}),
      primaryCategory: { _type: "reference", _ref: primaryCategory },
      categories: references(jsonArray(form.get("categories")).filter((id) => id !== primaryCategory)),
      collections: references(jsonArray(form.get("collections"))),
      pairings: references(jsonArray(form.get("pairings")).filter((id) => id !== productId)),
      merchandisedSamples: references(jsonArray(form.get("merchandisedSamples")).filter((id) => id !== productId)),
      spaces: references(jsonArray(form.get("spaces"))),
      styles: references(jsonArray(form.get("styles"))),
      ...(heroImage ? { heroImage } : {}),
      ...(gallery.length ? { gallery } : {}),
      shortDescription: clean(form.get("shortDescription")) || undefined,
      description: clean(form.get("description")) || undefined,
      colours: textList(form.get("colours")),
      variants: variantDocuments,
      materials: textList(form.get("materials")),
      dimensions: clean(form.get("dimensions")) || undefined,
      careInstructions: clean(form.get("careInstructions")) || undefined,
      initialStock,
      featured: booleanValue(form.get("featured")),
      newArrival: booleanValue(form.get("newArrival")),
      bestSeller: booleanValue(form.get("bestSeller")),
      onSale: booleanValue(form.get("onSale")),
      ...(salePrice > 0 ? { salePrice } : {}),
      ...(saleStartAt ? { saleStartAt } : {}),
      ...(saleEndAt ? { saleEndAt } : {}),
      // Keep the catalogue item unavailable until its zero-stock registration is confirmed.
      available: neonCreation ? false : requestedAvailable,
      ...(neonCreation ? { dbk142CreateRequestId: createRequestId } : {}),
    };

    if (neonCreation) {
      // Never reinterpret an existing draft as having different variants on retry.
      if (existing.product && (existing.product.variantKeys || []).length !== variantDocuments.length) {
        return NextResponse.json({code:'DBK142_CREATE_REQUEST_CONFLICT',
          message:'The product draft has changed. Open the saved item rather than recreating it.'},
          {status:409,headers:{'Cache-Control':'private, no-store'}});
      }
      if (!existing.product) {
        // A single catalogue transaction creates the product and its metadata inventory record.
        // Both are hidden from shoppers until physical stock identities exist in Neon.
        const transaction = serverClient.transaction();
        transaction.create(productDocument);
        transaction.create({
          _id: inventoryId,
          _type: 'inventoryRecord',
          product: { _type:'reference',_ref:productId },
          location: storeLocation!.name,
          defaultStore: { _type:'reference',_ref:storeLocation!._id },
          locationBalances: [{
            _key:`store-${storeLocation!._id.replace(/[^a-zA-Z0-9]/g, '').slice(0,24)}`,
            store:{_type:'reference',_ref:storeLocation!._id},
            storeId:storeLocation!._id,storeName:storeLocation!.name,storeCode:storeLocation!.code,
            onHand:0,incoming:0,
            ...(variantDocuments.length ? {variants:variantDocuments.map(v=>({
              _key:`variant-${String(v._key).replace(/[^a-zA-Z0-9]/g, '').slice(0,24)}`,
              variantId:v._key,variantLabel:v.title || [v.colour,v.size].filter(Boolean).join(' / '),
              onHand:0,incoming:0,
            }))} : {}),
          }],
          reserved:0,incoming:0,reorderPoint:Math.max(0,numberValue(form.get('reorderPoint'),5)),
          unitCost:procurementCost,createdAt:now,updatedAt:now,
        });
        await transaction.commit();
      }
      pendingProductId = productId;
      const saved = await serverClient.fetch<{
        product: {_id:string;_rev:string;variantKeys?:string[];available?:boolean;ecommerceEnabled?:boolean;posEnabled?:boolean;dbk189Archived?:boolean;dbk189Deleted?:boolean;dbk189CreateFinished?:boolean;slug?:string;sku?:string} | null;
        inventory: {_id:string;_rev:string} | null;
      }>(`{
        "product": *[_id == $productId][0]{_id,_rev,"variantKeys":variants[]._key,available,ecommerceEnabled,posEnabled,dbk189Archived,dbk189Deleted,dbk189CreateFinished,"slug":slug.current,sku},
        "inventory": *[_id == $inventoryId][0]{_id,_rev}
      }`, {productId,inventoryId}, {cache:'no-store'});
      if (!saved.product?._rev || !saved.inventory?._rev) {
        throw new Error('Catalogue creation not fully persisted; retry needed');
      }
      if (saved.product.dbk189Deleted) return NextResponse.json({message:"This product was deleted. Start a fresh product form."},{status:410});
      if (saved.product.dbk189Archived === true || (saved.product.dbk189CreateFinished !== true && saved.product.available === false && saved.product.ecommerceEnabled === false && saved.product.posEnabled === false && (ecommerceEnabled || posEnabled))) {
        return NextResponse.json({code:'DBK189_CREATE_ARCHIVED',message:'This product has been archived. It was not republished by this request.'}, {status:409,headers:{'Cache-Control':'private, no-store'}});
      }
      // A completed creation request is never allowed to re-register or publish
      // a product later edited, unpublished or moved to another store.
      if (saved.product.dbk189CreateFinished === true) return NextResponse.json({ok:true,productId,slug:saved.product.slug,sku:saved.product.sku},{status:200});
      if ((saved.product.ecommerceEnabled !== undefined && saved.product.ecommerceEnabled !== ecommerceEnabled) ||
          (saved.product.posEnabled !== undefined && saved.product.posEnabled !== posEnabled)) {
        return NextResponse.json({code:'DBK142_CREATE_REQUEST_CONFLICT',message:'Sales channels changed while creating this product. Retry the original settings before editing the saved product.'},{status:409,headers:{'Cache-Control':'private, no-store'}});
      }
      // DBK144: The registration helper validates and normalizes variant IDs.
      // A non-variant product is represented in stock by the empty key ('').
      // Do not normalize here as well: feeding [''] back into that validator
      // rejects a legitimate non-variant product and leaves a partial draft.
      await dbk142RegisterZeroStockProduct({
        productId, locationId:storeLocation!._id,variantIds:saved.product.variantKeys || [],
        productRevision:saved.product._rev,inventoryRevision:saved.inventory._rev,
      });
      // Reveal the product only after verifying that every stock identity exists.
      await serverClient.patch(productId).ifRevisionId(saved.product._rev).set({available:requestedAvailable,dbk189CreateFinished:true}).commit();
      pendingProductId = null;
      revalidatePath('/');
      revalidatePath('/shop');
      return NextResponse.json({ok:true,productId,slug:saved.product.slug,sku:saved.product.sku},
        {status:existing.product ? 200 : 201});
    }

    // Legacy creation path is retained only when the old inventory backend remains authoritative.
    const transaction = serverClient.transaction();
    transaction.create(productDocument);
      transaction.create({
        _id: inventoryDocumentId(productId),
        _type: "inventoryRecord",
        product: { _type: "reference", _ref: productId },
        location: storeLocation?.name || "Unassigned",
        ...(storeLocation ? {
          defaultStore: { _type: "reference", _ref: storeLocation._id },
          locationBalances: [{
            _key: `store-${storeLocation._id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 24)}`,
            store: { _type: "reference", _ref: storeLocation._id },
            storeId: storeLocation._id,
            storeName: storeLocation.name,
            storeCode: storeLocation.code,
            onHand: initialStock,
            incoming: Math.max(0, numberValue(form.get("incoming"))),
            ...(variantDocuments.length ? { variants: variantDocuments.map((variant) => ({
              _key: `variant-${String(variant._key).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24)}`,
              variantId: variant._key,
              variantLabel: variant.title || [variant.colour, variant.size].filter(Boolean).join(" / "),
              onHand: Math.max(0, Number(variant.stockQuantity || 0)),
              incoming: 0,
            })) } : {}),
          }],
        } : {}),
        reserved: 0,
        incoming: Math.max(0, numberValue(form.get("incoming"))),
        reorderPoint: Math.max(0, numberValue(form.get("reorderPoint"), 5)),
        unitCost: procurementCost,
        createdAt: now,
        updatedAt: now,
      });
      await transaction.commit();
      revalidatePath("/");
      revalidatePath("/shop");

      return NextResponse.json({ ok: true, productId, slug, sku }, { status: 201 });
  } catch (cause) {
    console.error("Product creation failed:", {productId:pendingProductId, cause});
    if (pendingProductId) {
      return NextResponse.json({code:'DBK142_STOCK_REGISTRATION_PENDING',productId:pendingProductId,
        message:'Product details were saved, but inventory setup could not finish. Click Create Product again to resume the same item; do not start another copy.'},
        {status:503,headers:{'Cache-Control':'private, no-store'}});
    }
    const failure = toSanityServiceError(cause, "Product creation failed.");
    return NextResponse.json({message:failure.status === 402
        ? 'The product catalogue cannot accept new entries right now. Contact the administrator.'
        : 'Product could not be created. Please retry or contact the administrator if this continues.'},
      {status:failure.status,headers:{'Cache-Control':'private, no-store'}});
  }
}
