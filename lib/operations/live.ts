import { dbk65OnlineReadsEnabled, dbk65ListOnlineOrders, dbk65ListOnlineShipments } from "@/lib/db/dbk65-online-fulfilment";
import "server-only";
import { dbk69AllBalances, dbk69InventoryEnabled } from "@/lib/db/dbk69-inventory-neon";
import { dbk69OverlayStock, type Dbk69Balance } from "@/lib/db/dbk69-inventory-core";

import { effectiveOnHand, type StockVariant } from "@/lib/inventory/stock";
import { allocatedOnHand, findLocationBalance, locationIncoming, locationOnHand, type LocationBalance } from "@/lib/inventory/location-stock";
import { serverClient } from "@/sanity/lib/serverClient";
import { getMainStore, isLegacyStoreName, storeOrderPredicate } from "@/lib/stores/main-store";

import { adminMetrics, storeMetrics } from "./selectors";
import { dbk148DashboardOrders } from "./dbk148-dashboard-core";
import { dbk148ReadPaidOrders } from "./dbk148-dashboard-neon";
import { dbk75NeonReportsRequested } from "@/lib/pos/dbk75-neon-report";
import type {
  ActivityEvent,
  Customer,
  InventoryItem,
  OperationsSnapshot,
  Order,
  RestockRequest,
  Shipment,
  OperationsView,
} from "./types";

type RawProduct = {
  _id: string;
  slug?: string;
  sku?: string;
  name?: string;
  price?: number;
  initialStock?: number;
  dbk151Pending?:string; dbk151VariantAllocated?:boolean; dbk189Archived?:boolean;
  available?: boolean;
  bestSeller?: boolean;
  ecommerceEnabled?: boolean;
  posEnabled?: boolean;
  procurementCost?: number;
  shortDescription?: string;
  description?: string;
  category?: string;
  colours?: string[];
  image?: string;
  variants?: StockVariant[];
  inventory?: {
    location?: string;
    reserved?: number;
    incoming?: number;
    reorderPoint?: number;
    unitCost?: number;
    locationBalances?: LocationBalance[];
  } | null;
};

type RawCustomer = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  image?: string | null;
  googleId?: string | null;
  role?: "CUSTOMER" | "STORE_STAFF" | "PRODUCTION_STAFF" | "PACKAGING_STAFF" | "DELIVERY_STAFF" | "MANAGER" | "STORE" | "ADMIN";
  status?: "ACTIVE" | "SUSPENDED";
  source?: "GOOGLE" | "EMAIL_PASSWORD" | "GUEST_CHECKOUT" | "ADMIN" | "POS";
  address1?: string;
  address2?: string;
  city?: string;
  region?: string;
  country?: string;
  firstPurchaseAt?: string;
  lastPurchaseAt?: string;
  createdAt?: string;
  lastLoginAt?: string;
};

