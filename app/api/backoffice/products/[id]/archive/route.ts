import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { getApiStaff } from "@/lib/auth/api-authorization";
import { dbk109MaintenanceDecision, dbk109FreezeMessage } from "@/lib/db/dbk109-maintenance";
import { serverClient } from "@/sanity/lib/serverClient";

/**
 * Reversible removal from sale. Never delete registered inventory identities,
 * historical movements, payments, orders or catalogue references.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const maintenance = await dbk109MaintenanceDecision();
  if (maintenance !== "OPEN") {
    return NextResponse.json(
      { code: "DBK109_CUTOVER_FREEZE", message: dbk109FreezeMessage(maintenance) },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER"]);
  if (!staff.ok) {
    return NextResponse.json({ message: "Access denied." }, { status: staff.status });
  }

  const { id } = await context.params;
  const productId = decodeURIComponent(id);

  try {
    if (staff.role === "MANAGER") {
      const defaultStore = await serverClient.fetch<string | null>(
        `*[_type == "inventoryRecord" && product._ref == $productId][0].defaultStore._ref`,
        { productId }, { cache: "no-store" },
      );
      if (!staff.storeLocationId || defaultStore !== staff.storeLocationId) return NextResponse.json({message:"Managers can only archive products assigned to their store. Archiving removes this product from all sales channels."},{status:403});
    }
    // A newly created catalogue item can receive another revision while its
    // setup completes. Archive only the visibility fields, on a fresh revision,
    // with bounded retries; never retry a general product edit this way.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const product = await serverClient.fetch<{
        _id: string;
        _rev: string;
        available?: boolean;
        ecommerceEnabled?: boolean;
        posEnabled?: boolean;
        dbk151Pending?: string;
        dbk189Archived?: boolean;
        dbk189Deleted?: boolean;
        dbk189CreateFinished?: boolean;
      } | null>(
        `*[_type == "product" && _id == $productId][0]{_id,_rev,available,ecommerceEnabled,posEnabled,dbk151Pending,dbk189Archived,dbk189Deleted,dbk189CreateFinished}`,
        { productId },
        { cache: "no-store" },
      );
      if (!product || product.dbk189Deleted) return NextResponse.json({ message: "Product not found." }, { status: 404 });
      // Finishing an allocation restores its saved sales flags. Do not report
      // an archive as successful while that workflow could republish it.
      if (product.dbk189CreateFinished === false) return NextResponse.json({code:"DBK189_CREATE_PENDING",message:"Finish the original product creation request before archiving."},{status:409});
      if (product.dbk151Pending) return NextResponse.json({
        code: "DBK189_ALLOCATION_PENDING", message: "Finish the pending variant stock allocation before archiving this product. No stock or history was changed.",
      }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
      if (!(product.dbk189Archived === true && product.available === false && product.ecommerceEnabled === false && product.posEnabled === false)) {
        try {
          await serverClient.patch(productId)
            .ifRevisionId(product._rev)
            .set({ available: false, ecommerceEnabled: false, posEnabled: false, dbk189Archived: true })
            .commit();
        } catch (cause) {
          const status = cause && typeof cause === "object" ? (cause as { statusCode?: number; status?: number }) : null;
          if (status?.statusCode === 409 || status?.status === 409) continue;
          throw cause;
        }
      }
      // Also invalidate on an idempotent retry, in case the earlier response
      // was lost after the write but before revalidation finished.
      revalidatePath("/");
      revalidatePath("/shop");
      revalidatePath("/admin/products");
      revalidatePath("/store/products");
      revalidatePath("/admin/pos");
      revalidatePath("/store/pos");
      return NextResponse.json({ ok: true, archived: true }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ code: "DBK189_ARCHIVE_CONFLICT",
      message: "The product is still being updated by another operation. Reload and retry Archive; no stock or order history was changed by this request." },
      { status: 409, headers: { "Cache-Control": "private, no-store" } });
  } catch (cause) {
    console.error("[DBK189] Product archive failed", { productId, cause });
    return NextResponse.json(
      { message: "Unable to remove this product from sale. Please try again." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
