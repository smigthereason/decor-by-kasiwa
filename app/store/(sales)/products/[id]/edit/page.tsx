import { redirect } from "next/navigation";
import ProductCreatePage from "@/components/backoffice/ProductCreatePage";
import { getApiStaff } from "@/lib/auth/api-authorization";

export default async function StoreProductEditPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await getApiStaff(["ADMIN", "STORE", "MANAGER"]);
  if (!staff.ok || (staff.role === "MANAGER" && !staff.storeLocationId)) redirect("/store/products");
  const { id } = await params;
  return <ProductCreatePage productId={decodeURIComponent(id)} mode={staff.role === "MANAGER" ? "manager" : "store"} />;
}
