import type { Market } from "@/lib/database.types";
import { DIAL_CODES } from "@/lib/dial-codes";

// Country codes offered in phone inputs: every country, Oman first (default),
// then the GCC, then by name.
export interface CountryCode {
  code: string; // dialling code with +
  iso: string; // ISO 3166-1 alpha-2
  en: string;
  ar: string;
  flag: string;
}

/** U+1F1E6… pair of the ISO code: "OM" → 🇴🇲 */
const flagOf = (iso: string) => String.fromCodePoint(...Array.from(iso, (c) => 0x1f1a5 + c.charCodeAt(0)));

export const COUNTRY_CODES: CountryCode[] = DIAL_CODES.map(([code, iso, en, ar]) => ({ code, iso, en, ar, flag: flagOf(iso) }));

/** Sorts "العراق" under ع and "إيران" with "ايران", the same on every device (no locale data involved). */
const arabicKey = (name: string) => name.replace(/^ال/, "").replace(/[أإآ]/g, "ا").replace(/[\u064B-\u0652]/g, "");

const PINNED = 6; // Oman and the GCC
const ARABIC_ORDER: CountryCode[] = [
  ...COUNTRY_CODES.slice(0, PINNED),
  ...COUNTRY_CODES.slice(PINNED).sort((a, b) => (arabicKey(a.ar) < arabicKey(b.ar) ? -1 : 1)),
];

/** The countries for a picker, in the order a reader of that language looks for them. */
export function countriesFor(lang: "ar" | "en"): CountryCode[] {
  return lang === "ar" ? ARABIC_ORDER : COUNTRY_CODES;
}

/** Here a national number may itself begin with 0, so that 0 is never a trunk prefix (Italy, San Marino, four in Africa). */
const ZERO_IS_PART = ["+39", "+378", "+225", "+229", "+241", "+242"];

const GCC_PREFIXES = ["+966", "+971", "+965", "+974", "+973"];

/** Arabic-Indic (٠-٩) and Extended (۰-۹) digits as ASCII. */
export function latinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalize any phone input to E.164-ish form (+ followed by digits).
 * Handles Arabic-Indic digits, spaces, dashes, leading 00, and wa_id values
 * (which arrive without a +). Returns null when unusable.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = latinDigits(raw);
  s = s.replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (!s.startsWith("+")) {
    // wa_id / bare numbers: assume the country code is already included when
    // long enough, otherwise treat as an Omani local number. A national
    // number written with a trunk '0' (e.g. 0501234567) is ambiguous — we
    // can't know the country — so reject it and let the caller pick a code.
    let digits = s.replace(/\D/g, "");
    if (!digits) return null;
    if (digits.startsWith("0")) {
      digits = digits.replace(/^0+/, "");
      if (digits.length > 8) return null; // ambiguous national format
    }
    s = digits.length <= 8 ? "+968" + digits : "+" + digits;
  }
  let digits = s.slice(1).replace(/\D/g, "");
  // Strip a trunk '0' typed after the country code (e.g. +966 0501234567 —
  // Meta's wa_id format has no trunk zero).
  for (const { code } of COUNTRY_CODES) {
    if (ZERO_IS_PART.includes(code)) continue;
    const cc = code.slice(1);
    if (digits.startsWith(cc + "0")) {
      digits = cc + digits.slice(cc.length).replace(/^0+/, "");
      break;
    }
  }
  if (digits.length < 7 || digits.length > 15) return null;
  return "+" + digits;
}

/** Mirrors the DB generated column: +968 → Oman; KSA/UAE/KW/QA/BH → GCC. */
export function marketFromPhone(phone: string | null | undefined): Market {
  if (!phone || !phone.startsWith("+")) return "Unknown";
  if (phone.startsWith("+968")) return "Oman";
  if (GCC_PREFIXES.some((p) => phone.startsWith(p))) return "GCC";
  return "International";
}

/** WhatsApp Cloud API wants the number without the leading +. */
export function toWaId(phone: string): string {
  return phone.replace(/^\+/, "");
}

/** wa_id (e.g. "96891234567") → stored phone format ("+96891234567"). */
export function fromWaId(waId: string): string | null {
  return normalizePhone("+" + waId.replace(/\D/g, ""));
}

/** Markets allowed to receive WhatsApp *marketing* content. HARD RULE. */
export const MARKETING_MARKETS: Market[] = ["Oman", "GCC"];

export function canReceiveWhatsAppMarketing(market: string | null): boolean {
  return market === "Oman" || market === "GCC";
}

/**
 * The number from a country picker and the box beside it. A whole number in the
 * box ("+34 612 …", "0034 612 …", as Booking.com shows it) wins over the picker.
 */
export function joinPhone(country: string, local: string): string | null {
  const typed = local.trim();
  if (!typed) return null;
  return normalizePhone(/^(\+|00|٠٠|۰۰)/.test(typed) ? typed : `${country}${typed}`);
}