function safeString(value: unknown, fallback = "—") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export async function getLiveProducts(storeLocationId?: string): Promise<InventoryItem[]> {
  const rows = await serverClient.fetch<RawProduct[]>(
    `*[_type == "product" && defined(slug.current) && dbk189Deleted != true] | order(name asc) {
      _id,
      name,
      sku,
      price,
      initialStock,
      dbk151Pending,dbk151VariantAllocated,dbk189Archived,
      available,
      bestSeller,
      ecommerceEnabled,
      posEnabled,
      procurementCost,
      shortDescription,
      description,
      "slug": slug.current,
      "category": primaryCategory->title,
      colours,
      "image": heroImage.asset->url,
      variants,
      "inventory": *[_type == "inventoryRecord" && product._ref == ^._id][0]{
        location,
        reserved,
        incoming,
        reorderPoint,
        unitCost,
        "locationBalances": locationBalances[]{
          _key,
          store,
          "storeId": coalesce(store._ref, storeId),
          "storeName": coalesce(store->name, storeName),
          "storeCode": coalesce(store->code, storeCode),
          onHand,
          incoming,
          variants[]{_key,variantId,variantLabel,onHand,incoming}
        }
      }
    }`,
    {},
    { cache: "no-store" },
  );

  const neonRows = dbk69InventoryEnabled() ? await dbk69AllBalances() : null;
  const byProduct = new Map<string, Dbk69Balance[]>();
  if (neonRows) for (const row of neonRows) {
    const existing = byProduct.get(row.product_id) || [];
    existing.push(row);
    byProduct.set(row.product_id, existing);
  }
  return rows.map((row) => {
    const companyOnHand = effectiveOnHand(row.initialStock, row.variants);
    const balances = row.inventory?.locationBalances || [];
    const scopedBalance = storeLocationId ? findLocationBalance(balances, storeLocationId) : undefined;
    const scopedVariants = (row.variants || []).filter(v => (v as StockVariant & {retired?:boolean}).retired !== true).map((variant, index) => ({
      id: variant._key || `${row._id}-variant-${index}`,
      title: variant.title,
      colour: variant.colour,
      size: variant.size,
      sku: variant.sku,
      stockQuantity: storeLocationId
        ? locationOnHand(scopedBalance, variant._key)
        : Math.max(0, Number(variant.stockQuantity || 0)),
    }));

    const mapped: InventoryItem = {
      allowUnclassifiedVariantStock:Boolean(row.dbk151Pending || row.dbk151VariantAllocated),
      id: row._id,
      productId: row._id,
      slug: row.slug,
      sku: safeString(row.sku, "NO-SKU"),
      name: safeString(row.name, "Untitled product"),
      category: safeString(row.category, "Uncategorised"),
      finish: row.colours?.[0] || "",
      location: storeLocationId ? scopedBalance?.storeName || "Assigned store" : row.inventory?.location || "Company stock",
      onHand: storeLocationId ? locationOnHand(scopedBalance) : companyOnHand,
      companyOnHand,
      unallocatedOnHand: Math.max(0, companyOnHand - allocatedOnHand(balances)),
      locationBalances: balances.map((balance) => ({
        storeId: balance.store?._ref || balance.storeId || "",
        storeName: balance.storeName || "Store",
        storeCode: balance.storeCode,
        onHand: Math.max(0, Number(balance.onHand || 0)),
        incoming: Math.max(0, Number(balance.incoming || 0)),
        variants: (balance.variants || []).map((variant) => ({
          variantId: variant.variantId || "",
          variantLabel: variant.variantLabel,
          onHand: Math.max(0, Number(variant.onHand || 0)),
          incoming: Math.max(0, Number(variant.incoming || 0)),
        })),
      })).filter((balance) => Boolean(balance.storeId)),
      reserved: row.inventory?.reserved || 0,
      incoming: storeLocationId ? locationIncoming(scopedBalance) : row.inventory?.incoming || 0,
      reorderPoint: row.inventory?.reorderPoint ?? 5,
      unitCost: row.inventory?.unitCost ?? row.procurementCost ?? 0,
      retailPrice: typeof row.price === "number" ? row.price : 0,
      image: row.image || undefined,
      shortDescription: row.shortDescription || undefined,
      description: row.description || undefined,
      available: row.available !== false,
      archived: row.dbk189Archived === true,
      draft: row.dbk189Archived !== true && row.ecommerceEnabled === false && row.posEnabled === false && row.available === false,
      bestSeller: row.bestSeller === true,
      ecommerceEnabled: row.ecommerceEnabled !== false,
      posEnabled: row.posEnabled !== false,
      variants: scopedVariants,
    };
    return neonRows ? dbk69OverlayStock(mapped, byProduct.get(row._id) || [], storeLocationId) : mapped;
  });
}

