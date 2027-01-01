import "server-only";
import { getConfiguredBulkPromotion } from "@/lib/dbk205-promotion-server";
import { bulkPromotionActive, promotionUnitPrice, bulkPromotionPercent, type BulkPromotion } from "@/lib/product-pricing";

import imageUrlBuilder from "@sanity/image-url";

import type {
  CatalogTag,
  ShopCategory,
  ShopNavigation,
  ShopLook,
  ShopLookProduct,
  StoreProduct,
} from "@/types/commerce";

import { client } from "./client";
import { optimizeSanityImageUrl } from "./optimizedImage";
import { serverClient } from "./serverClient";
import { locationOnHand, type LocationBalance } from "@/lib/inventory/location-stock";
import { dbk69AllBalances, dbk69BalancesForProducts, dbk69InventoryEnabled } from "@/lib/db/dbk69-inventory-neon";
import { dbk69OverlayStock, type Dbk69Balance } from "@/lib/db/dbk69-inventory-core";

const imageBuilder = imageUrlBuilder(client);

type ImageSource =
  Parameters<typeof imageBuilder.image>[0];

type SanityReferenceLabel = {
  _id?: string;
  title?: string;
  slug?: string;
  parent?: SanityReferenceLabel;
};

type SanityProductRecord = {
  _id: string;

  name?: string;
  slug?: string;
  sku?: string;

  price?: number;
  compareAtPrice?: number;
  wholesalePrice?: number;
  wholesaleMinQuantity?: number;
  procurementCost?: number;
  ecommerceEnabled?: boolean;
  posEnabled?: boolean;
  rating?: number;
  reviewCount?: number;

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
    image?: ImageSource;
  }>;
  materials?: string[];

  dimensions?: string;
  careInstructions?: string;

  initialStock?: number;
  variantAllocationManaged?:boolean;
  available?: boolean;

  featured?: boolean;
  newArrival?: boolean;
  bestSeller?: boolean;
  onSale?: boolean;
  salePrice?: number;
  saleStartAt?: string;
  saleEndAt?: string;
  pairingIds?: string[];
  merchandisedSampleIds?: string[];

  heroImage?: ImageSource;
  gallery?: ImageSource[];

  primaryCategory?: SanityReferenceLabel;
  categories?: SanityReferenceLabel[];

  spaces?: SanityReferenceLabel[];
  styles?: SanityReferenceLabel[];
  collections?: SanityReferenceLabel[];
};

type SanityShopLookRecord = {
  _id: string;
  title?: string;
  slug?: string;
  eyebrow?: string;
  description?: string;
  heroImage?: ImageSource;
  space?: SanityReferenceLabel;
  style?: SanityReferenceLabel;
  featured?: boolean;
  active?: boolean;
  displayOrder?: number;
  seoTitle?: string;
  seoDescription?: string;
  products?: Array<{
    _key?: string;
    quantity?: number;
    note?: string;
    product?: SanityProductRecord | null;
  }>;
};

type SanityCategoryRecord = {
  _id: string;

  title?: string;
  slug?: string;

  description?: string;

  parentId?: string;

  /*
   * For navigation categories we retrieve
   * the final Sanity CDN URL directly in GROQ.
   */
  imageUrl?: string | null;
};

/* -------------------------------------------------------------------------- */
/* PRODUCT PROJECTION                                                         */
/* -------------------------------------------------------------------------- */

const productProjection = `{
  _id,
  name,
  "slug": slug.current,
  sku,
  price,
  compareAtPrice,
  wholesalePrice,
  wholesaleMinQuantity,
  procurementCost,
  ecommerceEnabled,
  posEnabled,
  rating,
  reviewCount,
  shortDescription,
  description,
  colours,
  variants[retired != true]{
    _key,
    title,
    colour,
    size,
    sku,
    price,
    stockQuantity,
    image
  },
  materials,
  dimensions,
  careInstructions,
  initialStock,
  "variantAllocationManaged": defined(dbk151Pending) || dbk151VariantAllocated == true,
  available,
  featured,
  newArrival,
  bestSeller,
  onSale,
  salePrice,
  saleStartAt,
  saleEndAt,
  "pairingIds": pairings[]._ref,
  "merchandisedSampleIds": merchandisedSamples[]._ref,
  heroImage,
  gallery,

  "primaryCategory": primaryCategory->{
    _id,
    title,
    "slug": slug.current,

    "parent": parent->{
      _id,
      title,
      "slug": slug.current
    }
  },

  "categories": categories[]->{
    _id,
    title,
    "slug": slug.current
  },

  "spaces": spaces[]->{
    _id,
    title,
    "slug": slug.current
  },

  "styles": styles[]->{
    _id,
    title,
    "slug": slug.current
  },

  "collections": collections[]->{
    _id,
    title,
    "slug": slug.current
  }
}`;

/* -------------------------------------------------------------------------- */
/* IMAGE HELPERS                                                              */
/* -------------------------------------------------------------------------- */

function toImageUrl(
  source?: ImageSource,
) {
  if (!source) {
    return "";
  }

  return imageBuilder
    .image(source)
    .width(1400)
    .fit("max")
    .quality(72)
    .auto("format")
    .url();
}

