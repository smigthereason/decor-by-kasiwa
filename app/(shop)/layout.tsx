import type { ReactNode } from "react";

import SiteHeader from "@/components/root/navigation/SiteHeader";
import SiteFooter from "@/components/root/navigation/SiteFooter";
import MobileBottomNav from "@/components/root/navigation/MobileBottomNav";
import WhatsAppFloatingButton from "@/components/root/navigation/WhatsAppFloatingButton";
import GoogleAnalytics from "@/components/root/analytics/GoogleAnalytics";
import RecentViewSync from "@/components/root/analytics/RecentViewSync";
import CommerceProvider from "@/components/root/commerce/CommerceProvider";
import { getFeaturedShopLookPreview, getShopNavigation } from "@/sanity/lib/catalog";

export const dynamic = "force-dynamic";

export default async function ShopLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [navigation, featuredShopLook] = await Promise.all([
    getShopNavigation(),
    getFeaturedShopLookPreview(),
  ]);

  return (
    <CommerceProvider>
      <div className="dbk-shop flex min-h-screen min-w-0 flex-col pb-[76px] lg:pb-0">
        <GoogleAnalytics />
        <RecentViewSync />
        <SiteHeader navigation={navigation} shopLookPreview={featuredShopLook ? { title: featuredShopLook.title, slug: featuredShopLook.slug, imageUrl: featuredShopLook.heroImageUrl } : undefined} />

        <main className="min-w-0 flex-1">
          {children}
        </main>

        <SiteFooter />

        <WhatsAppFloatingButton />
        <MobileBottomNav />
      </div>
    </CommerceProvider>
  );
}