export async function getLiveOrders(storeLocationId?: string): Promise<Order[]> {
  const main = await getMainStore();
  const rows = await serverClient.fetch<Order[]>(
    `*[_type == "commerceOrder" && ${storeOrderPredicate}] | order(createdAt desc) {
      "id": _id,
      orderNumber,
      "customerId": coalesce(customer._ref, ""),
      customerName,
      customerEmail,
      customerPhone,
      deliveryLocation,
      customerNote,
      createdAt,
      updatedAt,
      status,
      paymentStatus,
      subtotal,
      deliveryFee,
      total,
      assignedStore,
      "storeLocationId": storeLocation._ref,
      "storeLocationName": coalesce(storeLocation->name, assignedStore, ""),
      "storeLocationCode": coalesce(storeLocation->code, ""),
      paymentReference,
      paymentProvider,
      providerReceiptNumber,
      discountAmount,
      amountPaid,
      balanceDue,
      overpaidAmount,
      cashTendered,
      cashChangeDue,
      refundedAmount,
      receiptNumber,
      salesChannel,
      fulfilmentType,
      fulfilmentStages,
      currentFulfilmentStage,
      assignedFulfilmentStaffName,
      soldByName,
      soldByRole,
      soldAt,
      paymentChannel,
      dispatchedAt,
      dispatchedByName,
      deliveredAt,
      deliveredByName,
      "lineItems": lineItems[]{
        "id": coalesce(_key, product._ref),
        "productId": coalesce(product._ref, productId),
        name,
        category,
        finish,
        size,
        variantId,
        quantity,
        unitPrice,
        "image": product->heroImage.asset->url
      }
    }`,
    { storeId: storeLocationId || null, mainStoreId: main?.id || null },
    { cache: "no-store" },
  );

  const legacyOrders = rows.map((row) => ({
    ...row,
    ...(main && (row.salesChannel === "ONLINE" || !row.salesChannel) && !row.storeLocationId && isLegacyStoreName(row.storeLocationName)
      ? { storeLocationId: main.id, storeLocationName: main.name, storeLocationCode: main.code, assignedStore: main.name } : {}),
    orderNumber: safeString(row.orderNumber, row.id),
    customerName: safeString(row.customerName, "Customer"),
    customerEmail: safeString(row.customerEmail, ""),
    customerPhone: safeString(row.customerPhone, ""),
    deliveryLocation: safeString(row.deliveryLocation, "Not supplied"),
    createdAt: row.createdAt || new Date(0).toISOString(),
    status: row.status || "pending",
    paymentStatus: row.paymentStatus || "pending",
    subtotal: Number(row.subtotal || 0),
    deliveryFee: Number(row.deliveryFee || 0),
    discountAmount: Number(row.discountAmount || 0),
    total: Number(row.total || 0),
    amountPaid: Number(row.amountPaid ?? (row.paymentStatus === "paid" ? row.total : 0)),
    balanceDue: Number(row.balanceDue ?? (row.paymentStatus === "paid" ? 0 : row.total) ?? 0),
    overpaidAmount: Number(row.overpaidAmount || 0),
    cashTendered: Number(row.cashTendered || 0),
    cashChangeDue: Number(row.cashChangeDue || 0),
    refundedAmount: Number(row.refundedAmount || 0),
    lineItems: Array.isArray(row.lineItems) ? row.lineItems : [],
  }));
  if (!dbk65OnlineReadsEnabled()) return legacyOrders;
  // Fail closed rather than silently hide new Neon orders when the read path is enabled.
  const neonOrders = await dbk65ListOnlineOrders(storeLocationId);
  return [...legacyOrders, ...neonOrders].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}

