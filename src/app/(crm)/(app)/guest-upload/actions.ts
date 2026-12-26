"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff, FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { audit } from "@/lib/bk/audit";
import { bookingsArriving } from "@/lib/bk/guest-stays";
import { getSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { addDays } from "@/lib/booking-engine/pricing";
import { sharedNumbers, websiteMatch } from "@/lib/guest-upload/plan";
import { mobileOf } from "@/lib/guest-upload/report";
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
  guests: z.array(z.object({ key, name: z.string().min(1).max(120), checkIn: isoDate, phone })).max(400),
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
  /** Website bookings arriving today that no guest in the file looks like. */
  websiteOnly: { ref: string; name: string }[];
  /** Numbers that belong to a company or the hotel, judging by earlier uploads. */
  shared: string[];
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
      admin.from("bk_guest_stays").select("stay_key, phone, removed_at").eq("check_in", today),
      phones.length > 0
        ? admin.from("bk_guest_stays").select("file_phone, guest_name, check_in").in("file_phone", phones).gte("check_in", addDays(today, -365)).limit(2000)
        : Promise.resolve({ data: [], error: null }),
      bookingsArriving(admin, today),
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

    const arrivals = bookings.map((b) => ({ ref: b.ref, name: b.guest_name, phone: b.guest_phone, check_in: b.check_in }));
    const matched = new Set<string>();
    const website: UploadCheck["website"] = {};
    for (const g of guests) {
      const m = websiteMatch({ name: g.name, phone: g.phone && !shared.has(g.phone) ? g.phone : null }, arrivals) as (typeof arrivals)[number] | null;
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
        websiteOnly: arrivals.filter((a) => a.check_in === today && !matched.has(a.ref)).map(({ ref, name }) => ({ ref, name })),
        shared: Array.from(shared),
      },
    };
  });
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
      })
    )
    .max(400),
  /** Guests of other days in the file: only the departure date of one saved earlier is used. */
  departures: z.array(z.object({ key, checkOut: isoDate })).max(3000),
});

export interface UploadResult {
  added: number;
  updated: number;
  /** Saved on an earlier day, leaving on another date than before. */
  moved: number;
}

export async function saveUpload(input: unknown): Promise<ActionResult<UploadResult>> {
  return runAction("guest_upload.save", async () => {
    const { actor } = await requireStaff(FRONT_DESK_ROLES);
    const data = SaveSchema.parse(input);
    const today = muscatToday();
    if (data.guests.some((g) => g.checkIn !== today)) return { ok: false, error: "not_today" };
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
      p_departures: data.departures.map((d) => ({ stay_key: d.key, check_out: d.checkOut })),
      p_actor: actor.userId ?? undefined,
    });
    if (error) return { ok: false, error: error.message };
    const counts = result as unknown as UploadResult;
    await audit(actor, "guest_upload.save", "bk_guest_stays", null, { day: today, ...counts, with_number: data.guests.filter((g) => g.phone).length });
    revalidateAll();
    return { ok: true, data: counts };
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
