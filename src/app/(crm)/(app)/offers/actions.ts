"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff, FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { audit } from "@/lib/bk/audit";
import { OFFERS_PREVIEW } from "@/lib/bk/offers-sample";
import { getSettings, updateSetting } from "@/lib/bk/settings";
import { POPUP_REPEATS, type Offer } from "@/lib/booking-engine/offers";
import { addDays } from "@/lib/booking-engine/pricing";
import { runAction } from "@/components/admin/server";
import type { ActionResult } from "@/components/admin/shared";

// Offers live in bk_settings under "offers". Every change:
// requireStaff → Zod → write → audit → revalidate. The price of a booking is
// always worked out by the database from the same record (migration 0030).

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

const OfferSchema = z
  .object({
    id: z.string().uuid().nullable(),
    enabled: z.boolean(),
    title_en: z.string().trim().min(1).max(80),
    title_ar: z.string().trim().min(1).max(80),
    text_en: z.string().trim().max(400),
    text_ar: z.string().trim().max(400),
    nights: z.number().int().min(1).max(30),
    /** Whole rials: what the guest pays, taxes and fees included. */
    prices: z.record(z.string().regex(/^[a-z0-9-]{1,60}$/), z.number().int().min(1).max(100000)),
    book_from: isoDate,
    book_until: isoDate,
    stay_from: isoDate,
    stay_until: isoDate,
    with_code: z.boolean(),
    popup: z.boolean(),
    popup_repeat: z.enum(POPUP_REPEATS),
  })
  .refine((o) => Object.keys(o.prices).length > 0, { message: "no_prices" })
  .refine((o) => o.book_until >= o.book_from, { message: "book_dates" })
  .refine((o) => o.stay_until >= addDays(o.stay_from, o.nights - 1), { message: "stay_dates" });

const MAX_OFFERS = 50;
const CODES = ["no_prices", "book_dates", "stay_dates"];

/** The test version shares the hotel's real database: it saves nothing. */
const TEST = "This is the test version, so nothing was saved. | هذه نسخة تجريبية، لم يُحفظ شيء.";

async function write(list: Offer[], userId: string | null) {
  await updateSetting("offers", { list }, userId);
  for (const p of ["/offers", "/reservations/new"]) revalidatePath(p);
}

export async function saveOffer(input: unknown): Promise<ActionResult> {
  return runAction("offer.save", async () => {
    if (OFFERS_PREVIEW) return { ok: false, error: TEST };
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const parsed = OfferSchema.safeParse(input);
    if (!parsed.success) {
      const code = parsed.error.issues.map((i) => i.message).find((m) => CODES.includes(m));
      if (code) return { ok: false, error: code };
      throw parsed.error;
    }
    const list = (await getSettings()).offers.list;
    const before = list.find((o) => o.id === parsed.data.id) ?? null;
    if (parsed.data.id && !before) return { ok: false, error: "offer_not_found" };
    if (!before && list.length >= MAX_OFFERS) return { ok: false, error: "too_many_offers" };
    const offer: Offer = { ...parsed.data, id: before?.id ?? randomUUID() };
    await write(before ? list.map((o) => (o.id === offer.id ? offer : o)) : [...list, offer], actor.userId);
    await audit(actor, before ? "offer.update" : "offer.create", "bk_settings", offer.id, { from: before, to: offer });
    return { ok: true };
  });
}

const EnabledSchema = z.object({ id: z.string().uuid(), enabled: z.boolean() });

/** Off takes it off the website at once. Guests who booked with it keep their price. */
export async function setOfferEnabled(input: unknown): Promise<ActionResult> {
  return runAction("offer.set_enabled", async () => {
    if (OFFERS_PREVIEW) return { ok: false, error: TEST };
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const { id, enabled } = EnabledSchema.parse(input);
    const list = (await getSettings()).offers.list;
    if (!list.some((o) => o.id === id)) return { ok: false, error: "offer_not_found" };
    await write(list.map((o) => (o.id === id ? { ...o, enabled } : o)), actor.userId);
    await audit(actor, "offer.set_enabled", "bk_settings", id, { enabled });
    return { ok: true };
  });
}