export async function getLiveShipments(storeLocationId?: string): Promise<Shipment[]> {
  const main = await getMainStore();
  const rows = await serverClient.fetch<Array<Shipment & { isLegacyOnline?: boolean }>>(
    `*[_type == "shipment" && (!defined($storeId) || coalesce(storeLocation._ref, order->storeLocation._ref) == $storeId || ($storeId == $mainStoreId && !defined(storeLocation._ref) && defined(order._ref) && coalesce(order->salesChannel,"ONLINE") == "ONLINE" && !defined(order->storeLocation._ref) && (!defined(order->assignedStore) || order->assignedStore in ["", "Company / online", "Company-wide", "Online"])))] | order(updatedAt desc) {
      "id": _id,
      shipmentNumber,
      "orderId": order._ref,
      orderNumber,
      customerName,
      destination,
      "storeLocationId": coalesce(storeLocation._ref, order->storeLocation._ref),
      "storeLocationName": coalesce(storeLocation->name, order->storeLocation->name, order->assignedStore, ""),
      "storeLocationCode": coalesce(storeLocation->code, order->storeLocation->code, ""),
      "isLegacyOnline": !defined(storeLocation._ref) && defined(order._ref) && coalesce(order->salesChannel,"ONLINE") == "ONLINE" && !defined(order->storeLocation._ref) && (!defined(order->assignedStore) || order->assignedStore in ["", "Company / online", "Company-wide", "Online"]),
      carrier,
      trackingNumber,
      createdAt,
      updatedAt,
      status,
      itemCount,
      totalUnits,
      notes,
      dispatchedAt,
      dispatchedByName,
      deliveredAt,
      deliveredByName,
      deliveryConfirmationNote
    }`,
    { storeId: storeLocationId || null, mainStoreId: main?.id || null },
    { cache: "no-store" },
  );

  const legacyShipments = rows.map((row) => ({
    ...row,
    ...(main && row.isLegacyOnline && !row.storeLocationId && isLegacyStoreName(row.storeLocationName)
      ? { storeLocationId: main.id, storeLocationName: main.name, storeLocationCode: main.code } : {}),
    shipmentNumber: safeString(row.shipmentNumber, row.id),
    orderNumber: safeString(row.orderNumber, "—"),
    customerName: safeString(row.customerName, "Customer"),
    destination: safeString(row.destination, "Not supplied"),
    createdAt: row.createdAt || new Date(0).toISOString(),
    updatedAt: row.updatedAt || row.createdAt || new Date(0).toISOString(),
    status: row.status || "awaiting_store",
    itemCount: Number(row.itemCount || 0),
    totalUnits: Number(row.totalUnits || 0),
  }));
  if (!dbk65OnlineReadsEnabled()) return legacyShipments;
  const neonShipments = await dbk65ListOnlineShipments(storeLocationId);
  return [...legacyShipments,...neonShipments].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}

export async function getLiveRestockRequests(): Promise<RestockRequest[]> {
  const rows = await serverClient.fetch<RestockRequest[]>(
    `*[_type == "restockRequest"] | order(createdAt desc) {
      "id": _id,
      "productId": product._ref,
      productName,
      sku,
      "requestedById": requestedBy._ref,
      requestedByName,
      reason,
      note,
      status,
      createdAt,
      updatedAt,
      resolvedAt,
      resolvedByName
    }`,
    {},
    { cache: "no-store" },
  );

  return rows.map((row) => ({
    ...row,
    productName: safeString(row.productName, "Product"),
    sku: safeString(row.sku, "NO-SKU"),
    requestedByName: safeString(row.requestedByName, "Sales staff"),
    reason: row.reason || "needs_restock",
    status: row.status || "open",
    createdAt: row.createdAt || new Date(0).toISOString(),
    updatedAt: row.updatedAt || row.createdAt || new Date(0).toISOString(),
  }));
}

