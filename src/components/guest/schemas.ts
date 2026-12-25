import { z } from "zod";
import { isValidPhoneNumber, parsePhoneNumberFromString } from "libphonenumber-js";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { muscatToday } from "@/lib/booking-engine/dates";
import { COUNTRY_CODES } from "@/lib/phone";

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

/** Query string for /book and /book/[slug] links. */
export function searchParamsFor(q: SearchQuery): Record<string, string> {
  return {
    checkin: q.checkin,
    checkout: q.checkout,
    adults: String(q.adults),
    children: String(q.children),
  };
}

// ---------------------------------------------------------------------------
// Guest details (nationality is asked at check-in, on the kiosk)
// ---------------------------------------------------------------------------

/** Combine a dialling code and a national number into E.164, or null. */
export function toE164(countryCode: string, national: string): string | null {
  const digits = national
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "")
    .replace(/^0+/, "");
  if (!digits) return null;
  const candidate = `${countryCode}${digits}`;
  if (!isValidPhoneNumber(candidate)) return null;
  const parsed = parsePhoneNumberFromString(candidate);
  return parsed?.format("E.164") ?? null;
}

/**
 * A number typed or filled in whole ("+966 50 123 4567", "00966…") carries its
 * country: move the code to its own field. Anything else stays as typed.
 */
export function splitPhone(phone: string, countryCode: string): { countryCode: string; phone: string } {
  const compact = phone.trim().replace(/^00/, "+").replace(/[^\d+]/g, "");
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
    /** Bed layout; required (checked by the action) when the room type offers a choice. */
    bedPreference: z.enum(["twin", "king"]).or(z.literal("")).default(""),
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

/** Hidden-field names used by the booking form: addon.<slug>.quantity / addon.<slug>.note. */
export function addonFieldName(slug: string, field: "quantity" | "note"): string {
  return `addon.${slug}.${field}`;
}

const ADDON_FIELD_RE = /^addon\.([a-z0-9-]{1,60})\.quantity$/;

/** Read the add-on hidden fields back out of a FormData (raw strings; validate with addonSelectionsSchema). */
export function addonsFromFormData(fd: Pick<FormData, "get" | "keys">): AddonSelectionInput[] {
  const out: AddonSelectionInput[] = [];
  for (const key of Array.from(fd.keys())) {
    const m = ADDON_FIELD_RE.exec(key);
    if (!m) continue;
    const slug = m[1];
    const qty = fd.get(key);
    const note = fd.get(addonFieldName(slug, "note"));
    out.push({ slug, quantity: typeof qty === "string" ? qty : "0", note: typeof note === "string" ? note : "" });
  }
  return out;
}

/** Everything the confirm action needs: guest details + stay + consent. */
export const createBookingSchema = guestDetailsSchema.and(
  z.object({
    slug: z.string().regex(/^[a-z0-9-]{1,60}$/),
    checkin: isoDate,
    checkout: isoDate,
    adults: z.coerce.number().int().min(1).max(MAX_ADULTS),
    children: z.coerce.number().int().min(0).max(MAX_CHILDREN),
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
