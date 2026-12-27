import { z } from "zod";
import { isValidPhoneNumber, parsePhoneNumberFromString } from "libphonenumber-js";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { muscatToday } from "@/lib/booking-engine/dates";
import { encodeParties, encodePicks, parseParties, parsePicks, type Party, type RoomPick } from "@/lib/booking-engine/groups";
import { COUNTRY_CODES, latinDigits } from "@/lib/phone";

// Zod schemas shared by the guest site (client validation + server actions).
// Nothing here is server-only so the booking form can reuse the same rules.

export const MAX_ADULTS = 4;
export const MAX_CHILDREN = 3;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isoDate = z
  .string()
  .regex(ISO_DATE)
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, {
    message: "invalid_date",
  });

export const searchQuerySchema = z
  .object({
    checkin: isoDate,
    checkout: isoDate,
    adults: z.coerce.number().int().min(1).max(MAX_ADULTS),
    children: z.coerce.number().int().min(0).max(MAX_CHILDREN),
  })
  .refine((v) => v.checkout > v.checkin, { message: "invalid_dates", path: ["checkout"] });

export type SearchQuery = z.infer<typeof searchQuerySchema>;

export interface SearchLimits {
  maxNights: number;
  maxAdvanceDays: number;
}

/**
 * Parse the /book query. Returns sensible defaults (tonight, 2 adults) and a
 * flag telling the page to show a friendly "we could not read your dates" note.
 * Values that are individually usable are kept; only broken ones are replaced.
 */
export function parseSearchQuery(
  raw: Record<string, string | string[] | undefined>,
  limits: SearchLimits,
  today: string = muscatToday()
): { query: SearchQuery; fallback: boolean } {
  const pick = (k: string) => (Array.isArray(raw[k]) ? raw[k]?.[0] : raw[k]);
  let fallback = false;

  const ci = isoDate.safeParse(pick("checkin"));
  const co = isoDate.safeParse(pick("checkout"));
  if (!ci.success || !co.success) fallback = true;

  const adultsRaw = clampInt(pick("adults"), 1, MAX_ADULTS);
  const childrenRaw = clampInt(pick("children"), 0, MAX_CHILDREN);
  if (adultsRaw.changed || childrenRaw.changed) fallback = true;
  const adults = adultsRaw.value ?? 2;
  const children = childrenRaw.value ?? 0;

  let checkin = ci.success ? ci.data : today;
  if (checkin < today) {
    checkin = today;
    fallback = true;
  }
  const maxIn = addDays(today, limits.maxAdvanceDays);
  if (checkin > maxIn) {
    checkin = maxIn;
    fallback = true;
  }
  let checkout = co.success ? co.data : addDays(checkin, 1);
  if (checkout <= checkin) {
    checkout = addDays(checkin, 1);
    fallback = true;
  }
  if (nightsBetween(checkin, checkout) > limits.maxNights) {
    checkout = addDays(checkin, limits.maxNights);
    fallback = true;
  }
  return { query: { checkin, checkout, adults, children }, fallback };
}

/** Integer in [min, max]; `changed` when the raw value was present but unusable or out of range. */
function clampInt(value: string | undefined, min: number, max: number): { value: number | null; changed: boolean } {
  if (value === undefined || value === "") return { value: null, changed: false };
  const n = /^-?\d+$/.test(value.trim()) ? parseInt(value, 10) : NaN;
  if (Number.isNaN(n)) return { value: null, changed: true };
  const clamped = Math.min(max, Math.max(min, n));
  return { value: clamped, changed: clamped !== n };
}

/** Query string for /book and /book/[slug] links; with `rooms`, the rooms picked so far travel along. */
export function searchParamsFor(q: SearchQuery, rooms: RoomPick[] = [], next: Party[] = []): Record<string, string> {
  return {
    checkin: q.checkin,
    checkout: q.checkout,
    adults: String(q.adults),
    children: String(q.children),
    ...(rooms.length > 0 ? { rooms: encodePicks(rooms) } : {}),
    ...(next.length > 0 ? { next: encodeParties(next) } : {}),
  };
}

/** The rooms picked so far, and the guests who still need one. An unreadable list counts as empty. */
export function parseRoomPicks(raw: Record<string, string | string[] | undefined>): { rooms: RoomPick[]; next: Party[]; unreadable: boolean } {
  const one = (k: string) => (Array.isArray(raw[k]) ? raw[k]?.[0] : raw[k]) as string | undefined;
  const limits = { adults: MAX_ADULTS, children: MAX_CHILDREN };
  const rooms = parsePicks(one("rooms"), limits);
  return { rooms: rooms ?? [], next: parseParties(one("next"), limits), unreadable: rooms === null };
}

/** The booking form for these rooms: a page of its own for one room, one form for several. */
export function bookingFormHref(q: Pick<SearchQuery, "checkin" | "checkout">, rooms: RoomPick[]): { pathname: string; query: Record<string, string> } {
  const [first] = rooms;
  if (rooms.length === 1) {
    return { pathname: `/book/${first.slug}`, query: searchParamsFor({ ...q, adults: first.adults, children: first.children }) };
  }
  return { pathname: "/book/rooms", query: { checkin: q.checkin, checkout: q.checkout, rooms: encodePicks(rooms) } };
}

// ---------------------------------------------------------------------------
// Guest details (nationality is asked at check-in, on the kiosk)
// ---------------------------------------------------------------------------

/**
 * Combine a dialling code and a national number into E.164, or null. The number
 * may carry its country ("+964…", "00964…"), repeat the code picked beside it,
 * or start with a trunk 0; in a few countries that 0 is part of the number.
 */
