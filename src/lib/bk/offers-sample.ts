import { cleanOffers, offerFor, quoteWithOffer, type OfferSettings } from "@/lib/booking-engine/offers";
import { muscatToday } from "@/lib/booking-engine/dates";
import { roundingOf } from "@/lib/booking-engine/pricing";
import type { QuoteResult } from "./types";

// PREVIEW ONLY. This file is not part of the live site: a made-up offer, marked
// as a test, so the owner can see the pages before the migration is applied.

export const OFFERS_PREVIEW = process.env.VERCEL_ENV === "preview";

export const SAMPLE_OFFERS: OfferSettings = cleanOffers({
  list: [
    {
      id: "00000000-0000-4000-8000-0000000000f1",
      enabled: true,
      title_en: "TEST OFFER: two nights in February",
      title_ar: "عرض تجريبي: ليلتان في فبراير",
      text_en: "This is a test to show how an offer looks. It is not a real offer and can't be booked.",
      text_ar: "هذا عرض تجريبي لإظهار شكل العروض. ليس عرضاً حقيقياً ولا يمكن حجزه.",
      nights: 2,
      prices: { "deluxe-mountain-view": 99, "deluxe-city-view": 89, chalet: 119 },
      book_from: "2026-12-29",
      book_until: "2027-02-20",
      stay_from: "2027-02-01",
      stay_until: "2027-02-27",
      with_code: false,
      popup: true,
      popup_repeat: "visit",
    },
  ],
});

/** The live database does not know offers yet, so the price is worked out here by the same rules. */
export function withSampleOffer(q: QuoteResult): QuoteResult {
  if (!OFFERS_PREVIEW) return q;
  const hit = offerFor(SAMPLE_OFFERS, { slug: q.slug, checkIn: q.check_in, checkOut: q.check_out, subtotal: q.room_subtotal, taxes: q.taxes, bookedOn: muscatToday() });
  if (!hit) return q;
  const p = quoteWithOffer(q.nightly, q.taxes, hit, { valid: q.promo_valid, percent: q.discount_pct }, q.addons);
  const next = {
    ...q,
    offer: p.offer,
    promo_applied: p.promo_applied,
    discount: p.discount,
    addons_total: p.addons_total,
    service_charge: p.service_charge,
    tourism_fee: p.tourism_fee,
    municipality_fee: p.municipality_fee,
    vat: p.vat,
    total: p.total,
  };
  return { ...next, rounding: roundingOf(next) };
}