/* -------------------------------------------------------------------------- */
/* TAG HELPERS                                                                */
/* -------------------------------------------------------------------------- */

function tagFromReference(
  value?: SanityReferenceLabel,
): CatalogTag | null {
  if (
    !value?.title ||
    !value.slug
  ) {
    return null;
  }

  return {
    title: value.title,
    slug: value.slug,
  };
}

function tagsFromReferences(
  values?: SanityReferenceLabel[],
): CatalogTag[] {
  return (values || [])
    .map(tagFromReference)
    .filter(
      (
        item,
      ): item is CatalogTag =>
        Boolean(item),
    );
}

/* -------------------------------------------------------------------------- */
/* STOCK                                                                      */
/* -------------------------------------------------------------------------- */

function stockLabel(
  stock: number | undefined,
  available: boolean | undefined,
) {
  if (
    available === false
  ) {
    return "Unavailable";
  }

  if (
    typeof stock !== "number"
  ) {
    return "Availability on request";
  }

  if (stock <= 0) {
    return "Out of stock";
  }

  if (stock <= 5) {
    return "Low stock";
  }

  return "In stock";
}

/* -------------------------------------------------------------------------- */
/* SALE SCHEDULING                                                            */
/* -------------------------------------------------------------------------- */

function saleIsActive(record: SanityProductRecord, now = Date.now()) {
  if (record.onSale !== true) return false;
  const start = record.saleStartAt ? new Date(record.saleStartAt).getTime() : Number.NEGATIVE_INFINITY;
  const end = record.saleEndAt ? new Date(record.saleEndAt).getTime() : Number.POSITIVE_INFINITY;
  if (!Number.isFinite(start) && record.saleStartAt) return false;
  if (!Number.isFinite(end) && record.saleEndAt) return false;
  return now >= start && now <= end;
}

/* -------------------------------------------------------------------------- */
/* PRODUCT MAPPER                                                             */
/* -------------------------------------------------------------------------- */

function mapProduct(
  record: SanityProductRecord,
  bulkPromotion?: BulkPromotion,
): StoreProduct {
  const heroImage =
    toImageUrl(
      record.heroImage,
    );

  const gallery =
    (
      record.gallery ||
      []
    )
      .map(toImageUrl)
      .filter(Boolean);

  const images =
    Array.from(
      new Set(
        [
          heroImage,
          ...gallery,
        ].filter(Boolean),
      ),
    );

  const description =
    record.shortDescription?.trim() ||
    record.description?.trim() ||
    "Product details are being prepared. Contact Decor by Kasiwa for more information about this piece.";

  const saleActive = saleIsActive(record);
  const configuredRetail = typeof record.price === "number" ? record.price : 0;
  const configuredSale = typeof record.salePrice === "number" && record.salePrice > 0 && record.salePrice < configuredRetail
    ? record.salePrice
    : undefined;
  const scheduledSaleActive = saleActive && configuredSale !== undefined;
  const individualPrice = scheduledSaleActive ? configuredSale : configuredRetail;
  const effectivePrice = bulkPromotionActive(bulkPromotion)
    ? Math.min(individualPrice, promotionUnitPrice(configuredRetail, bulkPromotionPercent({name: record.name, bulkPromotion}))) : individualPrice;
  const effectiveStock = record.variants?.length
    ? record.variants.reduce((sum, variant) => sum + Math.max(0, Number(variant.stockQuantity || 0)), 0)
    : typeof record.initialStock === "number"
      ? Math.max(0, record.initialStock)
      : undefined;

  return {
    id: record._id,
    pairingIds: record.pairingIds || [],
    merchandisedSampleIds: record.merchandisedSampleIds || [],

    slug:
      record.slug ||
      record._id,

    sku:
      record.sku,

    name:
      record.name ||
      "Untitled product",

    category:
      record.primaryCategory
        ?.title ||
      "Uncategorised",

    categorySlug:
      record.primaryCategory
        ?.slug,

    categoryId:
      record.primaryCategory
        ?._id,

    categoryParent:
      tagFromReference(
        record.primaryCategory
          ?.parent,
      ) || undefined,

    price: effectivePrice,

    retailPrice: configuredRetail,

    compareAtPrice:
      typeof record.compareAtPrice === "number" && record.compareAtPrice > configuredRetail
        ? record.compareAtPrice
        : undefined,

    wholesalePrice:
      typeof record.wholesalePrice === "number" && record.wholesalePrice > 0
        ? record.wholesalePrice
        : undefined,

    wholesaleMinQuantity:
      typeof record.wholesaleMinQuantity === "number" && record.wholesaleMinQuantity >= 2
        ? Math.floor(record.wholesaleMinQuantity)
        : undefined,

    currency:
      "KES",

    variantAllocationManaged:record.variantAllocationManaged===true,
    ecommerceEnabled: record.ecommerceEnabled !== false,
    posEnabled: record.posEnabled !== false,

    rating:
      typeof record.rating === "number"
        ? record.rating
        : undefined,

    reviewCount:
      typeof record.reviewCount === "number"
        ? record.reviewCount
        : undefined,

    description,

    story:
      record.description?.trim() ||
      description,

    materials:
      record.materials ||
      [],

    dimensions:
      record.dimensions?.trim() ||
      "Dimensions available on request.",

    care:
      record.careInstructions?.trim() ||
      "Care guidance available on request.",

    stock:
      stockLabel(
        effectiveStock,
        record.available,
      ),

    stockQuantity:
      typeof effectiveStock === "number"
        ? effectiveStock
        : null,

    colours:
      record.colours ||
      [],

    variants: (record.variants || []).map((variant, index) => ({
      id: variant._key || `${record._id}-variant-${index}`,
      title: variant.title?.trim() || undefined,
      colour: variant.colour?.trim() || undefined,
      size: variant.size?.trim() || undefined,
      sku: variant.sku?.trim() || undefined,
      price: typeof variant.price === "number" ? variant.price : undefined,
      stockQuantity: typeof variant.stockQuantity === "number" ? variant.stockQuantity : null,
      imageUrl: variant.image ? toImageUrl(variant.image) : undefined,
    })),

    heroImage,

    images,

    related: [],

    categories:
      tagsFromReferences(
        record.categories,
      ),

    spaces:
      tagsFromReferences(
        record.spaces,
      ),

    styles:
      tagsFromReferences(
        record.styles,
      ),

    collections:
      tagsFromReferences(
        record.collections,
      ),

    featured:
      record.featured,

    newArrival:
      record.newArrival,

    bestSeller:
      record.bestSeller,

    onSale: scheduledSaleActive || effectivePrice < configuredRetail,
    ...(bulkPromotion ? {bulkPromotion, individualSaleEnabled: record.onSale === true} : {}),
    salePrice: configuredSale,
    saleStartAt: record.saleStartAt,
    saleEndAt: record.saleEndAt,

    available:
      record.available !==
      false,
  };
}

