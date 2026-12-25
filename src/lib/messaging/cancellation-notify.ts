import "server-only";

// ---------------------------------------------------------------------------
// Emails about a booking the guest cancelled on the website.
//
//   notifyCancellation(id)         — called by the manage page once the
//                                    database has accepted the cancellation:
//                                    one email to the guest, one alert to the
//                                    desk's addresses
//   notifyPendingCancellations()   — cron safety net (/api/cron/dispatch):
//                                    retries a send that failed
//
// A cancellation made by staff in the back office sends nothing. Rooms of one
// booking that the guest cancelled in one step share one email, logged on the
// first of them; a room cancelled later gets an email of its own.
//
// bk_message_log is the ledger, as for the new-booking alert (kinds
// `cancellation` and `staff_cancellation`): an address with a `sent` row is
// never written to again for that booking. Each send also carries a Resend
// idempotency key, so a retry after an unclear answer cannot arrive twice.
// The catch-up only looks at bookings that already have a row here: it never
// writes about a cancellation made by staff or from before this existed.
// Nothing in here throws: a failed email must never fail the cancellation.
// ---------------------------------------------------------------------------

import { getBookingById, type BookingWithRelations } from "@/lib/bk/bookings";
import { cancelledTogether, groupRef } from "@/lib/booking-engine/groups";
import { getSettings } from "@/lib/bk/settings";
import type { AllSettings } from "@/lib/bk/types";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured } from "./providers/email";
import {
  alertRecipients,
  CATCH_UP_BATCH,
  CATCH_UP_MAX_AGE_MS,
  CATCH_UP_MIN_AGE_MS,
  CATCH_UP_SCAN,
  claimCatchUpLock,
  deliver,
  emptyLedger,
  owed,
  readLog,
} from "./staff-notify";
import { buildContext } from "./templates";
import { buildCancellation } from "./templates/cancellation";
import { buildStaffCancellation } from "./templates/staff-cancellation";
import { toLocale } from "./types";

export const GUEST_CANCELLATION_KIND = "cancellation";
export const STAFF_CANCELLATION_KIND = "staff_cancellation";
export const CANCELLATION_LOCK_KEY = "cancellation_cron";

const SCOPE = "messaging.cancellation";

type Admin = ReturnType<typeof createAdminClient>;
type Audience = "guest" | "desk";

export type CancellationStatus = "sent" | "failed" | "stubbed" | "nothing_to_send" | "error";

