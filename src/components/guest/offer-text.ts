import type { Locale } from "@/i18n/routing";
import { formatShortDate } from "@/lib/booking-engine/dates";
import { lastDay, type Offer } from "@/lib/booking-engine/offers";
import { addDays } from "@/lib/booking-engine/pricing";
import { formatRate, n } from "./lib";

// An offer in the guest's words, the same on the What's on page, in the popup
// and over the rooms. Client-safe.

type T = (key: string, values?: Record<string, string | number>) => string;

export interface OfferWords {
  title: string;
  text: string;
  /** "From OMR 90 for 2 nights" */
  price: string;
  /** "For stays from Sun 1 Feb to Mon 1 Mar" */
  stay: string;
  /** "Book by Fri 20 Feb" */
  until: string;
}

/** "Thu 15 Apr": inside a sentence a date goes without its comma. */
export const plainDay = (date: string, locale: Locale) => formatShortDate(date, locale).replace(/[,،]/, "");

/** `t` reads the "offers" texts, `tc` the "common" ones. */
export function offerWords(o: Offer, locale: Locale, t: T, tc: T): OfferWords {
  const ar = locale === "ar";
  const prices = Object.values(o.prices);
  const lowest = Math.min(...prices);
  const nights = tc("nights", { count: o.nights, n: n(o.nights) });
  return {
    title: ar ? o.title_ar : o.title_en,
    text: ar ? o.text_ar : o.text_en,
    price: t(prices.some((p) => p !== lowest) ? "priceFrom" : "price", { amount: formatRate(lowest), nights }),
    stay: t("stay", { from: plainDay(o.stay_from, locale), to: plainDay(addDays(o.stay_until, 1), locale) }),
    until: t("until", { date: plainDay(lastDay(o), locale) }),
  };
}