/* -------------------------------------------------------------------------- */
/* SHOP BY LOOK                                                               */
/* -------------------------------------------------------------------------- */

const shopLookProjection = `{
  _id,
  title,
  "slug": slug.current,
  eyebrow,
  description,
  heroImage,
  "space": space->{_id, title, "slug": slug.current},
  "style": style->{_id, title, "slug": slug.current},
  featured,
  active,
  displayOrder,
  seoTitle,
  seoDescription,
  products[]{
    _key,
    quantity,
    note,
    "product": product->${productProjection}
  }
}`;

function mapShopLook(record: SanityShopLookRecord, bulkPromotion?: BulkPromotion): ShopLook {
  const products: ShopLookProduct[] = (record.products || [])
    .filter(
      (line): line is NonNullable<typeof line> & { product: SanityProductRecord } =>
        Boolean(
          line?.product?._id &&
            line.product.available !== false &&
            line.product.ecommerceEnabled !== false &&
            typeof line.product.price === "number" &&
            line.product.price > 0,
        ),
    )
    .map((line, index) => ({
      id: line._key || `${record._id}-product-${index}`,
      quantity:
        typeof line.quantity === "number" && line.quantity > 0
          ? Math.floor(line.quantity)
          : 1,
      note: line.note?.trim() || undefined,
      product: mapProduct(line.product, bulkPromotion),
    }));

  const firstProductImage = products.find((line) => line.product.heroImage)?.product.heroImage;
  const totalPrice = products.reduce(
    (sum, line) => sum + line.product.price * line.quantity,
    0,
  );
  const totalUnits = products.reduce((sum, line) => sum + line.quantity, 0);

  return {
    id: record._id,
    title: record.title?.trim() || "Untitled look",
    slug: record.slug || record._id,
    eyebrow: record.eyebrow?.trim() || undefined,
    description:
      record.description?.trim() ||
      "A curated Decor by Kasiwa room edit combining complementary pieces.",
    heroImageUrl: toImageUrl(record.heroImage) || firstProductImage || undefined,
    space: tagFromReference(record.space) || undefined,
    style: tagFromReference(record.style) || undefined,
    products,
    featured: record.featured,
    active: record.active !== false,
    displayOrder: record.displayOrder,
    seoTitle: record.seoTitle?.trim() || undefined,
    seoDescription: record.seoDescription?.trim() || undefined,
    totalPrice,
    totalUnits,
  };
}

async function readShopLookRecords(): Promise<SanityShopLookRecord[]> {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID) return [];

  return client.fetch<SanityShopLookRecord[]>(
    `*[
      _type == "shopLook" &&
      defined(slug.current) &&
      active != false
    ] | order(featured desc, displayOrder asc, title asc) ${shopLookProjection}`,
    {},
    { next: { revalidate: 10 } },
  );
}

type ShopLookPreview = Pick<ShopLook, "title" | "slug" | "heroImageUrl" | "featured">;

function shopLookPreviews(records: SanityShopLookRecord[]): ShopLookPreview[] {
  return records.map(record => mapShopLook(record)).filter(look => look.products.length > 0)
    .map(({title, slug, heroImageUrl, featured}) => ({title, slug, heroImageUrl, featured}));
}

// Navigation only needs a title, link and image. It must never read live stock.
export async function getFeaturedShopLookPreview(): Promise<ShopLookPreview | null> {
  const previews = shopLookPreviews(await readShopLookRecords());
  return previews.find(look => look.featured) || previews[0] || null;
}

