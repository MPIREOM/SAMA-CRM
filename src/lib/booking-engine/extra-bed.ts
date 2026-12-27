// The extra bed: an ordinary add-on (bk_addons), charged per bed and per
// night. Every room has its own number of them, up to the row's max_quantity. While its row is on, guests choose it in the booking
// form; while it is off, the site says "on request" with the price kept in the
// booking settings. updateAddon copies the row's price there, so staff have
// one place to change it.

export const EXTRA_BED_SLUG = "extra-bed";

/** Meals and everything else priced per night belong to a room, not to the booking: each room can have its own. */
export function isPerRoom(addon: { kind: string; unit: string }): boolean {
  return addon.kind === "meal" || addon.unit === "per_night";
}

export interface ExtraBed {
  price: number;
  /** Guests can add it themselves when they book. */
  bookable: boolean;
  /** Beds one room can take. */
  max: number;
}

export function extraBedOf(activeAddons: { slug: string; price_omr: number | string; max_quantity?: number }[], settingOmr: number): ExtraBed {
  const row = activeAddons.find((a) => a.slug === EXTRA_BED_SLUG);
  return row ? { price: Number(row.price_omr), bookable: true, max: Math.max(1, Number(row.max_quantity) || 1) } : { price: settingOmr, bookable: false, max: 1 };
}
