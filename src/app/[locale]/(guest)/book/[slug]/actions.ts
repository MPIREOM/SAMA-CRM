"use server";

import { cleanBedOptions, type BedType } from "@/lib/booking-engine/beds";
import { headers } from "next/headers";
import { z } from "zod";
import { redirect } from "@/i18n/routing";
import { getAddons, getQuote, getRoomTypeBySlug } from "@/lib/bk/catalogue";
import { createBooking, createGroupBooking, type CreateBookingError, type GroupRoomInput } from "@/lib/bk/bookings";
import { OFFERS_PREVIEW } from "@/lib/bk/offers-sample";
import { getPublicSettings } from "@/lib/bk/settings";
import { checkRateLimit, clientIp } from "@/lib/bk/rate-limit";
import type { AddonSelection, QuoteResult } from "@/lib/bk/types";
import { bookingToken } from "@/lib/booking-engine/tokens";
import { muscatToday } from "@/lib/booking-engine/dates";
import { MAX_ROOMS_CEILING, maxRoomsOf } from "@/lib/booking-engine/groups";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { dispatchForBooking } from "@/lib/messaging/dispatch";
import { notifyStaffNewBooking } from "@/lib/messaging/staff-notify";
import { recordMarketingConsent } from "@/lib/marketing-consent";
import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import {
  MAX_ADULTS,
  MAX_CHILDREN,
  addonSelectionSchema,
  addonSelectionsSchema,
  createBookingSchema,
  extrasFromJson,
  fieldErrors,
  isoDate,
  toE164,
  type AddonSelectionValue,
} from "@/components/guest/schemas";

// Server actions for the booking form. Every input is re-validated
// here; the database RPC is the final authority on availability and price.

const quoteInputSchema = z.object({
  checkin: isoDate,
  checkout: isoDate,
  promoCode: z.string().trim().max(30).optional(),
  rooms: z
    .array(
      z.object({
        slug: z.string().regex(/^[a-z0-9-]{1,60}$/),
        adults: z.number().int().min(1).max(MAX_ADULTS),
        children: z.number().int().min(0).max(MAX_CHILDREN),
        addons: z.array(addonSelectionSchema).max(20).optional(),
      })
    )
    .min(1)
    .max(MAX_ROOMS_CEILING),
});

/** What bk_quote / bk_create_booking receive: slug + quantity, note only when given. */
function toAddonSelections(list: AddonSelectionValue[]): AddonSelection[] {
  return list.filter((a) => a.quantity > 0).map((a) => ({ slug: a.slug, quantity: a.quantity, note: a.note || null }));
}

/** One quote per room, in the order asked. */
export type QuoteState = { quotes: QuoteResult[]; error: null } | { quotes: null; error: "quote_failed" | "unknown" };

export async function getQuotesAction(input: unknown): Promise<QuoteState> {
  const parsed = quoteInputSchema.safeParse(input);
  if (!parsed.success) return { quotes: null, error: "quote_failed" };
  const { checkin, checkout, promoCode, rooms } = parsed.data;
  try {
    const results = await Promise.all(
      rooms.map(async (room) => {
        const rt = await getRoomTypeBySlug(room.slug);
        if (!rt) return null;
        const res = await getQuote({
          roomTypeId: rt.id,
          checkIn: checkin,
          checkOut: checkout,
          adults: room.adults,
          children: room.children,
          promoCode: promoCode ? promoCode.toUpperCase() : null,
          addons: toAddonSelections(room.addons ?? []),
        });
        if (res.error !== null) logger.warn("guest.quote", "bk_quote failed", { error: res.error });
        return res.quote;
      })
    );
    const quotes = results.filter((q): q is QuoteResult => q !== null);
    return quotes.length === rooms.length ? { quotes, error: null } : { quotes: null, error: "quote_failed" };
  } catch (err) {
    logger.error("guest.quote", "quote action crashed", { error: err instanceof Error ? err.message : String(err) });
    return { quotes: null, error: "unknown" };
  }
}

export type BookingErrorKey =
  | CreateBookingError
  | "rate_limited"
  | "price_changed"
  | "test_version"
  | "validation";

export interface CreateBookingState {
  error: BookingErrorKey | null;
  fields?: Record<string, string>;
}

