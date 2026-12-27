// The extra bed: an ordinary add-on (bk_addons), charged per room and per
// night like a meal. While its row is on, guests choose it in the booking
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
}

export function extraBedOf(activeAddons: { slug: string; price_omr: number | string }[], settingOmr: number): ExtraBed {
  const row = activeAddons.find((a) => a.slug === EXTRA_BED_SLUG);
  return row ? { price: Number(row.price_omr), bookable: true } : { price: settingOmr, bookable: false };
}