export async function getShopLooks(): Promise<ShopLook[]> {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID) return [];
  const records = await readShopLookRecords();
  const bulkPromotion = await getConfiguredBulkPromotion();
  const looks = records.map(record => mapShopLook(record, bulkPromotion)).filter((look) => look.products.length > 0);
  if (!dbk69InventoryEnabled()) return looks;
  const balances = await dbk69BalancesForProducts(looks.flatMap(look => look.products.map(line => line.product.id)));
  return looks.map(look => ({...look,products:look.products.map(line => ({
    ...line,product:withNeonCatalogBalance(line.product,balances.filter(r => r.product_id === line.product.id)),
  }))}));
}

export async function getFeaturedShopLook(): Promise<ShopLook | null> {
  const looks = await getShopLooks();
  return looks.find((look) => look.featured) || looks[0] || null;
}

async function readShopLookRecord(slug: string): Promise<SanityShopLookRecord | null> {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID) return null;

  return client.fetch<SanityShopLookRecord | null>(
    `*[
      _type == "shopLook" &&
      slug.current == $slug &&
      active != false
    ][0] ${shopLookProjection}`,
    { slug },
    { next: { revalidate: 10 } },
  );
}

export async function getShopLookMetadataBySlug(slug: string): Promise<Pick<ShopLook, "title" | "slug" | "description" | "seoTitle" | "seoDescription" | "heroImageUrl"> | null> {
  const record = await readShopLookRecord(slug);
  if (!record) return null;
  const look = mapShopLook(record);
  if (!look.products.length) return null;
  const {title, description, seoTitle, seoDescription, heroImageUrl} = look;
  return {title, slug: look.slug, description, seoTitle, seoDescription, heroImageUrl};
}

export async function getShopLookBySlug(slug: string): Promise<ShopLook | null> {
  const record = await readShopLookRecord(slug);
  if (!record) return null;
  const look = mapShopLook(record, await getConfiguredBulkPromotion());
  if (!look.products.length) return null;
  if (!dbk69InventoryEnabled()) return look;
  const balances = await dbk69BalancesForProducts(look.products.map(line => line.product.id));
  return {...look,products:look.products.map(line => ({
    ...line,product:withNeonCatalogBalance(line.product,balances.filter(r => r.product_id === line.product.id)),
  }))};
}

/* -------------------------------------------------------------------------- */
/* FALLBACK SHOP NAVIGATION                                                   */
/* -------------------------------------------------------------------------- */

