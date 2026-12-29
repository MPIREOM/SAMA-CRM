import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { isLocale, type Locale } from "@/i18n/routing";
import type { BookingWithRelations } from "@/lib/bk/bookings";
import { getSettings } from "@/lib/bk/settings";
import { OFFERS_PREVIEW, SAMPLE_OFFERS } from "@/lib/bk/offers-sample";
import { muscatToday } from "@/lib/booking-engine/dates";
import { offerFor, quoteWithOffer } from "@/lib/booking-engine/offers";
import { buildConfirmation, buildContext, sampleBooking } from "@/lib/messaging/templates";
import { BookingDetails } from "@/components/guest/booking-details";
import { safePublicSettings } from "@/components/guest/data";

export const dynamic = "force-dynamic";

// PREVIEW ONLY: a made-up booking with the test offer, as the guest's booking page and email show it.
export default async function OffersTestPage({ params }: { params: { locale: string } }) {
  if (!OFFERS_PREVIEW) notFound();
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [publicSettings, settings] = await Promise.all([safePublicSettings(), getSettings()]);
  const nightly = [
    { date: "2027-02-09", rate: 55 },
    { date: "2027-02-10", rate: 55 },
  ];
  const hit = offerFor(SAMPLE_OFFERS, { slug: "deluxe-mountain-view", checkIn: "2027-02-09", checkOut: "2027-02-11", subtotal: 110, taxes: settings.taxes, bookedOn: muscatToday() });
  const q = quoteWithOffer(nightly, settings.taxes, hit);
  const booking = {
    ...sampleBooking(locale),
    ref: "SAMA-TEST",
    check_in: "2027-02-09",
    check_out: "2027-02-11",
    nightly_rates: nightly,
    offer: hit,
    room_subtotal_omr: q.room_subtotal,
    discount_omr: q.discount,
    addons_omr: 0,
    addons: [],
    service_charge_omr: q.service_charge,
    tourism_fee_omr: q.tourism_fee,
    municipality_fee_omr: q.municipality_fee,
    vat_omr: q.vat,
    total_omr: q.total,
  } as unknown as BookingWithRelations;
  const email = buildConfirmation(buildContext(booking, settings, locale), locale).email;
  return (
    <section className="g-container space-y-12 pb-20 pt-32">
      <BookingDetails booking={booking} settings={publicSettings} locale={locale} />
      <iframe title="Email" srcDoc={email?.html ?? ""} className="h-[1700px] w-full border border-ink-line" />
    </section>
  );
}
