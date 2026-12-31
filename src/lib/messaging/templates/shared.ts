// Helpers shared by the three template builders.
import { asBedType, bedLabel } from "@/lib/booking-engine/beds";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { formatOmr, nightsBetween, roundOmr } from "@/lib/booking-engine/pricing";
import { countedRooms, groupRef, roomsOf } from "@/lib/booking-engine/groups";
import { EXTRA_BED_SLUG } from "@/lib/booking-engine/extra-bed";
import { TRANSFER_DOWN_SLUG, TRANSFER_NOT_INCLUDED, TRANSFER_UP_SLUG, TRANSFER_WAY_NAMES, addonNameOf, joinTransfers } from "@/lib/booking-engine/transfers";
import type { BookingAddonWithAddon, BookingWithRelations } from "@/lib/bk/bookings";
import type { Locale, TemplateContext } from "../types";
import type { Block } from "./email-shell";
import { cleanParam } from "./whatsapp-bodies";

export { TRANSFER_DOWN_SLUG, TRANSFER_UP_SLUG };

export type Bilingual = { en: string; ar: string };

export function pick(locale: Locale, s: Bilingual): string {
  return s[locale];
}

export function guestName(ctx: TemplateContext): string {
  return cleanParam(ctx.booking.guest_name) || pick(ctxLocale(ctx), { en: "Guest", ar: "ضيفنا الكريم" });
}

const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "eng", "prof", "sir", "sheikh", "shaikh", "sheikha", "sayyid", "sayyida", "السيد", "السيدة", "الشيخ", "الشيخة", "الدكتور", "الدكتورة", "المهندس", "المهندسة", "الأستاذ", "الأستاذة", "الفاضل", "الفاضلة", "دكتور", "دكتورة", "مهندس", "مهندسة"]);
/** First words that are only half a name: "Abdul Rahman", "أبو أحمد". */
const NAME_PREFIXES = new Set(["abd", "abdul", "abdel", "abdal", "abu", "abo", "um", "umm", "bin", "bint", "al", "el", "عبد", "أبو", "ابو", "أم", "ام", "بن", "بنت", "آل"]);

/** The guest's first name for a greeting; the full name whenever the first word could not stand alone. */
export function firstName(ctx: TemplateContext): string {
  const full = guestName(ctx);
  const [first, second] = full.split(" ");
  const key = first.toLowerCase().replace(/[.,]/g, "");
  if (!second || Array.from(key).length <= 2 || TITLES.has(key) || NAME_PREFIXES.has(key)) return full;
  return first;
}

/** The booking's own language (used only as a fallback for defaults). */
function ctxLocale(ctx: TemplateContext): Locale {
  return ctx.booking.preferred_lang === "ar" ? "ar" : "en";
}

/** The rooms this message is about: one, or every room still booked of a booking of several. */
export function messageRooms(ctx: TemplateContext): BookingWithRelations[] {
  return countedRooms(ctx.booking);
}

/** Booked together with other rooms, whether or not those are still booked. */
export function isGroup(ctx: TemplateContext): boolean {
  return roomsOf(ctx.booking).length > 1;
}

/** "3 rooms" / "3 غرف". */
export function roomsLabel(count: number, locale: Locale): string {
  if (locale === "en") return `${count} ${count === 1 ? "room" : "rooms"}`;
  return count === 1 ? "غرفة واحدة" : count === 2 ? "غرفتان" : `${count} ${count <= 10 ? "غرف" : "غرفة"}`;
}

/** The room's name, or how many rooms the booking has. */
export function roomName(ctx: TemplateContext, locale: Locale): string {
  const rooms = messageRooms(ctx);
  return rooms.length > 1 ? roomsLabel(rooms.length, locale) : typeName(rooms[0], locale);
}

/** The name of this one room's type. */
export function typeName(booking: Pick<BookingWithRelations, "room_type">, locale: Locale): string {
  const rt = booking.room_type;
  if (!rt) return pick(locale, { en: "Room", ar: "غرفة" });
  return cleanParam(locale === "ar" ? rt.name_ar || rt.name_en : rt.name_en || rt.name_ar);
}

/** The bed layout the guest chose (twin / king), localised; null when the type has one fixed layout. */
export function bedChoice(ctx: TemplateContext, locale: Locale): string | null {
  return bedOf(ctx.booking, locale);
}

export function bedOf(booking: Pick<BookingWithRelations, "bed_preference">, locale: Locale): string | null {
  const bed = asBedType(booking.bed_preference);
  return bed ? bedLabel(bed, locale) : null;
}