function formValue(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

export async function createBookingAction(prev: CreateBookingState | FormData, maybeFormData?: FormData): Promise<CreateBookingState> {
  // With JS: (prevState, formData). Progressive enhancement (no JS): (formData).
  const formData = maybeFormData ?? (prev instanceof FormData ? prev : new FormData());
  const raw = {
    fullName: formValue(formData, "fullName"),
    email: formValue(formData, "email"),
    countryCode: formValue(formData, "countryCode"),
    phone: formValue(formData, "phone"),
    preferredLang: formValue(formData, "preferredLang"),
    specialRequests: formValue(formData, "specialRequests"),
    promoCode: formValue(formData, "promoCode"),
    rooms: formValue(formData, "rooms"),
    checkin: formValue(formData, "checkin"),
    checkout: formValue(formData, "checkout"),
    consent: formValue(formData, "consent"),
    locale: formValue(formData, "locale"),
  };
  const parsed = createBookingSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "validation", fields: fieldErrors(parsed.error) };
  }
  const data = parsed.data;

  let settings;
  try {
    settings = await getPublicSettings();
  } catch (err) {
    logger.error("guest.book", "settings unavailable", { error: err instanceof Error ? err.message : String(err) });
    return { error: "unknown" };
  }

  if (data.rooms.length > maxRoomsOf(settings.booking)) return { error: "too_many_rooms" };

  // Add-ons: known slugs, within max_quantity, note ≤ 200 chars. The RPC
  // re-checks all of this; validating here gives the guest a precise message.
  // The catalogue is only read when something was actually selected, so a
  // room-only booking never depends on it.
  const rawExtras = data.rooms.map((_, i) => extrasFromJson(formValue(formData, `extras.${i}`)));
  let extras: AddonSelection[][] = data.rooms.map(() => []);
  if (rawExtras.some((list) => list.some((a) => Number(a.quantity) > 0))) {
    let addonLimits: { slug: string; max_quantity: number }[];
    try {
      addonLimits = (await getAddons()).map((a) => ({ slug: a.slug, max_quantity: a.max_quantity }));
    } catch (err) {
      logger.error("guest.book", "add-on catalogue unavailable", { error: err instanceof Error ? err.message : String(err) });
      return { error: "unknown" };
    }
    const schema = addonSelectionsSchema(addonLimits);
    extras = [];
    for (const raw of rawExtras) {
      const addonsParsed = schema.safeParse(raw);
      if (!addonsParsed.success) {
        const issue = addonsParsed.error.issues[0];
        if (issue?.message === "addon_not_found" || issue?.message === "addon_quantity") return { error: issue.message };
        // A note problem maps back onto that add-on's field ("addon.<slug>").
        const fields: Record<string, string> = {};
        for (const i of addonsParsed.error.issues) {
          const idx = typeof i.path[0] === "number" ? i.path[0] : -1;
          const slug = raw[idx]?.slug;
          if (slug && !fields[`addon.${slug}`]) fields[`addon.${slug}`] = i.message;
        }
        return Object.keys(fields).length > 0 ? { error: "validation", fields } : { error: "addon_not_found" };
      }
      extras.push(toAddonSelections(addonsParsed.data));
    }
  }

  if (!checkRateLimit(clientIp(headers()), settings.booking.rate_limit_per_min)) {
    return { error: "rate_limited" };
  }

  // Cheap pre-checks so guests get a precise message before we hit the RPC.
  const today = muscatToday();
  if (data.checkin < today) return { error: "past_date" };
  if (data.checkin > addDays(today, settings.booking.max_advance_days)) return { error: "too_far_ahead" };
  if (nightsBetween(data.checkin, data.checkout) < 1 || nightsBetween(data.checkin, data.checkout) > settings.booking.max_nights) {
    return { error: "invalid_dates" };
  }

  const phone = toE164(data.countryCode, data.phone);
  if (!phone) return { error: "invalid_phone" };

  // The test version shares the hotel's real database: it never books.
  if (OFFERS_PREVIEW) return { error: "test_version" };

  let ref: string;
  let bookingIds: string[];
  let contactId: string | null;
  try {
    const rooms: GroupRoomInput[] = [];
    const fields: Record<string, string> = {};
    for (const [i, pick] of Array.from(data.rooms.entries())) {
      const rt = await getRoomTypeBySlug(pick.slug);
      if (!rt) return { error: "room_type_not_found" };
      if (pick.adults > rt.max_adults || pick.children > rt.max_children) return { error: "capacity_exceeded" };
      // Types that offer a bed layout need an explicit choice (the RPC would
      // silently take the first option, which is fine for staff, not here).
      const bedOptions = cleanBedOptions(rt.bed_options);
      const bed = formValue(formData, `bed.${i}`);
      if (bedOptions.length > 1 && !bedOptions.includes(bed as BedType)) fields[`bed.${i}`] = "bed";
      rooms.push({
        room_type_id: rt.id,
        adults: pick.adults,
        children: pick.children,
        bed_preference: bedOptions.length > 0 ? bed || null : null,
        addons: extras[i].length > 0 ? extras[i] : null,
      });
    }
    if (Object.keys(fields).length > 0) return { error: "validation", fields };

    // The price is worked out again when the booking is made. If it is no longer
    // the one on the guest's screen (an offer ended, a rate changed), they see the new one first.
    const shown = Number(formValue(formData, "shownTotal"));
    if (shown > 0) {
      const quotes = await Promise.all(
        rooms.map((r) =>
          getQuote({
            roomTypeId: r.room_type_id,
            checkIn: data.checkin,
            checkOut: data.checkout,
            adults: r.adults,
            children: r.children,
            promoCode: data.promoCode || null,
            addons: r.addons,
          })
        )
      );
      if (quotes.every((q) => q.quote) && quotes.reduce((s, q) => s + (q.quote?.total ?? 0), 0) > shown + 0.0005) return { error: "price_changed" };
    }

    const guest = {
      check_in: data.checkin,
      check_out: data.checkout,
      guest_name: data.fullName,
      guest_phone: phone,
      guest_email: data.email || null,
      nationality: null, // asked at check-in
      preferred_lang: data.preferredLang,
      special_requests: data.specialRequests || null,
      promo_code: data.promoCode || null,
      source: "website" as const,
    };
    // One room is booked exactly as before; several are booked together or not at all.
    const res = rooms.length === 1 ? await createBooking({ ...guest, ...rooms[0] }) : await createGroupBooking({ ...guest, rooms });
    if (res.error) {
      logger.warn("guest.book", "booking rejected", { error: res.error, detail: res.detail, rooms: rooms.length });
      return { error: res.error };
    }
    const bookings = "bookings" in res && res.bookings ? res.bookings : "booking" in res && res.booking ? [res.booking] : [];
    ref = bookings[0].ref;
    bookingIds = bookings.map((b) => b.id);
    contactId = bookings[0].contact_id;
  } catch (err) {
    logger.error("guest.book", "booking creation crashed", { error: err instanceof Error ? err.message : String(err) });
    return { error: "unknown" };
  }

  // The optional offers box. A failure here must not fail the booking: the
  // guest just stays without marketing consent.
  if (contactId && formValue(formData, "offers") === "on") {
    try {
      await recordMarketingConsent(createAdminClient(), contactId, "website_booking");
    } catch (err) {
      logger.error("guest.book", "marketing consent not recorded (booking kept)", {
        ref,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Guest confirmation and the desk's new-booking alert go out together;
  // neither can fail the booking (the cron retries both). A group gets one of
  // each, from its first room.
  await Promise.all([
    dispatchForBooking(bookingIds[0], ["confirmation"]).catch((err: unknown) => {
      logger.error("guest.book", "confirmation dispatch failed (booking kept)", {
        ref,
        error: err instanceof Error ? err.message : String(err),
      });
    }),
    notifyStaffNewBooking(bookingIds[0]).catch((err: unknown) => {
      logger.error("guest.book", "staff alert failed (booking kept)", {
        ref,
        error: err instanceof Error ? err.message : String(err),
      });
    }),
  ]);

  redirect({ href: { pathname: `/booking/${ref}`, query: { token: bookingToken(ref) } }, locale: data.locale });
  // redirect() throws; this satisfies the return type only.
  return { error: null };
}