export const fallbackShopNavigation: ShopNavigation =
  {
    categories: [
      {
        id:
          "plants-and-greenery",

        title:
          "Plants & Greenery",

        slug:
          "plants-and-greenery",

        children: [
          {
            title:
              "Artificial Plants",
            slug:
              "artificial-plants",
          },

          {
            title:
              "Artificial Trees",
            slug:
              "artificial-trees",
          },

          {
            title:
              "Hanging Plants",
            slug:
              "hanging-plants",
          },

          {
            title:
              "Pampas Grass",
            slug:
              "pampas-grass",
          },
        ],
      },

      {
        id:
          "vases-and-planters",

        title:
          "Vases & Planters",

        slug:
          "vases-and-planters",

        children: [
          {
            title:
              "Decorative Vases",
            slug:
              "decorative-vases",
          },

          {
            title:
              "Ceramic Vases",
            slug:
              "ceramic-vases",
          },

          {
            title:
              "Glass Vases",
            slug:
              "glass-vases",
          },

          {
            title:
              "Planters",
            slug:
              "planters",
          },
        ],
      },

      {
        id:
          "flowers-and-floral-decor",

        title:
          "Flowers & Floral Decor",

        slug:
          "flowers-and-floral-decor",

        children: [
          {
            title:
              "Artificial Flowers",
            slug:
              "artificial-flowers",
          },

          {
            title:
              "Flower Bunches",
            slug:
              "flower-bunches",
          },

          {
            title:
              "Flower Stems",
            slug:
              "flower-stems",
          },

          {
            title:
              "Roses",
            slug:
              "roses",
          },

          {
            title:
              "Tulips",
            slug:
              "tulips",
          },

          {
            title:
              "Floral Accessories",
            slug:
              "floral-accessories",
          },
        ],
      },

      {
        id:
          "candles-and-fragrance",

        title:
          "Candles & Fragrance",

        slug:
          "candles-and-fragrance",

        children: [
          {
            title:
              "Candles",
            slug:
              "candles",
          },

          {
            title:
              "Candle Holders",
            slug:
              "candle-holders",
          },

          {
            title:
              "Diffusers",
            slug:
              "diffusers",
          },

          {
            title:
              "Aroma Diffusers",
            slug:
              "aroma-diffusers",
          },

          {
            title:
              "Essential Oils",
            slug:
              "essential-oils",
          },
        ],
      },

      {
        id:
          "lighting",

        title:
          "Lighting",

        slug:
          "lighting",

        children: [
          {
            title:
              "Decorative Lamps",
            slug:
              "decorative-lamps",
          },

          {
            title:
              "Fairy Lights",
            slug:
              "fairy-lights",
          },

          {
            title:
              "LED Lights",
            slug:
              "led-lights",
          },

          {
            title:
              "Rattan Lights",
            slug:
              "rattan-lights",
          },
        ],
      },

      {
        id:
          "wall-decor",

        title:
          "Wall Decor",

        slug:
          "wall-decor",

        children: [
          {
            title:
              "Mirrors",
            slug:
              "mirrors",
          },

          {
            title:
              "Wall Art",
            slug:
              "wall-art",
          },

          {
            title:
              "Wall Hangings",
            slug:
              "wall-hangings",
          },

          {
            title:
              "Wall Shelves",
            slug:
              "wall-shelves",
          },
        ],
      },

      {
        id:
          "furniture-and-stands",

        title:
          "Furniture & Stands",

        slug:
          "furniture-and-stands",

        children: [
          {
            title:
              "Coffee Tables",
            slug:
              "coffee-tables",
          },

          {
            title:
              "Plant Stands",
            slug:
              "plant-stands",
          },

          {
            title:
              "Decorative Stands",
            slug:
              "decorative-stands",
          },

          {
            title:
              "Shelving",
            slug:
              "shelving",
          },
        ],
      },

      {
        id:
          "home-accessories",

        title:
          "Home Accessories",

        slug:
          "home-accessories",

        children: [
          {
            title:
              "Cushions",
            slug:
              "cushions",
          },

          {
            title:
              "Baskets",
            slug:
              "baskets",
          },

          {
            title:
              "Trays",
            slug:
              "trays",
          },

          {
            title:
              "Table Decor",
            slug:
              "table-decor",
          },
        ],
      },

      {
        id:
          "gifts-and-packaging",

        title:
          "Gifts & Packaging",

        slug:
          "gifts-and-packaging",

        children: [
          {
            title:
              "Gift Boxes",
            slug:
              "gift-boxes",
          },

          {
            title:
              "Gift Bags",
            slug:
              "gift-bags",
          },

          {
            title:
              "Gift Wrapping",
            slug:
              "gift-wrapping",
          },

          {
            title:
              "Gift Accessories",
            slug:
              "gift-accessories",
          },
        ],
      },

      {
        id:
          "bathroom-and-kitchen",

        title:
          "Bathroom & Kitchen",

        slug:
          "bathroom-and-kitchen",

        children: [
          {
            title:
              "Bathroom Accessories",
            slug:
              "bathroom-accessories",
          },

          {
            title:
              "Bathroom Sets",
            slug:
              "bathroom-sets",
          },

          {
            title:
              "Kitchen Accessories",
            slug:
              "kitchen-accessories",
          },

          {
            title:
              "Kitchen Sets",
            slug:
              "kitchen-sets",
          },
        ],
      },

      {
        id:
          "diy-and-accessories",

        title:
          "DIY & Accessories",

        slug:
          "diy-and-accessories",

        children: [
          {
            title:
              "Hooks & Hangers",
            slug:
              "hooks-and-hangers",
          },

          {
            title:
              "Adhesives",
            slug:
              "adhesives",
          },

          {
            title:
              "Craft Supplies",
            slug:
              "craft-supplies",
          },

          {
            title:
              "Batteries & Small Accessories",
            slug:
              "batteries-and-small-accessories",
          },
        ],
      },
    ],

    spaces: [
      {
        title:
          "Living Room",
        slug:
          "living-room",
      },

      {
        title:
          "Bedroom",
        slug:
          "bedroom",
      },

      {
        title:
          "Dining",
        slug:
          "dining",
      },

      {
        title:
          "Bathroom",
        slug:
          "bathroom",
      },

      {
        title:
          "Office",
        slug:
          "office",
      },

      {
        title:
          "Balcony & Outdoor",
        slug:
          "balcony-and-outdoor",
      },

      {
        title:
          "Events & Gifting",
        slug:
          "events-and-gifting",
      },
    ],

    styles: [
      {
        title:
          "Modern",
        slug:
          "modern",
      },

      {
        title:
          "Minimalist",
        slug:
          "minimalist",
      },

      {
        title:
          "Boho",
        slug:
          "boho",
      },

      {
        title:
          "Natural",
        slug:
          "natural",
      },

      {
        title:
          "Elegant",
        slug:
          "elegant",
      },

      {
        title:
          "Statement Pieces",
        slug:
          "statement-pieces",
      },
    ],

    collections: [
      {
        title:
          "New Arrivals",
        slug:
          "new-arrivals",
      },

      {
        title:
          "Best Sellers",
        slug:
          "best-sellers",
      },

      {
        title:
          "Offers",
        slug:
          "offers",
      },

      {
        title:
          "Clearance",
        slug:
          "clearance",
      },
    ],
  };

/* -------------------------------------------------------------------------- */
/* PRODUCTS                                                                   */
/* -------------------------------------------------------------------------- */