export async function getLiveCustomers(orders?: Order[]): Promise<Customer[]> {
  const [rows, liveOrders] = await Promise.all([
    serverClient.fetch<RawCustomer[]>(
      `*[_type == "customerUser"] | order(coalesce(lastPurchaseAt, lastLoginAt, createdAt) desc) {
        _id,
        name,
        email,
        phone,
        image,
        googleId,
        role,
        status,
        source,
        address1,
        address2,
        city,
        region,
        country,
        firstPurchaseAt,
        lastPurchaseAt,
        createdAt,
        lastLoginAt
      }`,
      {},
      { cache: "no-store" },
    ),
    orders ? Promise.resolve(orders) : getLiveOrders(),
  ]);

  return rows.map((row) => {
    const email = (row.email || "").toLowerCase();
    const phone = (row.phone || "").replace(/\D/g, "");
    const customerOrders = liveOrders.filter((order) => {
      if (order.customerId && order.customerId === row._id) return true;
      if (email && order.customerEmail.toLowerCase() === email) return true;
      const orderPhone = (order.customerPhone || "").replace(/\D/g, "");
      return Boolean(phone && orderPhone && phone === orderPhone);
    });
    const latestOrder = customerOrders[0];

    const profileLocation = [row.address1, row.city, row.region, row.country]
      .filter(Boolean)
      .join(", ");

    return {
      id: row._id,
      name: safeString(row.name, "Customer"),
      email: row.email || "",
      phone: row.phone || latestOrder?.customerPhone || "—",
      location: profileLocation || latestOrder?.deliveryLocation || "—",
      address1: row.address1,
      address2: row.address2,
      city: row.city,
      region: row.region,
      country: row.country,
      orders: customerOrders.length,
      lifetimeValue: customerOrders
        .filter((order) => order.paymentStatus === "paid" || order.paymentStatus === "partially_paid" || order.paymentStatus === "refunded")
        .reduce((sum, order) => sum + Math.max(0, Number(order.amountPaid || 0) - Number(order.refundedAmount || 0)), 0),
      lastOrderAt:
        latestOrder?.createdAt ||
        row.lastPurchaseAt ||
        row.lastLoginAt ||
        row.createdAt ||
        "",
      role: row.role,
      status: row.status,
      source: row.source,
      authenticated: Boolean(row.googleId),
      image: row.image,
    };
  });
}

function buildActivity({
  orders,
  shipments,
  customers,
}: {
  orders: Order[];
  shipments: Shipment[];
  customers: Customer[];
}): ActivityEvent[] {
  const events: ActivityEvent[] = [
    ...orders.slice(0, 6).map((order) => ({
      id: `order-${order.id}`,
      timestamp: order.soldAt || order.updatedAt || order.createdAt,
      actor: order.soldByName || order.dispatchedByName || order.deliveredByName || "Customer",
      action:
        order.salesChannel === "POS"
          ? `POS ${order.paymentChannel === "cash" ? "cash" : order.paymentChannel === "mobile_money" ? "M-PESA" : "Paystack"} sale`
          : order.status === "delivered"
            ? "Order delivered"
            : order.status === "dispatched"
              ? "Order dispatched"
              : order.paymentStatus === "paid"
                ? "Paid order"
                : "Order created",
      detail: `${order.orderNumber} · ${order.customerName}`,
      type: "order" as const,
    })),
    ...shipments.slice(0, 6).map((shipment) => ({
      id: `shipment-${shipment.id}`,
      timestamp: shipment.updatedAt,
      actor: shipment.deliveredByName || shipment.dispatchedByName || "Operations",
      action: `Shipment ${shipment.status.replaceAll("_", " ")}`,
      detail: `${shipment.shipmentNumber} · ${shipment.customerName}`,
      type: "shipment" as const,
    })),
    ...customers.slice(0, 4).map((customer) => ({
      id: `customer-${customer.id}`,
      timestamp: customer.lastOrderAt,
      actor: "Customer",
      action: "Customer activity",
      detail: `${customer.name} · ${customer.email}`,
      type: "customer" as const,
    })),
  ];

  return events
    .filter((event) => Boolean(event.timestamp))
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    )
    .slice(0, 10);
}

