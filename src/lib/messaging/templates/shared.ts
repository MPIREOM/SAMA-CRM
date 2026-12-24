// Helpers shared by the three template builders.
import { asBedType, bedLabel } from "@/lib/booking-engine/beds";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { formatOmr, nightsBetween } from "@/lib/booking-engine/pricing";
import type { BookingAddonWithAddon } from "@/lib/bk/bookings";
import type { Locale, TemplateContext } from "../types";
import type { Block } from "./email-shell";
import { cleanParam } from "./whatsapp-bodies";

export const TRANSFER_UP_SLUG = "transfer-up";
export const TRANSFER_DOWN_SLUG = "transfer-down";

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

export function roomName(ctx: TemplateContext, locale: Locale): string {
  const rt = ctx.booking.room_type;
  if (!rt) return pick(locale, { en: "Room", ar: "غرفة" });
  return cleanParam(locale === "ar" ? rt.name_ar || rt.name_en : rt.name_en || rt.name_ar);
}

/** The bed layout the guest chose (twin / king), localised; null when the type has one fixed layout. */
export function bedChoice(ctx: TemplateContext, locale: Locale): string | null {
  const bed = asBedType(ctx.booking.bed_preference);
  return bed ? bedLabel(bed, locale) : null;
}

/** Room name plus the chosen bed layout — the WhatsApp {{room}} parameter, so approved bodies need no change. */
export function roomNameWithBeds(ctx: TemplateContext, locale: Locale): string {
  const bed = bedChoice(ctx, locale);
  return cleanParam(bed ? `${roomName(ctx, locale)} · ${bed}` : roomName(ctx, locale));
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
  return (ctx.booking.addons ?? []).filter((a) => a.status !== "cancelled");
}

export function addonName(row: BookingAddonWithAddon, locale: Locale): string {
  const a = row.addon;
  if (!a) return pick(locale, { en: "Add-on", ar: "خدمة إضافية" });
  return cleanParam(locale === "ar" ? a.name_ar || a.name_en : a.name_en || a.name_ar);
}

/** "APEX Zipline × 2"; per-night lines (meals) name the nights instead: "Breakfast · 2 nights". */
export function addonQuantityLabel(row: BookingAddonWithAddon, nights: number, locale: Locale): string {
  const name = addonName(row, locale);
  const qty = Number(row.quantity);
  const counted = `${name} × ${qty}`;
  return row.addon?.unit === "per_night" ? `${qty > 1 ? counted : name} · ${nightsLabel(nights, locale)}` : counted;
}

/** The quantity label (+ " — note" when the guest left one). */
export function addonLineLabel(row: BookingAddonWithAddon, nights: number, locale: Locale, withNote = true): string {
  const base = addonQuantityLabel(row, nights, locale);
  const note = withNote && row.note ? cleanParam(row.note) : "";
  return note ? `${base} — ${note}` : base;
}

export function hasTransferUp(ctx: TemplateContext): boolean {
  return bookingAddons(ctx).some((a) => a.addon?.slug === TRANSFER_UP_SLUG);
}

/** Taxable add-on lines (meals, transfers): they go above the tax lines, which already count them. */
export function taxedAddonItemRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  return bookingAddons(ctx)
    .filter((r) => r.taxable)
    .map((r) => ({ label: addonLineLabel(r, nightsOf(ctx), locale), value: `OMR ${formatOmr(Number(r.total_omr))}` }));
}

/** Untaxed add-on lines + subtotal, after the tax lines (empty when there are none). */
export function addonItemRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  const rows = bookingAddons(ctx).filter((r) => !r.taxable);
  if (rows.length === 0) return [];
  return [
    ...rows.map((r) => ({ label: addonLineLabel(r, nightsOf(ctx), locale), value: `OMR ${formatOmr(Number(r.total_omr))}` })),
    {
      label: pick(locale, { en: "Add-ons (paid at the hotel)", ar: "الخدمات الإضافية (تُدفع في الفندق)" }),
      value: `OMR ${formatOmr(rows.reduce((s, r) => s + Number(r.total_omr), 0))}`,
    },
  ];
}

/** One row per booked meal with its serving time (the add-on's tagline): "Breakfast: 7 AM to 10 AM at Sama Restaurant". */
export function mealRows(ctx: TemplateContext, locale: Locale): { label: string; value: string }[] {
  return bookingAddons(ctx).flatMap((r) => {
    const tagline = r.addon?.kind === "meal" ? pick(locale, { en: r.addon.tagline_en ?? "", ar: r.addon.tagline_ar ?? r.addon.tagline_en ?? "" }) : "";
    return tagline ? [{ label: addonName(r, locale), value: cleanParam(tagline) }] : [];
  });
}

/** One "Add-ons" row for the booking summary: "APEX Zipline × 2 · 4WD transfer up × 1". */
export function addonSummaryRow(ctx: TemplateContext, locale: Locale): { label: string; value: string } | null {
  const rows = bookingAddons(ctx);
  if (rows.length === 0) return null;
  return {
    label: pick(locale, { en: "Add-ons", ar: "الخدمات الإضافية" }),
    value: rows.map((r) => addonLineLabel(r, nightsOf(ctx), locale, false)).join(" · "),
  };
}

/** The pickup line used by the confirmation and pre-arrival emails. */
export function transferUpLine(locale: Locale): string {
  return pick(locale, {
    en: "Your 4WD pickup at the Birkat Al Mouz checkpoint is booked — we will confirm the time on WhatsApp. Park at the checkpoint car park and message us when you arrive.",
    ar: "تم حجز سيارة الدفع الرباعي لاستقبالكم عند نقطة التفتيش في بركة الموز — سنؤكد الموعد عبر واتساب. اركنوا سيارتكم في موقف نقطة التفتيش وراسلونا عند وصولكم.",
  });
}

/** "2 adults, 1 child". */
export function guestsLine(ctx: TemplateContext, locale: Locale): string {
  const b = ctx.booking;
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
  const chosen = bedChoice(ctx, locale);
  const bed = chosen && locale === "en" ? chosen.charAt(0).toLowerCase() + chosen.slice(1) : chosen;
  // "Deluxe Room — Mountain & Sunset View" reads as a name and a second line.
  const [room, ...view] = roomName(ctx, locale).split(" — ");
  const roomSub = [view.join(" — "), bed].filter(Boolean).join(pick(locale, { en: ", ", ar: "، " }));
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
    { label: pick(locale, { en: "Room", ar: "الغرفة" }), value: room, ...(roomSub ? { sub: roomSub } : {}) },
    { label: pick(locale, { en: "Guests", ar: "الضيوف" }), value: guestsLine(ctx, locale), sub: guestName(ctx) },
    { label: pick(locale, { en: "Reference", ar: "رقم الحجز" }), value: b.ref, ltr: true },
  ];
}