// DBK-69: catalogue continues to use Sanity for content, never for stock once Neon is authoritative.
function withNeonCatalogBalance(product: StoreProduct, rows: Dbk69Balance[], storeId?: string): StoreProduct {
  const mapped = dbk69OverlayStock({
    id:product.id,onHand:0,incoming:0,available:product.available,
    allowUnclassifiedVariantStock:product.variantAllocationManaged===true,
    variants:(product.variants || []).map(v => ({id:v.id,stockQuantity:Number(v.stockQuantity || 0)})),
  }, rows, storeId);
  const onHand = mapped.onHand;
  return {
    ...product,
    stockQuantity:onHand,
    // Public catalogue text must not advertise internal balances; POS retains its detailed label.
    stock:storeId ? (product.available === false ? 'Unavailable' : onHand > 0 ? `${onHand} in stock` : 'Out of stock')
      : product.available === false || onHand <= 0 ? 'Out of stock' : 'In stock',
    variants:(product.variants || []).map(v => ({
      ...v,stockQuantity:mapped.variants?.find(m => m.id === v.id)?.stockQuantity || 0,
    })),
  };
}

export type CatalogueReadContext = { neonBalances?: Promise<Dbk69Balance[]> };

export async function getStoreProducts(channel: "ecommerce" | "pos" = "ecommerce", storeId?: string, uncached=false, readContext?: CatalogueReadContext): Promise<
  StoreProduct[]
> {
  if (
    !process.env
      .NEXT_PUBLIC_SANITY_PROJECT_ID
  ) {
    return [];
  }

  // Published ecommerce catalogue can use the Sanity API CDN and the existing
  // 10s Next cache. POS inventory reads remain direct and uncached.
  // Checkout/payment settlement must continue to validate authoritative stock.
  const catalogueReader = uncached || channel === "pos" || process.env.DBK_PUBLIC_CATALOG_CDN === "0"
    ? serverClient
    : client;
  const records =
    await catalogueReader.fetch<
      SanityProductRecord[]
    >(
      `*[
        _type == "product" && dbk189Deleted != true &&
        defined(slug.current) &&
        defined(price) &&
        price > 0 &&
        ${channel === "pos" ? "posEnabled != false" : "ecommerceEnabled != false"}
      ]
      | order(_createdAt desc, name asc)
      ${productProjection}`,
      {},
      uncached || channel === "pos" ? { cache: "no-store" } : { next: { revalidate: 10 } },
    );

  const bulkPromotion = await getConfiguredBulkPromotion();
  const products = records.map(record => mapProduct(record, bulkPromotion));
  if (dbk69InventoryEnabled()) {
    const rows = await (readContext ? (readContext.neonBalances ??= dbk69AllBalances()) : dbk69AllBalances());
    const byProduct = new Map<string,Dbk69Balance[]>();
    for (const row of rows) {
      const prior = byProduct.get(row.product_id) || [];
      prior.push(row);
      byProduct.set(row.product_id,prior);
    }
    return products.map(product => withNeonCatalogBalance(product,byProduct.get(product.id) || [],channel==='pos' ? storeId : undefined));
  }
  if (channel !== "pos" || !storeId) return products;

  // POS must show the same location-specific inventory that checkout validates.
  // Do not use product.initialStock or company-wide variant quantities here.
  type StoreInventoryRow = { productId: string; balance?: LocationBalance | null };
  const rows = await serverClient.fetch<StoreInventoryRow[]>(
    `*[_type == "inventoryRecord" && count(locationBalances[store._ref == $storeId || storeId == $storeId]) > 0]{
      "productId": product._ref,
      "balance": locationBalances[store._ref == $storeId || storeId == $storeId][0]{onHand,variants[]{variantId,onHand}}
    }`,
    { storeId },
    { cache: "no-store" },
  );
  const balances = new Map(rows.map((row) => [row.productId, row.balance]));
  return products.map((product) => {
    const balance = balances.get(product.id);
    const onHand = locationOnHand(balance);
    return {
      ...product,
      stockQuantity: onHand,
      stock: onHand > 0 ? `${onHand} in stock` : "Out of stock",
      variants: product.variants?.map((variant) => ({
        ...variant,
        stockQuantity: locationOnHand(balance, variant.id),
      })),
    };
  });
}

async function readStoreProductRecord(slug: string): Promise<SanityProductRecord | null> {
  if (
    !process.env
      .NEXT_PUBLIC_SANITY_PROJECT_ID
  ) {
    return null;
  }

  const query = `*[
    _type == "product" && dbk189Deleted != true &&
    slug.current == $slug &&
    defined(price) &&
    price > 0 &&
    ecommerceEnabled != false
  ][0] ${productProjection}`;

  // Keep the CDN for normal traffic, but do not show a 404 for a product
  // that has reached the published Sanity API before the CDN catches up.
  const cachedRecord = await client.fetch<SanityProductRecord | null>(
    query,
    { slug },
    { next: { revalidate: 10 } },
  );
  return cachedRecord ?? await serverClient.fetch<SanityProductRecord | null>(
    query,
    { slug },
    { cache: "no-store" },
  );
}

// Metadata has no stock field. Keep live managed promotion pricing, and avoid
// fetching a second inventory snapshot or related products for SEO metadata.
export async function getStoreProductMetadataBySlug(slug: string): Promise<Pick<StoreProduct, "name" | "slug" | "description" | "price" | "heroImage"> | null> {
  const record = await readStoreProductRecord(slug);
  if (!record) return null;
  const {name, slug: productSlug, description, price, heroImage} = mapProduct(record, await getConfiguredBulkPromotion());
  return {name, slug: productSlug, description, price, heroImage};
}