/** Only fetch the collections actually used by a screen. */
export async function getLiveOperationsSnapshot(
  storeLocationId?: string,
  view: Exclude<OperationsView, "dashboard"> = "all",
): Promise<OperationsSnapshot> {
  const all = view === "all";
  const needsProducts = all || ["products", "catalog", "analytics", "store", "restock"].includes(view);
  const needsOrders = all || ["orders", "customers", "customer-detail", "analytics", "store"].includes(view);
  const needsShipments = all || ["shipments", "store"].includes(view);
  const needsRestock = all || ["catalog", "store", "restock"].includes(view);
  const needsCustomers = all || view === "customers" || view === "customer-detail";

  const [products, queriedOrders, shipments, restockRequests] = await Promise.all([
    needsProducts ? getLiveProducts(storeLocationId) : Promise.resolve([]),
    needsOrders ? getLiveOrders(storeLocationId) : Promise.resolve([]),
    needsShipments ? getLiveShipments(storeLocationId) : Promise.resolve([]),
    needsRestock ? getLiveRestockRequests() : Promise.resolve([]),
  ]);
  const customers = needsCustomers ? await getLiveCustomers(queriedOrders) : [];
  // The directory needs order-based customer metrics, but not the full orders
  // payload. Customer detail retains orders for its on-page history.
  const orders = view === "customers" ? [] : queriedOrders;
  const activity = all ? buildActivity({ orders, shipments, customers }) : [];

  return {
    admin: adminMetrics({ orders, shipments, inventory: products }),
    store: storeMetrics({ shipments, inventory: products }),
    products, customers, orders, shipments, restockRequests, activity,
    source: "sanity-live",
  };
}

/** A single lightweight GROQ round-trip for Admin's landing dashboard.
 * Metrics are calculated from all matching records, not from a paginated subset.
 * Only five recent orders, three shipments and four activity customers are sent
 * to the browser. The main order/customer directories remain fully functional
 * via their own view-specific requests. */
