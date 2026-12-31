// Offers staff set on /offers (owner, 29 Dec 2026: "book 2 nights for
// discounted amount"). One record feeds the What's on page, the popup, the
// booking pages and the price. This is the TypeScript mirror of bk_offer_for
// and of the discount rules in bk_quote_at (migration 0030): the database
// decides what a booking costs, this shows the same figure before it is asked.
// Pure: safe in client components.

import { addDays, nightsBetween, quoteFromNightly, roundOmr, type AddonLineInput, type NightlyRate, type Quote, type TaxSettings } from "./pricing";

/** How often one visitor sees an offer's popup. */
export const POPUP_REPEATS = ["once", "week", "visit"] as const;
export type PopupRepeat = (typeof POPUP_REPEATS)[number];

export interface Offer {
  id: string;
  enabled: boolean;
  title_en: string;
  title_ar: string;
  text_en: string;
  text_ar: string;
  /** The stay it is for: exactly this many nights. */
  nights: number;
  /** The set price of the whole stay by room slug; only these rooms have the offer. It is what the guest pays, taxes and fees included (owner, 29 Dec). */
  prices: Record<string, number>;
  /** First and last day it shows and can be booked (Muscat). */
  book_from: string;
  book_until: string;
  /** First and last night of a stay it is for. */
  stay_from: string;
  stay_until: string;
  /** A promo code counts on top of it. */
  with_code: boolean;
  /** Breakfast for every night is in the price (migration 0032). */
  breakfast: boolean;
  popup: boolean;
  popup_repeat: PopupRepeat;
}

export interface OfferSettings {
  list: Offer[];
}