export async function getStoreProductBySlug(slug: string): Promise<StoreProduct | null> {
  const record = await readStoreProductRecord(slug);
  if (!record) return null;
  const bulkPromotion = await getConfiguredBulkPromotion();
  const product = mapProduct(record, bulkPromotion);
  const pairingIds = (record.pairingIds || []).filter((id) => id && id !== record._id);
  const merchandisedSampleIds = (record.merchandisedSampleIds || []).filter((id) => id && id !== record._id);
  const requestedIds = Array.from(new Set([...pairingIds, ...merchandisedSampleIds]));

  const curated = requestedIds.length ? await client.fetch<SanityProductRecord[]>(
      `*[
        _type == "product" && dbk189Deleted != true &&
        _id in $ids &&
        defined(price) &&
        price > 0 &&
        ecommerceEnabled != false
      ] ${productProjection}`,
      { ids: requestedIds },
      { next: { revalidate: 10 } },
    ) : [];
  const enabled = dbk69InventoryEnabled();
  const rows = enabled ? await dbk69BalancesForProducts([record._id, ...curated.map(item => item._id)]) : [];
  const liveProduct = enabled ? withNeonCatalogBalance(product, rows.filter(row => row.product_id === record._id)) : product;
  if (requestedIds.length) {
    const mapped = new Map(curated.map(item => [item._id,
      enabled ? withNeonCatalogBalance(mapProduct(item, bulkPromotion),rows.filter(r=>r.product_id===item._id)) : mapProduct(item, bulkPromotion)]));
    liveProduct.pairings = pairingIds.map((id) => mapped.get(id)).filter((item): item is StoreProduct => Boolean(item));
    liveProduct.merchandisedSamples = merchandisedSampleIds.map((id) => mapped.get(id)).filter((item): item is StoreProduct => Boolean(item));
  }
  return liveProduct;
}

export async function getRelatedStoreProducts(
  product: StoreProduct,
  limit = 3,
): Promise<StoreProduct[]> {
  if (
    !process.env
      .NEXT_PUBLIC_SANITY_PROJECT_ID
  ) {
    return [];
  }

  const bulkPromotion = await getConfiguredBulkPromotion();
  const records =
    product.categoryId
      ? await client.fetch<
          SanityProductRecord[]
        >(
          `*[
            _type == "product" && dbk189Deleted != true &&
            _id != $id &&
            defined(price) &&
            price > 0 &&
            ecommerceEnabled != false &&
            primaryCategory._ref == $categoryId
          ]
          | order(name asc)
          [0...10]
          ${productProjection}`,

          {
            id:
              product.id,

            categoryId:
              product.categoryId,
          },
        )
      : [];

  if (
    records.length >=
    limit
  ) {
    const mapped = records.slice(0,limit).map(record => mapProduct(record, bulkPromotion));
    if (!dbk69InventoryEnabled()) return mapped;
    const balances = await dbk69BalancesForProducts(mapped.map(item => item.id));
    return mapped.map(item => withNeonCatalogBalance(item,balances.filter(r=>r.product_id===item.id)));
  }

  const fallback =
    await client.fetch<
      SanityProductRecord[]
    >(
      `*[
        _type == "product" && dbk189Deleted != true &&
        _id != $id &&
        defined(price) &&
        price > 0 &&
        ecommerceEnabled != false
      ]
      | order(name asc)
      [0...10]
      ${productProjection}`,

      {
        id:
          product.id,
      },
    );

  const merged = [
    ...records,
    ...fallback,
  ].filter(
    (
      item,
      index,
      all,
    ) =>
      all.findIndex(
        (other) =>
          other._id ===
          item._id,
      ) === index,
  );

  const mapped = merged.slice(0,limit).map(record => mapProduct(record, bulkPromotion));
  if (!dbk69InventoryEnabled()) return mapped;
  const balances = await dbk69BalancesForProducts(mapped.map(item => item.id));
  return mapped.map(item => withNeonCatalogBalance(item,balances.filter(r=>r.product_id===item.id)));
}

/** Sitemap contains URLs, not availability or prices. Match the old
 * published/available product and valid look selection without reaching Neon.
 */
export async function getSitemapCatalogueSlugs(): Promise<{products: string[]; looks: string[]}> {
  if (!process.env.NEXT_PUBLIC_SANITY_PROJECT_ID) return {products: [], looks: []};
  const catalogueReader = process.env.DBK_PUBLIC_CATALOG_CDN === "0" ? serverClient : client;
  const [products, records] = await Promise.all([
    catalogueReader.fetch<Array<{slug: string; available?: boolean}>>(`*[_type == "product" && dbk189Deleted != true &&
      defined(slug.current) && defined(price) && price > 0 &&
      ecommerceEnabled != false] | order(_createdAt desc, name asc){"slug":slug.current,available}`,
      {}, { next: { revalidate: 10 } }),
    readShopLookRecords(),
  ]);
  return {products: products.filter(product => product.available !== false && Boolean(product.slug)).map(product => product.slug), looks: shopLookPreviews(records).map(look => look.slug)};
}

