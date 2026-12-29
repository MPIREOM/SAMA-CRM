import { Suspense } from "react";
import { setRequestLocale } from "next-intl/server";
import { isLocale } from "@/i18n/routing";
import { siteCopy, siteImage } from "@/lib/bk/site-content";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { getSiteContent, safePublicSettings } from "@/components/guest/data";
import { localizeRoom } from "@/components/guest/lib";
import { getRoomTypes } from "@/lib/bk/catalogue";
import { WhatsAppButton } from "@/components/guest/whatsapp-button";
import { OfferPopup } from "@/components/guest/offer-popup";
import { getOffers } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { currentOffers } from "@/lib/booking-engine/offers";
import { PageFade } from "@/components/guest/opening";
import { AnalyticsTracker } from "@/components/guest/analytics-tracker";

// Guest-site chrome: fixed header (transparent over a page hero), page,
// ink-dark footer. Every page inside sets its own metadata and setRequestLocale.

export default async function GuestLayout({ children, params }: { children: React.ReactNode; params: { locale: string } }) {
  const locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  // Room names only help the WhatsApp button open with the right room: no names, no harm.
  const [site, settings, roomTypes, offers] = await Promise.all([getSiteContent(), safePublicSettings(), getRoomTypes().catch(() => []), getOffers()]);
  const popups = currentOffers(offers.list, muscatToday()).filter((o) => o.popup);
  const roomNames = Object.fromEntries(roomTypes.map((rt) => [rt.slug, localizeRoom(rt, locale).name]));
  const announcement = siteCopy(site, "announcement", locale);

  return (
    <div className="flex min-h-screen flex-col" style={announcement ? ({ "--g-header": "6.6rem" } as React.CSSProperties) : undefined}>
      <SiteHeader logo={siteImage(site, "brand_mark")} announcement={announcement} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      <Suspense fallback={null}>
        <WhatsAppButton phone={settings.contact.whatsapp} rooms={roomNames} />
      </Suspense>
      {/* PREVIEW ONLY: the hosting tool's own button would sit on the popup's close button. */}
      <style>{"vercel-live-feedback{display:none!important}"}</style>
      {popups.length > 0 && <OfferPopup offers={popups} />}
      <PageFade />
      <AnalyticsTracker />
    </div>
  );
}