export interface CancellationResult {
  guest: CancellationStatus;
  desk: CancellationStatus;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const KIND: Record<Audience, string> = { guest: GUEST_CANCELLATION_KIND, desk: STAFF_CANCELLATION_KIND };

function recipientsFor(audience: Audience, booking: Pick<BookingWithRelations, "guest_email">, settings: AllSettings): string[] {
  if (audience === "desk") return settings.messaging.notify_new_booking ? alertRecipients(settings) : [];
  const email = (booking.guest_email ?? "").trim();
  return settings.messaging.email_enabled && email ? [email] : [];
}

/** Copy of the guest's email in the CRM inbox, as for the other guest messages. */
async function mirrorToInbox(admin: Admin, booking: BookingWithRelations, body: string, messageId: string | null): Promise<void> {
  const { error } = await admin.from("messages").insert({
    contact_id: booking.contact_id,
    booking_id: booking.id,
    direction: "outbound",
    channel: "email",
    status: "sent",
    body,
    provider_msg_id: messageId,
    sent_at: new Date().toISOString(),
  });
  if (error) logger.warn(SCOPE, "CRM messages insert failed", { error: error.message, booking_id: booking.id });
}

async function notifyOne(admin: Admin, audience: Audience, booking: BookingWithRelations, settings: AllSettings): Promise<CancellationStatus> {
  try {
    const kind = KIND[audience];
    const ledger = (await readLog(admin, [booking.id], kind)).get(booking.id) ?? emptyLedger(false);
    const recipients = owed(recipientsFor(audience, booking, settings), ledger);
    if (recipients.length === 0) return "nothing_to_send";

    const locale = audience === "guest" ? toLocale(booking.preferred_lang) : "en";
    const ctx = buildContext(booking, settings, locale);
    const built = audience === "guest" ? buildCancellation(ctx, locale) : buildStaffCancellation(ctx);
    const r = await deliver(admin, booking.id, recipients, built, { ref: groupRef(booking) }, {
      kind,
      idempotencyKey: (to) => `${kind}/${booking.id}/${to.toLowerCase()}`,
    });
    if (audience === "guest" && r.sent.length > 0) await mirrorToInbox(admin, booking, built.text, r.messageId);
    return r.failed.length > 0 ? "failed" : r.sent.length > 0 ? "sent" : "stubbed";
  } catch (e) {
    logger.error(SCOPE, "send failed", { audience, booking_id: booking.id, error: errorMessage(e) });
    return "error";
  }
}

/** Tell the guest and the desk about one booking the guest has cancelled. Never throws. */
export async function notifyCancellation(bookingId: string): Promise<CancellationResult> {
  try {
    const [settings, asked] = await Promise.all([getSettings(), getBookingById(bookingId)]);
    if (!asked || asked.status !== "cancelled") return { guest: "nothing_to_send", desk: "nothing_to_send" };
    const booking: BookingWithRelations = { ...cancelledTogether(asked)[0], group: asked.group };
    const admin = createAdminClient();
    const [guest, desk] = await Promise.all([notifyOne(admin, "guest", booking, settings), notifyOne(admin, "desk", booking, settings)]);
    logger.info(SCOPE, "done", { booking_id: bookingId, ref: booking.ref, guest, desk });
    return { guest, desk };
  } catch (e) {
    logger.error(SCOPE, "notifyCancellation failed", { booking_id: bookingId, error: errorMessage(e) });
    return { guest: "error", desk: "error" };
  }
}

export interface CancellationCatchUp {
  checked: number;
  retried: number;
  failed: number;
  locked: boolean;
  error: string | null;
}

/** Cron safety net: cancellations of the last 48 h with a send that failed are tried again (three times per address at most). */
export async function notifyPendingCancellations(now: Date = new Date()): Promise<CancellationCatchUp> {
  const summary: CancellationCatchUp = { checked: 0, retried: 0, failed: 0, locked: false, error: null };
  try {
    if (!emailConfigured()) return summary;
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("bk_bookings")
      .select("id, guest_email")
      .eq("status", "cancelled")
      .gte("cancelled_at", new Date(now.getTime() - CATCH_UP_MAX_AGE_MS).toISOString())
      .lte("cancelled_at", new Date(now.getTime() - CATCH_UP_MIN_AGE_MS).toISOString())
      .order("cancelled_at", { ascending: true })
      .limit(CATCH_UP_SCAN);
    if (error) throw new Error(`bookings read failed: ${error.message}`);
    const bookings = (data ?? []) as Pick<BookingWithRelations, "id" | "guest_email">[];
    summary.checked = bookings.length;
    if (bookings.length === 0) return summary;

    const settings = await getSettings();
    const ids = bookings.map((b) => b.id);
    const [guestLog, deskLog] = await Promise.all([readLog(admin, ids, KIND.guest), readLog(admin, ids, KIND.desk)]);
    const due = bookings.filter((b) => {
      const guest = guestLog.get(b.id);
      const desk = deskLog.get(b.id);
      if (!guest && !desk) return false; // cancelled by staff, or before these emails existed
      return (
        owed(recipientsFor("guest", b, settings), guest ?? emptyLedger(false)).length > 0 ||
        owed(recipientsFor("desk", b, settings), desk ?? emptyLedger(false)).length > 0
      );
    });
    if (due.length === 0) return summary;
    if (!(await claimCatchUpLock(admin, now, CANCELLATION_LOCK_KEY))) return { ...summary, locked: true };

    for (const b of due.slice(0, CATCH_UP_BATCH)) {
      const r = await notifyCancellation(b.id);
      summary.retried++;
      if ([r.guest, r.desk].some((s) => s === "failed" || s === "error")) summary.failed++;
    }
    logger.info(SCOPE, "catch-up done", { ...summary });
  } catch (e) {
    summary.error = errorMessage(e);
    logger.error(SCOPE, "notifyPendingCancellations failed", { error: summary.error });
  }
  return summary;
}
