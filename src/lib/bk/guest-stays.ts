import "server-only";

// Guests copied from the hotel's front-desk system (bk_guest_stays, migration
// 0022). Not bookings: they hold no room and have no price. That system lists a
// guest once they have checked out, so every one of them has left (0025).

import { createAdminClient } from "@/lib/supabase/admin";
import type { BkGuestStay } from "@/lib/database.types";
import { muscatToday } from "@/lib/booking-engine/dates";
import { addDays } from "@/lib/booking-engine/pricing";
import { LEFT_DAYS } from "@/lib/guest-upload/plan";
import type { GroupRow } from "@/lib/booking-engine/groups";
import type { BookingWithRelations } from "./bookings";

type Admin = ReturnType<typeof createAdminClient>;

/** Shown to the templates and the skip rules as the booking's channel: these guests did not book with the hotel's website. */
export const FRONT_DESK_CHANNEL = "front_desk";
/** The same message goes to one number once in this many days, however many stays carry it. */
export const REPEAT_DAYS = 30;
const LIVE = ["pending", "confirmed", "checked_in", "checked_out"];

export async function getGuestStay(admin: Admin, id: string): Promise<BkGuestStay | null> {
  const { data, error } = await admin.from("bk_guest_stays").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`guest stay read failed: ${error.message}`);
  return data ?? null;
}

/** The stay in the shape the message templates read. Money and room stay empty: no message to these guests names them. */
export function stayAsBooking(s: BkGuestStay): BookingWithRelations {
  return {
    id: s.id,
    ref: "",
    contact_id: s.contact_id,
    guest_name: s.guest_name,
    guest_phone: s.phone ?? "",
    guest_email: null,
    nationality: s.nationality,
    preferred_lang: s.preferred_lang,
    room_type_id: "",
    room_id: null,
    check_in: s.check_in,
    check_out: s.check_out,
    nights: null,
    adults: 1,
    children: 0,
    status: s.removed_at ? "cancelled" : "confirmed",
    nightly_rates: [],
    room_subtotal_omr: 0,
    discount_omr: 0,
    service_charge_omr: 0,
    tourism_fee_omr: 0,
    municipality_fee_omr: 0,
    vat_omr: 0,
    total_omr: 0,
    addons_omr: 0,
    promo_code: null,
    special_requests: null,
    internal_notes: null,
    source: "staff",
    created_by: s.created_by,
    cancelled_at: s.removed_at,
    cancel_reason: null,
    checked_in_at: null,
    checked_out_at: null,
    created_at: s.created_at,
    updated_at: s.updated_at,
    bed_preference: null,
    channel: FRONT_DESK_CHANNEL,
    channel_ref: null,
    channel_total_omr: null,
    group_id: null,
    group_no: null,
    room_type: null,
    room: null,
  };
}

/** Rooms this number has at the same time (or straight after): the guest gets each message once for all of them. */
export async function staysTogether(admin: Admin, s: BkGuestStay): Promise<GroupRow[]> {
  if (!s.phone) return [];
  const { data, error } = await admin
    .from("bk_guest_stays")
    .select("id, check_in, check_out")
    .eq("phone", s.phone)
    .is("removed_at", null)
    .lte("check_in", s.check_out)
    .gte("check_out", s.check_in)
    .order("id");
  if (error) throw new Error(`guest stays read failed: ${error.message}`);
  return (data ?? []).map((r) => ({ id: r.id, status: "confirmed", check_in: r.check_in, check_out: r.check_out }));
}

/** Why this guest should not get the message although the stay itself is fine; null = send. */
export async function alreadyReached(admin: Admin, s: BkGuestStay, kind: string, now: Date = new Date()): Promise<"website_booking" | "sent_recently" | null> {
  if (!s.phone) return null;
  const [own, sent] = await Promise.all([
    // Booked on the website too: that booking has its own messages.
    admin.from("bk_bookings").select("id").eq("guest_phone", s.phone).in("status", LIVE).lte("check_in", s.check_out).gte("check_out", s.check_in).limit(1),
    admin
      .from("bk_message_log")
      .select("id")
      .eq("recipient", s.phone)
      .eq("channel", "whatsapp")
      .eq("kind", kind)
      .eq("status", "sent")
      .gte("created_at", new Date(now.getTime() - REPEAT_DAYS * 86_400_000).toISOString())
      .limit(1),
  ]);
  for (const r of [own, sent]) if (r.error) throw new Error(`guest stay check failed: ${r.error.message}`);
  if ((own.data ?? []).length > 0) return "website_booking";
  return (sent.data ?? []).length > 0 ? "sent_recently" : null;
}

/** Website (and staff) bookings that left between two days; a day either side, as the two systems may differ by one. */
export async function bookingsLeaving(admin: Admin, from: string, to: string) {
  const { data, error } = await admin
    .from("bk_bookings")
    .select("id, ref, guest_name, guest_phone, check_in, check_out")
    .in("status", LIVE)
    .gte("check_out", addDays(from, -1))
    .lte("check_out", addDays(to, 1))
    .order("check_in");
  if (error) throw new Error(`bookings read failed: ${error.message}`);
  return data ?? [];
}

export interface SavedStay extends BkGuestStay {
  /** The thank-you's row in the queue; null when none was ever queued. */
  thank_you: { status: string; send_at: string; last_error: string | null } | null;
}

/** Guests who left in the last days, as many as an upload takes. */
export async function currentStays(admin: Admin, now: Date = new Date()): Promise<SavedStay[]> {
  const { data, error } = await admin
    .from("bk_guest_stays")
    .select("*, messages:bk_scheduled_messages(kind, status, send_at, last_error)")
    .is("removed_at", null)
    .gte("check_out", addDays(muscatToday(now), -LEFT_DAYS))
    .order("check_out", { ascending: false })
    .order("room_number")
    .limit(500);
  if (error) throw new Error(`guest stays read failed: ${error.message}`);
  return (data ?? []).map(({ messages, ...stay }) => ({ ...stay, thank_you: messages.find((m) => m.kind === "post_stay") ?? null }));
}
