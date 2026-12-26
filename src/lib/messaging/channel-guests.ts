import "server-only";

// Messages for guests who booked on a channel (Booking.com, …) and were added
// by the desk. The channel already confirmed the booking on its own terms, and
// the hotel's confirmation speaks of the website's (pay at the hotel, change by
// replying), so it is never scheduled. Email is left out: the channel's
// addresses are relays and the emails link to the website booking.

import { createAdminClient } from "@/lib/supabase/admin";
import type { BkBooking } from "@/lib/database.types";
import { muscatToday } from "@/lib/booking-engine/dates";
import { CHANNEL_GUEST_KINDS } from "./types";

export type ChannelGuest = Pick<
  BkBooking,
  "id" | "status" | "contact_id" | "guest_name" | "guest_phone" | "guest_email" | "preferred_lang" | "nationality" | "check_in" | "check_out"
>;

/**
 * Keep the guest as a contact and queue the hotel's WhatsApp messages. Does
 * nothing without a phone number or once the stay is over, and never queues a
 * message twice. Returns how many kinds are queued for the booking.
 */
export async function scheduleChannelGuestMessages(b: ChannelGuest, now: Date = new Date()): Promise<number> {
  if (!b.guest_phone.trim() || b.status === "cancelled" || b.status === "no_show") return 0;
  const admin = createAdminClient();
  if (!b.contact_id) {
    const { data, error } = await admin.rpc("bk_upsert_contact", {
      p_name: b.guest_name,
      p_phone: b.guest_phone,
      p_email: b.guest_email ?? "",
      p_lang: b.preferred_lang,
      p_nationality: b.nationality ?? "",
    });
    if (error) throw new Error(error.message);
    const linked = await admin.from("bk_bookings").update({ contact_id: data }).eq("id", b.id);
    if (linked.error) throw new Error(linked.error.message);
  }
  if (b.check_out < muscatToday(now)) return 0;
  const rows = await Promise.all(
    CHANNEL_GUEST_KINDS.map(async (kind) => {
      const { data, error } = await admin.rpc("bk_send_at", { p_kind: kind, p_check_in: b.check_in, p_check_out: b.check_out });
      if (error) throw new Error(error.message);
      return { booking_id: b.id, channel: "whatsapp", kind, send_at: data, status: "pending" };
    })
  );
  const { error } = await admin.from("bk_scheduled_messages").upsert(rows, { onConflict: "booking_id,channel,kind", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return rows.length;
}