/** An offer as a quote and a booking carry it (bk_offer_for). */
export interface OfferHit {
  id: string;
  title_en: string;
  title_ar: string;
  nights: number;
  with_code: boolean;
  /** Breakfast is in the price: the quote then has it as a line at no charge. */
  breakfast?: boolean;
  /** Taken off the room subtotal, before taxes. */
  discount: number;
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isDate = (v: unknown): v is string => typeof v === "string" && DATE.test(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The saved offers, with anything that is not a whole offer left out: one bad record can't take the site down. */
export function cleanOffers(value: unknown): OfferSettings {
  return { list: cleanList(value) };
}

function cleanList(value: unknown): Offer[] {
  const list = value && typeof value === "object" && "list" in value ? (value as { list: unknown }).list : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((v: unknown): Offer[] => {
    if (!v || typeof v !== "object") return [];
    const o = v as Record<string, unknown>;
    const nights = Number(o.nights);
    const dates = [o.book_from, o.book_until, o.stay_from, o.stay_until];
    if (!text(o.id) || !text(o.title_en) || !dates.every(isDate) || !Number.isInteger(nights) || nights < 1) return [];
    const prices = Object.fromEntries(
      Object.entries((o.prices && typeof o.prices === "object" ? o.prices : {}) as Record<string, unknown>)
        .map(([slug, price]) => [slug, Number(price)] as const)
        .filter(([, price]) => Number.isFinite(price) && price > 0)
    );
    if (Object.keys(prices).length === 0) return [];
    return [
      {
        id: text(o.id),
        enabled: o.enabled === true,
        title_en: text(o.title_en),
        title_ar: text(o.title_ar) || text(o.title_en),
        text_en: text(o.text_en),
        text_ar: text(o.text_ar),
        nights,
        prices,
        book_from: o.book_from as string,
        book_until: o.book_until as string,
        stay_from: o.stay_from as string,
        stay_until: o.stay_until as string,
        with_code: o.with_code === true,
        breakfast: o.breakfast === true,
        popup: o.popup === true,
        popup_repeat: POPUP_REPEATS.find((r) => r === o.popup_repeat) ?? "once",
      },
    ];
  });
}

/** The last day a guest can arrive and still have the whole offer. */
export function lastArrival(o: Pick<Offer, "stay_until" | "nights">): string {
  return addDays(o.stay_until, 1 - o.nights);
}

/** The last day the offer is on the site: its last booking day, or the last useful arrival if that comes first. */
export function lastDay(o: Pick<Offer, "book_until" | "stay_until" | "nights">): string {
  const arrival = lastArrival(o);
  return arrival < o.book_until ? arrival : o.book_until;
}

/** Switched on, its day has come and there is still a stay to book with it. */
export function isCurrent(o: Offer, today: string): boolean {
  return o.enabled && today >= o.book_from && today <= lastDay(o);
}

/** What guests see today, the one that ends first on top. */
export function currentOffers(offers: Offer[], today: string): Offer[] {
  return offers.filter((o) => isCurrent(o, today)).sort((a, b) => lastDay(a).localeCompare(lastDay(b)));
}

/** The first stay that has the offer, to open the rooms with. */
export function firstStay(o: Offer, today: string): { checkin: string; checkout: string } {
  const checkin = today > o.stay_from ? today : o.stay_from;
  return { checkin, checkout: addDays(checkin, o.nights) };
}

/** A stay that has the offer: from the guest's own arrival where the offer takes it, otherwise its first days. */
export function stayWith(o: Offer, today: string, arrival: string | null): { checkin: string; checkout: string } {
  if (!arrival || arrival < today || arrival < o.stay_from || arrival > lastArrival(o)) return firstStay(o, today);
  return { checkin: arrival, checkout: addDays(arrival, o.nights) };
}

/** What one rial of room price comes to with taxes and fees. */
export function taxFactor(t: TaxSettings): number {
  const fees = (t.service_charge_enabled ? t.service_charge_pct : 0) + (t.tourism_fee_enabled ? t.tourism_fee_pct : 0) + (t.municipality_fee_enabled ? t.municipality_fee_pct : 0);
  const vat = t.vat_enabled ? t.vat_pct : 0;
  return t.vat_on_fees ? (1 + fees / 100) * (1 + vat / 100) : 1 + (fees + vat) / 100;
}

export interface OfferStay {
  slug: string;
  checkIn: string;
  checkOut: string;
  /** The room price of the stay before taxes. */
  subtotal: number;
  taxes: TaxSettings;
  /** The day the booking is made (Muscat). */
  bookedOn: string;
}

/** The offer that takes off most for this room and stay, or null. Mirror of bk_offer_for. */
export function offerFor(offers: OfferSettings, s: OfferStay): OfferHit | null {
  const factor = taxFactor(s.taxes);
  const nights = nightsBetween(s.checkIn, s.checkOut);
  let best: OfferHit | null = null;
  for (const o of offers.list) {
    if (!o.enabled || s.bookedOn < o.book_from || s.bookedOn > o.book_until) continue;
    if (s.checkIn < o.stay_from || addDays(s.checkOut, -1) > o.stay_until) continue;
    if (nights !== o.nights || !(s.slug in o.prices)) continue;
    const discount = roundOmr(s.subtotal - roundOmr(o.prices[s.slug] / factor));
    // An offer never makes a stay dearer.
    if (discount <= (best?.discount ?? 0)) continue;
    best = {
      id: o.id,
      title_en: o.title_en,
      title_ar: o.title_ar,
      nights: o.nights,
      with_code: o.with_code,
      ...(o.breakfast ? { breakfast: true } : {}),
      discount,
    };
  }
  return best;
}

export interface OfferQuote extends Quote {
  offer: OfferHit | null;
  /** The code took something off (alone, or on top of an offer that allows it). */
  promo_applied: boolean;
}

/** A stay's price with the offer and the code: together where the offer allows it, otherwise the one that takes off more. Mirror of bk_quote_at. */
export function quoteWithOffer(
  nightly: NightlyRate[],
  taxes: TaxSettings,
  hit: OfferHit | null,
  code: { valid: boolean; percent: number } = { valid: false, percent: 0 },
  addons: AddonLineInput[] = []
): OfferQuote {
  const subtotal = roundOmr(nightly.reduce((s, night) => s + night.rate, 0));
  const codeAlone = roundOmr((subtotal * code.percent) / 100);
  if (hit && (hit.with_code || !code.valid || codeAlone <= hit.discount)) {
    const applied = code.valid && hit.with_code;
    return { ...quoteFromNightly(nightly, taxes, applied ? code.percent : 0, addons, hit.discount), offer: hit, promo_applied: applied };
  }
  return { ...quoteFromNightly(nightly, taxes, code.valid ? code.percent : 0, addons), offer: null, promo_applied: code.valid };
}

/** Rooms as a guest reads them: the lowest price of the stay first, its offer counted; equal prices keep the hotel's own order. */
export function cheapestFirst<T extends { quote: Pick<Quote, "room_subtotal" | "discount"> }>(rooms: T[]): T[] {
  const price = (r: T) => roundOmr(r.quote.room_subtotal - r.quote.discount);
  return [...rooms].sort((a, b) => price(a) - price(b));
}

/** The offer saved with a booking, or null. */
export function offerOfBooking(value: unknown): OfferHit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (!text(o.id) || !text(o.title_en)) return null;
  return {
    id: text(o.id),
    title_en: text(o.title_en),
    title_ar: text(o.title_ar) || text(o.title_en),
    nights: Number(o.nights) || 1,
    with_code: o.with_code === true,
    ...(o.breakfast === true ? { breakfast: true } : {}),
    discount: Number(o.discount) || 0,
  };
}

/** What the discount line of a price is called: the offer, the code, both, or nothing in particular. */
export function discountName(offers: (OfferHit | null)[], code: string | null | undefined, locale: "en" | "ar"): string {
  const titles = Array.from(new Set(offers.flatMap((o) => (o ? [locale === "ar" ? o.title_ar : o.title_en] : []))));
  return [...titles, ...(code ? [code] : [])].join(" + ");
}