/**
 * Room name plus the chosen bed layout — the WhatsApp {{room}} parameter, so
 * approved bodies need no change. Several rooms: "3 rooms: 2 × Chalet +
 * Deluxe Room — City View · Twin beds".
 */
export function roomNameWithBeds(ctx: TemplateContext, locale: Locale): string {
  const rooms = messageRooms(ctx);
  const names = rooms.map((b) => [typeName(b, locale), bedOf(b, locale)].filter(Boolean).join(" · "));
  if (rooms.length === 1) return cleanParam(names[0]);
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const parts = Array.from(counts, ([name, count]) => (count > 1 ? `${count} × ${name}` : name));
  return cleanParam(`${roomsLabel(rooms.length, locale)}: ${parts.join(" + ")}`);
}

export function nightsOf(ctx: TemplateContext): number {
  const n = ctx.booking.nights;
  if (typeof n === "number" && n > 0) return n;
  return nightsBetween(ctx.booking.check_in, ctx.booking.check_out);
}

/** "Thu, 17 Sep 2026" / Arabic long date (Latin digits). Newer ICU spells en-GB September "Sept" — normalised to the documented "Sep". */
export function longDate(dateStr: string, locale: Locale): string {
  const s = cleanParam(formatLongDate(dateStr, locale));
  return locale === "en" ? s.replace(/\bSept\b/, "Sep") : s;
}

/** "Sunday 27 December 2026" / "الأحد 27 ديسمبر 2026" — the spelled-out date of the guest emails (Latin digits). */
export function fullDate(dateStr: string, locale: Locale): string {
  const parts = new Intl.DateTimeFormat(locale === "ar" ? "ar-OM" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
    numberingSystem: "latn",
  }).formatToParts(new Date(`${dateStr}T12:00:00Z`));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return cleanParam(`${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`);
}

/** "2 nights" / "ليلتان". */
export function nightsLabel(n: number, locale: Locale): string {
  if (locale === "en") return `${n} ${n === 1 ? "night" : "nights"}`;
  return n === 1 ? "ليلة واحدة" : n === 2 ? "ليلتان" : `${n} ${n <= 10 ? "ليالٍ" : "ليلة"}`;
}