export function toE164(countryCode: string, national: string): string | null {
  const split = splitPhone(national, countryCode);
  const digits = latinDigits(split.phone).replace(/\D/g, "");
  if (!digits) return null;
  const candidates = [`${split.countryCode}${digits}`, `${split.countryCode}${digits.replace(/^0+/, "")}`];
  if (`+${digits}`.startsWith(split.countryCode)) candidates.push(`+${digits}`);
  const valid = candidates.find((c) => isValidPhoneNumber(c));
  return valid ? (parsePhoneNumberFromString(valid)?.format("E.164") ?? null) : null;
}

/**
 * A number typed or filled in whole ("+966 50 123 4567", "00966…") carries its
 * country: move the code to its own field. Anything else stays as typed.
 */
export function splitPhone(phone: string, countryCode: string): { countryCode: string; phone: string } {
  const compact = latinDigits(phone).replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (!compact.startsWith("+")) return { countryCode, phone };
  const code = COUNTRY_CODES.map((c) => c.code)
    .sort((a, b) => b.length - a.length)
    .find((c) => compact.startsWith(c));
  return code ? { countryCode: code, phone: compact.slice(code.length) } : { countryCode, phone };
}

export const guestDetailsSchema = z
  .object({
    fullName: z.string().trim().min(2, "name").max(120, "name"),
    email: z
      .string()
      .trim()
      .max(160, "email")
      .transform((v) => v.toLowerCase())
      .refine((v) => v === "" || z.string().email().safeParse(v).success, { message: "email" }),
    countryCode: z.string().regex(/^\+\d{1,4}$/, "phone"),
    phone: z.string().trim().min(4, "phone").max(20, "phone"),
    preferredLang: z.enum(["en", "ar"]),
    specialRequests: z.string().trim().max(500, "requests").default(""),
    promoCode: z
      .string()
      .trim()
      .max(30)
      .transform((v) => v.toUpperCase())
      .default(""),
  })
  .superRefine((v, ctx) => {
    if (!toE164(v.countryCode, v.phone)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "phone", path: ["phone"] });
    }
  });

export type GuestDetails = z.infer<typeof guestDetailsSchema>;
export type GuestDetailsInput = z.input<typeof guestDetailsSchema>;

// ---------------------------------------------------------------------------
// Add-ons (meals, transfers, APEX Zipline) chosen in the booking form
// ---------------------------------------------------------------------------

export const ADDON_NOTE_MAX = 200;
/** Absolute ceiling; the real per-add-on limit is bk_addons.max_quantity. */
export const ADDON_QUANTITY_HARD_MAX = 50;
export const ADDON_SLUG_RE = /^[a-z0-9-]{1,60}$/;

export const addonSelectionSchema = z.object({
  slug: z.string().regex(ADDON_SLUG_RE, "addon_not_found"),
  quantity: z.coerce
    .number({ invalid_type_error: "addon_quantity" })
    .int("addon_quantity")
    .min(0, "addon_quantity")
    .max(ADDON_QUANTITY_HARD_MAX, "addon_quantity"),
  note: z
    .string()
    .trim()
    .max(ADDON_NOTE_MAX, "addonNote")
    .default("")
    .transform((v) => v.replace(/\s+/g, " ")),
});

/** Raw (pre-validation) shape: quantities arrive as strings from hidden fields. */
export interface AddonSelectionInput {
  slug: string;
  quantity: number | string;
  note?: string;
}
export type AddonSelectionValue = z.infer<typeof addonSelectionSchema>;

export interface AddonLimit {
  slug: string;
  max_quantity: number;
}

/**
 * The list a guest may send: known slugs only, each at most once, quantity
 * within the catalogue limit. Zero-quantity entries are dropped so the caller
 * can pass the whole picker state without filtering first.
 */
export function addonSelectionsSchema(limits: AddonLimit[]) {
  const max = new Map(limits.map((l) => [l.slug, l.max_quantity]));
  return z
    .array(addonSelectionSchema)
    .max(20, "addon_not_found")
    .transform((list) => list.filter((a) => a.quantity > 0))
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((a, i) => {
        const limit = max.get(a.slug);
        if (limit === undefined || seen.has(a.slug)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "addon_not_found", path: [i, "slug"] });
          return;
        }
        seen.add(a.slug);
        if (a.quantity > limit) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "addon_quantity", path: [i, "quantity"] });
        }
      });
    });
}

/** Extras of one room of a group: a JSON list in the hidden field `extras.<i>`. */
export function extrasFromJson(raw: string): AddonSelectionInput[] {
  try {
    const parsed = z
      .array(z.object({ slug: z.string().max(60), quantity: z.union([z.number(), z.string()]), note: z.string().max(1000).optional() }))
      .max(20)
      .safeParse(JSON.parse(raw || "[]"));
    return parsed.success ? parsed.data : [{ slug: "?", quantity: 1 }];
  } catch {
    return [{ slug: "?", quantity: 1 }]; // refused below as an unknown extra
  }
}

/** Everything the confirm action needs: guest details + stay + consent. */
export const createBookingSchema = guestDetailsSchema.and(
  z.object({
    /** One room as "slug.adults.children", several joined by "~". */
    rooms: z.string().transform((v, ctx) => {
      const picks = parsePicks(v, { adults: MAX_ADULTS, children: MAX_CHILDREN });
      if (picks && picks.length > 0) return picks;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "form" });
      return z.NEVER;
    }),
    checkin: isoDate,
    checkout: isoDate,
    consent: z.literal("on", { errorMap: () => ({ message: "consent" }) }),
    locale: z.enum(["en", "ar"]),
  })
);

/** Field-level error map: field → validation message key. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
