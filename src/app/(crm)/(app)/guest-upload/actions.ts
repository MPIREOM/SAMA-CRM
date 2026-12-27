"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff, FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { audit, type Actor } from "@/lib/bk/audit";
import { bookingsLeaving } from "@/lib/bk/guest-stays";
import { getSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { addDays } from "@/lib/booking-engine/pricing";
import { hasLeft, LEFT_DAYS, sharedNumbers, websiteMatch } from "@/lib/guest-upload/plan";
import { mobileOf } from "@/lib/guest-upload/report";
import { offersAnswer, type OffersAnswer } from "@/lib/marketing-consent";
import { logger } from "@/lib/logger";
import { runAction } from "@/components/admin/server";
import type { ActionResult } from "@/components/admin/shared";

// Every mutation: requireStaff → Zod → service-role write → audit → revalidate.
// Nothing here sends a message or emails the desk: the queue does, at its time.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const phone = z.string().regex(/^\+[1-9]\d{6,14}$/).nullable();
const key = z.string().min(1).max(300);
const uuid = z.string().uuid();

function revalidateAll() {
  for (const p of ["/guest-upload", "/messaging", "/contacts"]) revalidatePath(p);
}

const CheckSchema = z.object({
  guests: z.array(z.object({ key, name: z.string().min(1).max(120), checkIn: isoDate, checkOut: isoDate, phone })).max(1000),
});

export interface UploadCheck {
  /** Muscat's today on the server. */
  today: string;
  /** Already saved by an earlier upload: key → the number kept there. */
  saved: Record<string, string | null>;
  /** Taken off by the desk earlier. */
  removed: string[];
  /** On the website already: key → that booking. */
  website: Record<string, { ref: string; name: string; by: "phone" | "name" }>;
  /** Website bookings that left on the same days and that no guest in the file looks like. */
  websiteOnly: { ref: string; name: string }[];
  /** Numbers that belong to a company or the hotel, judging by earlier uploads. */
  shared: string[];
  /** Numbers whose guest has answered about offers already. */
  offers: Record<string, OffersAnswer>;
}

/** What the staff site knows about the guests of a file, before anything is saved. */
export async function checkUpload(input: unknown): Promise<ActionResult<UploadCheck>> {
  return runAction("guest_upload.check", async () => {
    await requireStaff(FRONT_DESK_ROLES);
    const { guests } = CheckSchema.parse(input);
    const admin = createAdminClient();
    const today = muscatToday();
    const phones = Array.from(new Set(guests.flatMap((g) => (g.phone ? [g.phone] : []))));
    const [known, earlier, bookings, settings] = await Promise.all([
      admin.from("bk_guest_stays").select("stay_key, phone, removed_at").gte("check_out", addDays(today, -LEFT_DAYS)),
      phones.length > 0
        ? admin.from("bk_guest_stays").select("file_phone, guest_name, check_in").in("file_phone", phones).gte("check_in", addDays(today, -365)).limit(2000)
        : Promise.resolve({ data: [], error: null }),
      bookingsLeaving(admin, addDays(today, -LEFT_DAYS), today),
      getSettings(),
    ]);
    if (known.error) return { ok: false, error: known.error.message };
    if (earlier.error) return { ok: false, error: earlier.error.message };

    const shared = sharedNumbers([
      ...guests.flatMap((g) => (g.phone ? [{ phone: g.phone, name: g.name, checkIn: g.checkIn }] : [])),
      ...(earlier.data ?? []).flatMap((e) => (e.file_phone ? [{ phone: e.file_phone, name: e.guest_name, checkIn: e.check_in }] : [])),
    ]);
    for (const own of [settings.contact.phone, settings.contact.whatsapp]) {
      const n = mobileOf(own);
      if (n) shared.add(n);
    }

    const kept = (known.data ?? []).flatMap((k) => (k.phone && !k.removed_at ? [k.phone] : []));
    const offers = await offersByNumber(admin, Array.from(new Set([...phones, ...kept])));

    const booked = bookings.map((b) => ({ ref: b.ref, name: b.guest_name, phone: b.guest_phone, checkIn: b.check_in, checkOut: b.check_out }));
    const days = guests.map((g) => g.checkOut).sort();
    const matched = new Set<string>();
    const website: UploadCheck["website"] = {};
    for (const g of guests) {
      const m = websiteMatch({ ...g, phone: g.phone && !shared.has(g.phone) ? g.phone : null }, booked);
      if (!m) continue;
      website[g.key] = { ref: m.ref, name: m.name, by: g.phone === m.phone ? "phone" : "name" };
      matched.add(m.ref);
    }
    return {
      ok: true,
      data: {
        today,
        saved: Object.fromEntries((known.data ?? []).filter((k) => !k.removed_at).map((k) => [k.stay_key, k.phone])),
        removed: (known.data ?? []).filter((k) => k.removed_at).map((k) => k.stay_key),
        website,
        websiteOnly: booked.filter((b) => b.checkOut >= days[0] && b.checkOut <= days[days.length - 1] && !matched.has(b.ref)).map(({ ref, name }) => ({ ref, name })),
        shared: Array.from(shared),
        offers,
      },
    };
  });
}

async function offersByNumber(admin: ReturnType<typeof createAdminClient>, phones: string[]): Promise<Record<string, OffersAnswer>> {
  const found: Record<string, OffersAnswer> = {};
  // In parts: the numbers travel in the address of the request.
  for (let i = 0; i < phones.length; i += 200) {
    const { data, error } = await admin.from("contacts").select("phone, consent, consent_source").in("phone", phones.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const c of data ?? []) {
      const answer = offersAnswer(c);
      if (answer !== "none") found[c.phone] = answer;
    }
  }
  return found;
}

const SaveSchema = z.object({
  guests: z
    .array(
      z.object({
        key,
        name: z.string().trim().min(1).max(120),
        checkIn: isoDate,
        checkOut: isoDate,
        room: z.string().max(20).nullable(),
        nationality: z.string().max(80).nullable(),
        company: z.string().max(120).nullable(),
        lang: z.enum(["en", "ar"]),
        phone,
        /** The desk typed or changed the number here. */
        phoneByDesk: z.boolean(),
        filePhone: phone,
        /** The guest told the desk they want offers; ticked by hand, one by one or several at once. */
        wantsOffers: z.boolean(),
      })
    )
    .max(1000),
});

export interface UploadResult {
  added: number;
  updated: number;
  /** Guests recorded as wanting offers, and those left alone because they opted out; null = could not be recorded. */
  offers: OffersResult | null;
}

export interface OffersResult {
  changed: number;
  refused: number;
}

async function recordOffers(actor: Actor, phones: string[], yes: boolean): Promise<OffersResult> {
  if (phones.length === 0) return { changed: 0, refused: 0 };
  const { data, error } = await createAdminClient().rpc("bk_front_desk_offers", {
    p_phones: phones,
    p_yes: yes,
    p_actor: actor.userId ?? undefined,
    p_actor_email: actor.email ?? undefined,
  });
  if (error) throw new Error(error.message);
  return data as unknown as OffersResult;
}

export async function saveUpload(input: unknown): Promise<ActionResult<UploadResult>> {
  return runAction("guest_upload.save", async () => {
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const data = SaveSchema.parse(input);
    const today = muscatToday();
    if (data.guests.some((g) => !hasLeft(g.checkOut, today))) return { ok: false, error: "not_left" };
    if (data.guests.some((g) => g.checkOut < g.checkIn)) return { ok: false, error: "invalid_dates" };
    const { data: result, error } = await createAdminClient().rpc("bk_save_guest_stays", {
      p_guests: data.guests.map((g) => ({
        stay_key: g.key,
        guest_name: g.name,
        phone: g.phone,
        phone_by_desk: g.phoneByDesk,
        file_phone: g.filePhone,
        nationality: g.nationality,
        preferred_lang: g.lang,
        room_number: g.room,
        company: g.company,
        check_in: g.checkIn,
        check_out: g.checkOut,
      })),
      p_actor: actor.userId ?? undefined,
    });
    if (error) return { ok: false, error: error.message };
    const { added, updated } = result as unknown as UploadResult;
    const counts = { added, updated };
    await audit(actor, "guest_upload.save", "bk_guest_stays", null, { day: today, ...counts, with_number: data.guests.filter((g) => g.phone).length });
    // The guests are saved by now: a failure here is told, never as "nothing was saved".
    let offers: OffersResult | null = null;
    try {
      offers = await recordOffers(actor, data.guests.flatMap((g) => (g.wantsOffers && g.phone ? [g.phone] : [])), true);
    } catch (e) {
      logger.error("guest_upload.save", "offers not recorded", { error: (e as Error).message });
    }
    revalidateAll();
    return { ok: true, data: { ...counts, offers } };
  });
}

const UpdateSchema = z.object({ id: uuid, phone: z.string().trim().max(30), checkOut: isoDate, lang: z.enum(["en", "ar"]) });

export async function updateStay(input: unknown): Promise<ActionResult> {
  return runAction("guest_upload.update", async () => {
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const data = UpdateSchema.parse(input);
    const number = data.phone ? mobileOf(data.phone) : null;
    if (data.phone && !number) return { ok: false, error: "invalid_phone" };
    const admin = createAdminClient();
    const { data: before, error: readError } = await admin.from("bk_guest_stays").select("phone, phone_by_desk, check_in, check_out").eq("id", data.id).maybeSingle();
    if (readError) return { ok: false, error: readError.message };
    if (!before) return { ok: false, error: "Guest not found." };
    if (data.checkOut < before.check_in) return { ok: false, error: "invalid_dates" };
    const { error } = await admin
      .from("bk_guest_stays")
      .update({ phone: number, phone_by_desk: before.phone_by_desk || number !== before.phone, check_out: data.checkOut, preferred_lang: data.lang })
      .eq("id", data.id);
    if (error) return { ok: false, error: error.message };
    await audit(actor, "guest_upload.update", "bk_guest_stays", data.id, { phone_changed: number !== before.phone, check_out: { from: before.check_out, to: data.checkOut } });
    revalidateAll();
    return { ok: true };
  });
}

const OffersSchema = z.object({ yes: z.array(phone.unwrap()).max(2000), takeBack: z.array(phone.unwrap()).max(2000) });

/** Saved guests who told the desk they want offers, and ticks made by mistake. The audit line per guest is written with the answer. */
export async function saveOffers(input: unknown): Promise<ActionResult<OffersResult>> {
  return runAction("guest_upload.offers", async () => {
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const { yes, takeBack } = OffersSchema.parse(input);
    const back = await recordOffers(actor, takeBack, false);
    const said = await recordOffers(actor, yes, true);
    revalidateAll();
    return { ok: true, data: { changed: back.changed + said.changed, refused: said.refused } };
  });
}

/** Off the list, and no message. The row is kept so that the next upload does not bring the guest back. */
export async function removeStay(input: unknown): Promise<ActionResult> {
  return runAction("guest_upload.remove", async () => {
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const { id } = z.object({ id: uuid }).parse(input);
    const { error } = await createAdminClient().from("bk_guest_stays").update({ removed_at: new Date().toISOString() }).eq("id", id);
    if (error) return { ok: false, error: error.message };
    await audit(actor, "guest_upload.remove", "bk_guest_stays", id, {});
    revalidateAll();
    return { ok: true };
  });
}
