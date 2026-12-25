// The 4WD car between the Birkat Al Mouz checkpoint and the hotel. The
// catalogue sells it as two add-ons, the drive up and the drive back down
// (bk_addons `transfer-up` / `transfer-down`), each priced per car. Guests took
// one of them for a round trip (owner, 25 Dec 2026), so everywhere a guest or
// the desk reads it, it says "one way" or "both ways": two equal drives are
// shown as one line. Stored bookings keep their two rows, one per drive, since
// they happen on different days and staff confirm each on its own.

export const TRANSFER_UP_SLUG = "transfer-up";
export const TRANSFER_DOWN_SLUG = "transfer-down";

type Locale = "en" | "ar";
export type TransferWay = "up" | "down" | "both";

export const TRANSFER_WAY_NAMES: Record<TransferWay, Record<Locale, string>> = {
  up: { en: "4WD car, one way up to the hotel", ar: "سيارة دفع رباعي، اتجاه واحد صعوداً إلى الفندق" },
  down: { en: "4WD car, one way back down", ar: "سيارة دفع رباعي، اتجاه واحد نزولاً من الفندق" },
  both: { en: "4WD car, both ways", ar: "سيارة دفع رباعي، ذهاباً وإياباً" },
};

/** What a one-way car leaves out, said wherever only one drive is booked. */
export const TRANSFER_NOT_INCLUDED: Record<"up" | "down", Record<Locale, string>> = {
  up: { en: "One way only: the drive back down isn't included.", ar: "اتجاه واحد فقط: لا يشمل النزول من الفندق." },
  down: { en: "One way only: the drive up to the hotel isn't included.", ar: "اتجاه واحد فقط: لا يشمل الصعود إلى الفندق." },
};

/** The names the catalogue was first filled with (migration 0010); neither said "one way". */
const FIRST_NAMES = new Set([
  "4WD transfer up — Birkat Al Mouz to the hotel",
  "نقل بسيارة دفع رباعي صعوداً — من بركة الموز إلى الفندق",
  "4WD transfer down — hotel to Birkat Al Mouz",
  "نقل بسيارة دفع رباعي نزولاً — من الفندق إلى بركة الموز",
]);

export function transferWay(slug: string | null | undefined): "up" | "down" | null {
  return slug === TRANSFER_UP_SLUG ? "up" : slug === TRANSFER_DOWN_SLUG ? "down" : null;
}

/** An add-on's name in one language. The first car names read as a one-way car; a name staff wrote themselves stays. */
export function addonNameOf(a: { slug?: string | null; name_en: string; name_ar?: string | null }, locale: Locale): string {
  const name = (locale === "ar" ? a.name_ar : a.name_en) || a.name_en;
  const way = transferWay(a.slug);
  return way && FIRST_NAMES.has(name) ? TRANSFER_WAY_NAMES[way][locale] : name;
}

/**
 * The list with the drive up and the drive down joined into one entry where they
 * match: the same number of cars and whatever else `alike` compares. The pair
 * stands where the first of the two stood; everything else is left alone.
 */
export function joinTransfers<T>(lines: T[], slugOf: (line: T) => string | null | undefined, alike: (up: T, down: T) => boolean, join: (up: T, down: T) => T): T[] {
  const out = [...lines];
  for (const up of lines.filter((l) => transferWay(slugOf(l)) === "up")) {
    const down = out.find((l) => transferWay(slugOf(l)) === "down" && alike(up, l));
    if (!down) continue;
    const at = Math.min(out.indexOf(up), out.indexOf(down));
    const joined = join(up, down);
    out.splice(out.indexOf(up), 1);
    out.splice(out.indexOf(down), 1);
    out.splice(at, 0, joined);
  }
  return out;
}
