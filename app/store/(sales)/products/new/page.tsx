import { redirect } from "next/navigation";
import ProductCreatePage from "@/components/backoffice/ProductCreatePage";
import { requireStaffAccess } from "@/lib/auth/authorization";

export default async function StoreNewProductPage() {
  const { customer, role } = await requireStaffAccess("STORE", "/store/products/new");
  if (role === "ADMIN") redirect("/admin/products/new");
  if (role === "STORE") return <ProductCreatePage mode="store" />;
  if (role !== "MANAGER") redirect("/account/access-denied?reason=role");
  if (!customer.assignedStore?._id) redirect("/account/access-denied?reason=store");
  return <ProductCreatePage mode="manager" assignedStoreId={customer.assignedStore._id} />;
}