/** "14:00" → "2:00 PM" / "2:00 ظهراً" — 24h settings value to guest-friendly text. */
export function friendlyTime(hhmm: string, locale: Locale): string {
  const [hStr, mStr = "00"] = hhmm.split(":");
  const h = Number.parseInt(hStr, 10);
  if (!Number.isFinite(h)) return hhmm;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = mStr.padStart(2, "0");
  if (locale === "ar") {
    const suffix = h < 12 ? "صباحاً" : h < 16 ? "ظهراً" : "مساءً";
    return `${h12}:${mm} ${suffix}`;
  }
  return `${h12}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

export function hotelName(ctx: TemplateContext, locale: Locale): string {
  const h = ctx.settings.hotel;
  return locale === "ar" ? h.name_ar || "فندق سما" : h.name_en || "Sama Hotel";
}

export function contactsBlock(ctx: TemplateContext, locale: Locale): Block {
  const c = ctx.settings.contact;
  return {
    type: "contacts",
    title: pick(locale, { en: "We're here to help", ar: "نحن في خدمتكم" }),
    phone: c.phone,
    whatsapp: c.whatsapp,
    whatsappUrl: ctx.links.whatsapp,
    email: c.email,
    address: locale === "ar" ? c.address_ar : c.address_en,
    mapsLabel: pick(locale, { en: "Open in Google Maps", ar: "افتح في خرائط جوجل" }),
    mapsUrl: ctx.links.maps,
  };
}

/** Small print under the contact lines (hotel name, address and phone are in the contacts block). */
export function emailFooter(ctx: TemplateContext, locale: Locale): string[] {
  const h = ctx.settings.hotel;
  return [
    h.legal_name,
    pick(locale, {
      en: "You are receiving this email because you booked a stay with us.",
      ar: "وصلتكم هذه الرسالة لأنكم قمتم بحجز إقامة لدينا.",
    }),
  ];
}

// ---------------------------------------------------------------------------
// Add-ons (APEX Zipline, 4WD transfers) — email content only; the WhatsApp
// bodies are approved in Meta and the total there already includes them.
// ---------------------------------------------------------------------------

/** Add-on rows that still count (cancelled ones disappear from every email). */
export function bookingAddons(ctx: TemplateContext): BookingAddonWithAddon[] {
  return messageRooms(ctx).flatMap((b) => b.addons ?? []).filter((a) => a.status !== "cancelled");
}

/** An add-on as the messages list it: the same meal in several rooms is one line. */
export interface AddonLine {
  row: BookingAddonWithAddon;
  /** The drive back down, when `row` is the car up and both ways are booked. */
  back?: BookingAddonWithAddon;
  nights: number;
  /** How many rooms have it; 0 in a booking of one room. */
  rooms: number;
  /** Extra beds in a booking of several rooms: the room they go to, as each has its own number. */
  roomNo?: number;
  total: number;
}

export function addonLines(rooms: BookingWithRelations[], keep: (row: BookingAddonWithAddon) => boolean = (r) => r.status !== "cancelled"): AddonLine[] {
  const lines = new Map<string, AddonLine>();
  for (const [i, b] of Array.from(rooms.entries())) {
    const nights = b.nights && b.nights > 0 ? b.nights : nightsBetween(b.check_in, b.check_out);
    for (const row of (b.addons ?? []).filter(keep)) {
      const bed = row.addon?.slug === EXTRA_BED_SLUG;
      const nightly = row.addon?.unit === "per_night" && !bed;
      const key = nightly ? [row.addon_id, Number(row.unit_price_omr) === 0, row.quantity, row.status, row.taxable, nights, row.note ?? ""].join("|") : row.id;
      const seen = lines.get(key);
      if (seen) lines.set(key, { ...seen, rooms: seen.rooms + 1, total: roundOmr(seen.total + Number(row.total_omr)) });
      else lines.set(key, { row, nights, rooms: rooms.length > 1 && nightly ? 1 : 0, ...(bed && rooms.length > 1 ? { roomNo: Number(b.group_no ?? i + 1) } : {}), total: Number(row.total_omr) });
    }
  }
  return joinTransfers(
    Array.from(lines.values()),
    (l) => l.row.addon?.slug,
    (up, down) => Number(up.row.quantity) === Number(down.row.quantity) && up.row.status === down.row.status && up.row.taxable === down.row.taxable,
    (up, down) => ({ ...up, back: down.row, total: roundOmr(up.total + down.total) })
  );
}

/** What the guest wrote: for a car both ways, the note of each drive. */
export function addonNote({ row, back }: Pick<AddonLine, "row" | "back">, locale: Locale): string {
  const up = cleanParam(row.note ?? "");
  const down = cleanParam(back?.note ?? "");
  if (!back) return up;
  return [up && `${pick(locale, { en: "Up", ar: "الصعود" })}: ${up}`, down && `${pick(locale, { en: "Down", ar: "النزول" })}: ${down}`].filter(Boolean).join(pick(locale, { en: "; ", ar: "؛ " }));
}

export function addonName(row: BookingAddonWithAddon, locale: Locale): string {
  const a = row.addon;
  if (!a) return pick(locale, { en: "Add-on", ar: "خدمة إضافية" });
  return cleanParam(addonNameOf(a, locale));
}

/** "APEX Zipline × 2"; per-night lines (meals) name the nights instead: "Breakfast · 2 nights", "Breakfast · 3 rooms, 2 nights". */
export function addonQuantityLabel({ row, back, nights, rooms, roomNo }: Omit<AddonLine, "total">, locale: Locale): string {
  const name = back ? TRANSFER_WAY_NAMES.both[locale] : addonName(row, locale);
  const qty = Number(row.quantity);
  const counted = `${name} × ${qty}`;
  const where = roomNo ? `${pick(locale, { en: "Room", ar: "الغرفة" })} ${roomNo}` : rooms > 0 ? roomsLabel(rooms, locale) : "";
  return row.addon?.unit === "per_night" ? `${qty > 1 ? counted : name} · ${where ? `${where}${pick(locale, { en: ", ", ar: "، " })}` : ""}${nightsLabel(nights, locale)}` : counted;
}

/** The quantity label (+ " — note" when the guest left one). */
export function addonLineLabel(line: Omit<AddonLine, "total">, locale: Locale, withNote = true): string {
  const base = addonQuantityLabel(line, locale);
  const note = withNote ? addonNote(line, locale) : "";
  return note ? `${base} — ${note}` : base;
}

export function hasTransferUp(ctx: TemplateContext): boolean {
  return bookingAddons(ctx).some((a) => a.addon?.slug === TRANSFER_UP_SLUG);
}

/** Taxable add-on lines (meals, transfers): they go above the tax lines, which already count them. */
export function taxedAddonItemRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  return addonLines(messageRooms(ctx))
    .filter((l) => l.row.taxable)
    .map((l) => ({ label: addonLineLabel(l, locale), value: isIncluded(l.row) ? pick(locale, { en: "Included", ar: "مشمول" }) : `OMR ${formatOmr(l.total)}` }));
}

/** Breakfast that is in an offer's price (migration 0032): a line at no charge. */
export function isIncluded(row: Pick<BookingAddonWithAddon, "unit_price_omr">): boolean {
  return Number(row.unit_price_omr) === 0;
}

/** It in the WhatsApp confirmation, behind the room: "Breakfast included". */
export function includedMealLine(ctx: TemplateContext, locale: Locale): string {
  const meals = bookingAddons(ctx).filter((a, i, all) => isIncluded(a) && a.addon?.kind === "meal" && all.findIndex((x) => x.addon_id === a.addon_id && isIncluded(x)) === i);
  return meals.map((a) => pick(locale, { en: `${addonName(a, "en")} included`, ar: `${addonName(a, "ar")} مشمول` })).join(" + ");
}

/** Untaxed add-on lines + subtotal, after the tax lines (empty when there are none). */
export function addonItemRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  const lines = addonLines(messageRooms(ctx)).filter((l) => !l.row.taxable);
  if (lines.length === 0) return [];
  return [
    ...lines.map((l) => ({ label: addonLineLabel(l, locale), value: `OMR ${formatOmr(l.total)}` })),
    {
      label: pick(locale, { en: "Add-ons (paid at the hotel)", ar: "الخدمات الإضافية (تُدفع في الفندق)" }),
      value: `OMR ${formatOmr(lines.reduce((s, l) => s + l.total, 0))}`,
    },
  ];
}

/** One row per booked meal with its serving time (the add-on's tagline): "Breakfast: 7 AM to 10 AM at Sama Restaurant". */
export function mealRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  // Several rooms with breakfast: its hours once.
  const meals = bookingAddons(ctx).filter((r, i, all) => all.findIndex((x) => x.addon_id === r.addon_id) === i);
  return meals.flatMap((r) => {
    const tagline = r.addon?.kind === "meal" ? pick(locale, { en: r.addon.tagline_en ?? "", ar: r.addon.tagline_ar ?? r.addon.tagline_en ?? "" }) : "";
    return tagline ? [{ label: addonName(r, locale), value: cleanParam(tagline) }] : [];
  });
}

/** One "Add-ons" row for the booking summary: "APEX Zipline × 2 · 4WD transfer up × 1". */
export function addonSummaryRow(ctx: TemplateContext, locale: Locale): { label: string; value: string } | null {
  const lines = addonLines(messageRooms(ctx));
  if (lines.length === 0) return null;
  return {
    label: pick(locale, { en: "Add-ons", ar: "الخدمات الإضافية" }),
    value: lines.map((l) => addonLineLabel(l, locale, false)).join(" · "),
  };
}

/** The booked car in the WhatsApp confirmation, behind the room: "4WD car, both ways", "2 × 4WD car, one way up to the hotel". */
export function carLine(ctx: TemplateContext, locale: Locale): string {
  return addonLines(messageRooms(ctx))
    .filter((l) => l.row.addon?.slug === TRANSFER_UP_SLUG || l.row.addon?.slug === TRANSFER_DOWN_SLUG)
    .map((l) => {
      const name = l.back ? TRANSFER_WAY_NAMES.both[locale] : addonName(l.row, locale);
      const qty = Number(l.row.quantity);
      return qty > 1 ? `${qty} × ${name}` : name;
    })
    .join(" + ");
}

/** Extra beds in the WhatsApp confirmation, behind the room: "Extra bed", "2 × Extra bed" for all rooms together. */
export function extraBedLine(ctx: TemplateContext, locale: Locale): string {
  const beds = bookingAddons(ctx).filter((a) => a.addon?.slug === EXTRA_BED_SLUG);
  if (beds.length === 0) return "";
  const count = beds.reduce((s, a) => s + Number(a.quantity), 0);
  const name = addonName(beds[0], locale);
  return count > 1 ? `${count} × ${name}` : name;
}

/** The pickup line used by the confirmation and pre-arrival emails; a car up alone says that the way back isn't booked. */
export function transferUpLine(ctx: TemplateContext, locale: Locale): string {
  const oneWay = !bookingAddons(ctx).some((a) => a.addon?.slug === TRANSFER_DOWN_SLUG);
  return `${pickupLine(locale)}${oneWay ? ` ${TRANSFER_NOT_INCLUDED.up[locale]}` : ""}`;
}

function pickupLine(locale: Locale): string {
  return pick(locale, {
    en: "Your 4WD pickup at the Birkat Al Mouz checkpoint is booked — we will confirm the time on WhatsApp. Park at the checkpoint car park and message us when you arrive.",
    ar: "تم حجز سيارة الدفع الرباعي لاستقبالكم عند نقطة التفتيش في بركة الموز — سنؤكد الموعد عبر واتساب. اركنوا سيارتكم في موقف نقطة التفتيش وراسلونا عند وصولكم.",
  });
}

/** "2 adults, 1 child", of all rooms together. */
export function guestsLine(ctx: TemplateContext, locale: Locale): string {
  const rooms = messageRooms(ctx);
  return peopleLine({ adults: rooms.reduce((s, b) => s + b.adults, 0), children: rooms.reduce((s, b) => s + b.children, 0) }, locale);
}

export function peopleLine(b: { adults: number; children: number }, locale: Locale): string {
  return pick(locale, {
    en: `${b.adults} ${b.adults === 1 ? "adult" : "adults"}${b.children > 0 ? `, ${b.children} ${b.children === 1 ? "child" : "children"}` : ""}`,
    ar: `${b.adults} ${b.adults === 1 ? "بالغ" : "بالغين"}${b.children > 0 ? `، ${b.children} ${b.children === 1 ? "طفل" : "أطفال"}` : ""}`,
  });
}

/** Booking summary rows used by more than one email. */
export function bookingSummaryRows(
  ctx: TemplateContext,
  locale: Locale
): { label: string; value: string; sub?: string; ltr?: boolean }[] {
  const b = ctx.booking;
  const times = ctx.settings.times;
  return [
    {
      label: pick(locale, { en: "Check-in", ar: "تسجيل الوصول" }),
      value: fullDate(b.check_in, locale),
      sub: pick(locale, { en: `from ${friendlyTime(times.check_in, "en")}`, ar: `من الساعة ${friendlyTime(times.check_in, "ar")}` }),
    },
    {
      label: pick(locale, { en: "Check-out", ar: "تسجيل المغادرة" }),
      value: fullDate(b.check_out, locale),
      sub: pick(locale, {
        en: `by ${friendlyTime(times.check_out, "en")}, after ${nightsLabel(nightsOf(ctx), "en")}`,
        ar: `حتى الساعة ${friendlyTime(times.check_out, "ar")} · ${nightsLabel(nightsOf(ctx), "ar")}`,
      }),
    },
    ...roomRows(messageRooms(ctx), b, locale),
    { label: pick(locale, { en: "Guests", ar: "الضيوف" }), value: guestsLine(ctx, locale), sub: guestName(ctx) },
    { label: pick(locale, { en: "Reference", ar: "رقم الحجز" }), value: groupRef(b), ltr: true },
  ];
}

/** One row per room: its name, then the view and beds; of several rooms also who sleeps there. */
export function roomRows(rooms: BookingWithRelations[], stay: { check_in: string; check_out: string }, locale: Locale): { label: string; value: string; sub?: string }[] {
  return rooms.map((b) => {
    const chosen = bedOf(b, locale);
    const bed = chosen && locale === "en" ? chosen.charAt(0).toLowerCase() + chosen.slice(1) : chosen;
    // "Deluxe Room — Mountain & Sunset View" reads as a name and a second line.
    const [room, ...view] = typeName(b, locale).split(" — ");
    // Staff can move one room to other dates: that room then says its own.
    const moved = b.check_in !== stay.check_in || b.check_out !== stay.check_out;
    const sub = [
      [view.join(" — "), bed].filter(Boolean).join(pick(locale, { en: ", ", ar: "، " })),
      ...(rooms.length > 1 ? [peopleLine(b, locale)] : []),
      ...(moved ? [`${longDate(b.check_in, locale)} – ${longDate(b.check_out, locale)}`] : []),
    ]
      .filter(Boolean)
      .join(" · ");
    const label = pick(locale, { en: "Room", ar: "الغرفة" });
    return { label: rooms.length > 1 ? `${label} ${Number(b.group_no ?? 1)}` : label, value: room, ...(sub ? { sub } : {}) };
  });
}