/* -------------------------------------------------------------------------- */
/* SHOP NAVIGATION                                                            */
/* -------------------------------------------------------------------------- */

export async function getShopNavigation(): Promise<ShopNavigation> {
  if (
    !process.env
      .NEXT_PUBLIC_SANITY_PROJECT_ID
  ) {
    return fallbackShopNavigation;
  }

  try {
    // Read static shop navigation in one CDN query instead of four separate
    // requests per rendered page. Keep updates reasonably fresh without
    // coupling catalogue pages to real-time operational endpoints.
    const { categories, spaces, styles, collections } = await client.fetch<{
      categories: SanityCategoryRecord[];
      spaces: SanityReferenceLabel[];
      styles: SanityReferenceLabel[];
      collections: SanityReferenceLabel[];
    }>(`{
      "categories": *[_type == "category" && active != false && showInNavigation != false]
        | order(displayOrder asc, title asc) {
          _id, title, "slug": slug.current, description, "parentId": parent._ref,
          "imageUrl": coalesce(
            image.asset->url, categoryImage.asset->url,
            navigationImage.asset->url, heroImage.asset->url
          )
        },
      "spaces": *[_type == "shopSpace" && active != false]
        | order(displayOrder asc, title asc) {_id, title, "slug": slug.current},
      "styles": *[_type == "shopStyle" && active != false]
        | order(displayOrder asc, title asc) {_id, title, "slug": slug.current},
      "collections": *[_type == "collection" && active != false]
        | order(displayOrder asc, title asc) {_id, title, "slug": slug.current}
    }`, {}, { next: { revalidate: 120 } });

    const fallbackBySlug =
      new Map<
        string,
        ShopCategory
      >(
        fallbackShopNavigation
          .categories
          .map(
            (
              category,
            ) => [
              category.slug,
              category,
            ],
          ),
      );

    /*
     * Build all top-level categories
     * returned from Sanity.
     */
    const sanityTopLevel: ShopCategory[] =
      categories
        .filter(
          (
            category,
          ) =>
            !category.parentId &&
            Boolean(
              category.title,
            ) &&
            Boolean(
              category.slug,
            ),
        )
        .map(
          (
            category,
          ) => {
            const slug =
              category.slug!;

            const fallbackCategory =
              fallbackBySlug.get(
                slug,
              );

            /*
             * Get child categories from
             * the real Sanity taxonomy.
             */
            const sanityChildren: CatalogTag[] =
              categories
                .filter(
                  (
                    child,
                  ) =>
                    child.parentId ===
                      category._id &&
                    Boolean(
                      child.title,
                    ) &&
                    Boolean(
                      child.slug,
                    ),
                )
                .map(
                  (
                    child,
                  ) => ({
                    title:
                      child.title!,

                    slug:
                      child.slug!,

                    imageUrl:
                      child.imageUrl
                        ? optimizeSanityImageUrl(child.imageUrl, { width: 1200 })
                        : null,
                  }),
                );

            return {
              id:
                category._id,

              title:
                category.title!,

              slug,

              description:
                category.description ||
                fallbackCategory
                  ?.description,

              /*
               * This URL comes directly
               * from the Sanity asset.
               */
              imageUrl:
                category.imageUrl
                  ? optimizeSanityImageUrl(category.imageUrl, { width: 1200 })
                  : null,

              /*
               * Sanity children take
               * priority.
               *
               * If the parent does not yet
               * have real children in Sanity,
               * use the fallback children.
               */
              children:
                sanityChildren
                  .length >
                0
                  ? sanityChildren
                  : fallbackCategory
                      ?.children ||
                    [],
            };
          },
        );

    /*
     * Keep any fallback top-level categories
     * that have not yet been created in
     * Sanity.
     */
    const sanitySlugs =
      new Set(
        sanityTopLevel.map(
          (
            category,
          ) =>
            category.slug,
        ),
      );

    const missingFallbackCategories =
      fallbackShopNavigation
        .categories
        .filter(
          (
            category,
          ) =>
            !sanitySlugs.has(
              category.slug,
            ),
        );

    const finalCategories: ShopCategory[] =
      [
        ...sanityTopLevel,
        ...missingFallbackCategories,
      ];

    const parsedSpaces =
      tagsFromReferences(
        spaces,
      );

    const parsedStyles =
      tagsFromReferences(
        styles,
      );

    const parsedCollections =
      tagsFromReferences(
        collections,
      );

    return {
      categories:
        finalCategories.length >
        0
          ? finalCategories
          : fallbackShopNavigation
              .categories,

      spaces:
        parsedSpaces.length >
        0
          ? parsedSpaces
          : fallbackShopNavigation
              .spaces,

      styles:
        parsedStyles.length >
        0
          ? parsedStyles
          : fallbackShopNavigation
              .styles,

      collections:
        parsedCollections.length >
        0
          ? parsedCollections
          : fallbackShopNavigation
              .collections,
    };
  } catch (error) {
    console.error(
      "Failed to load Sanity shop navigation:",
      error,
    );

    return fallbackShopNavigation;
  }
}