export async function getAdminDashboardSnapshot(): Promise<OperationsSnapshot> {
  type StockRow = {
    _id: string;
    available?: boolean;
    initialStock?: number;
    variants?: Array<{ stockQuantity?: number }>;
    inventory?: { reserved?: number; reorderPoint?: number } | null;
  };
  type RecentOrder = Pick<Order, "id" | "orderNumber" | "customerName" | "createdAt" | "status" | "paymentStatus" | "total"> & Partial<Order>;
  type RecentShipment = Partial<Shipment> & { id: string; status: Shipment["status"] };
  type RecentCustomer = { _id: string; name?: string; email?: string; lastOrderAt?: string };
  type DashboardQuery = {
    paidOrders: RecentOrder[];
    stores: Array<{ id: string; name: string }>;
    fulfilmentQueue: number;
    stock: StockRow[];
    recentShipments: RecentShipment[];
    recentCustomers: RecentCustomer[];
  };

  const result = await serverClient.fetch<DashboardQuery>(`{
    "stores": *[_type == "storeLocation"]{"id":_id,name},
    "fulfilmentQueue": count(*[_type == "shipment" && status != "delivered"]),
    "stock": *[_type == "product" && defined(slug.current)]{
      _id,available, initialStock, "variants": variants[]{ _key,stockQuantity },
      "inventory": *[_type == "inventoryRecord" && product._ref == ^._id][0]{ reserved, reorderPoint }
    },
    "paidOrders": *[_type == "commerceOrder" && paymentStatus == "paid"]{
      "id": _id, orderNumber, customerName, createdAt, updatedAt, soldAt, status,
      paymentStatus, subtotal, discountAmount, total, deliveryFee, salesChannel, paymentChannel, paymentReference, soldByName,
      soldByRole, "storeLocationName": coalesce(storeLocation->name, assignedStore, ""),
      "storeLocationId": storeLocation._ref, dispatchedByName, deliveredByName
    },
    "recentShipments": *[_type == "shipment"] | order(updatedAt desc)[0...6]{
      "id": _id, shipmentNumber, orderNumber, customerName, destination, createdAt,
      updatedAt, status, dispatchedByName, deliveredByName
    },
    "recentCustomers": *[_type == "customerUser"] | order(coalesce(lastPurchaseAt, lastLoginAt, createdAt) desc)[0...4]{
      _id, name, email, "lastOrderAt": coalesce(lastPurchaseAt, lastLoginAt, createdAt)
    }
  }`, {}, { cache: "no-store" });

  const hybrid = dbk75NeonReportsRequested();
  const neonPaid = hybrid ? await dbk148ReadPaidOrders(new Map((result.stores || []).map(store => [store.id, store.name]))) : [];
  const dashboardNeonBalances = dbk69InventoryEnabled() ? await dbk69AllBalances() : null;
  const dashboardByProduct = new Map<string,number>();
  if (dashboardNeonBalances) for (const row of dashboardNeonBalances) {
    if (row.variant_id === '__UNALLOCATED_VARIANT__') continue;
    const qty=Number(row.on_hand);
    if (!Number.isSafeInteger(qty) || qty < 0) throw new Error('Invalid Neon dashboard inventory balance');
    dashboardByProduct.set(row.product_id,(dashboardByProduct.get(row.product_id) || 0)+qty);
  }
  const lowStock = (result.stock || []).filter((item) => {
    if (dashboardNeonBalances && !dashboardNeonBalances.some(row => row.product_id === item._id)) {
      throw new Error('Dashboard product missing from Neon inventory seed');
    }
    const onHand = dashboardNeonBalances ? dashboardByProduct.get(item._id) || 0 : effectiveOnHand(item.initialStock, item.variants);
    const available = Math.max(0, onHand - Number(item.inventory?.reserved || 0));
    const reorderPoint = item.inventory?.reorderPoint ?? 5;
    return item.available === false || available <= reorderPoint;
  }).length;

  const main = await getMainStore();
  const legacyPaid: Order[] = (result.paidOrders || []).map((row) => ({
    ...row,
    ...(main && (row.salesChannel === "ONLINE" || !row.salesChannel) && !row.storeLocationId && isLegacyStoreName(row.storeLocationName)
      ? { storeLocationId: main.id, storeLocationName: main.name, storeLocationCode: main.code, assignedStore: main.name } : {}),
    id: row.id,
    orderNumber: safeString(row.orderNumber, row.id),
    customerId: "", customerName: safeString(row.customerName, "Customer"),
    customerEmail: "", customerPhone: "", deliveryLocation: "",
    createdAt: row.createdAt || new Date(0).toISOString(),
    status: row.status || "pending", paymentStatus: row.paymentStatus || "pending",
    subtotal: Number(row.subtotal || 0), discountAmount: Number(row.discountAmount || 0), deliveryFee: Number(row.deliveryFee || 0), total: Number(row.total || 0),
    lineItems: [],
  }));
  const dashboard = dbk148DashboardOrders(legacyPaid, neonPaid);
  const orders = dashboard.recent;
  const shipments: Shipment[] = (result.recentShipments || []).map((row) => ({
    ...row,
    id: row.id, shipmentNumber: safeString(row.shipmentNumber, row.id),
    orderId: "", orderNumber: safeString(row.orderNumber),
    customerName: safeString(row.customerName, "Customer"),
    destination: safeString(row.destination, "Not supplied"),
    createdAt: row.createdAt || new Date(0).toISOString(),
    updatedAt: row.updatedAt || row.createdAt || new Date(0).toISOString(),
    status: row.status || "awaiting_store", itemCount: 0, totalUnits: 0,
  }));
  const customers: Customer[] = (result.recentCustomers || []).map((row) => ({
    id: row._id, name: safeString(row.name, "Customer"),
    email: row.email || "", phone: "", location: "", orders: 0,
    lifetimeValue: 0, lastOrderAt: row.lastOrderAt || "",
  }));

  return {
    admin: { revenue: dashboard.revenue, openOrders: dashboard.openOrders, fulfilmentQueue: result.fulfilmentQueue || 0, lowStock },
    store: { awaitingReceipt: 0, beingPicked: 0, readyToDispatch: 0, lowStock },
    products: [], customers: [], orders: orders.slice(0, 5), shipments: shipments.slice(0, 3),
    restockRequests: [], activity: buildActivity({ orders, shipments, customers }),
    source: hybrid ? "hybrid-live" : "sanity-live",
  };
}
