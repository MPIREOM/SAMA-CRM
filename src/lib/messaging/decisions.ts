// Pure decision logic for the dispatcher (unit-tested, no I/O).
import type { AllSettings } from "@/lib/bk/types";
import { groupSpeaker, type GroupRow } from "@/lib/booking-engine/groups";
import { nextRetryAt } from "@/lib/booking-engine/dates";
import type { BkBooking, BkScheduledMessage } from "@/lib/database.types";
import { muscatDateTime, muscatToday } from "@/lib/booking-engine/dates";
import { canReceiveWhatsAppMarketing } from "@/lib/phone";
import { CHANNEL_GUEST_KINDS, isMarketingMessage } from "./types";

/** Minimal shapes so tests (and callers) don't need full rows. */
export type SkipBooking = Pick<BkBooking, "status" | "guest_email" | "guest_phone" | "check_in"> & {
  id?: string;
  /** Booking.com and the like; null for the hotel's own bookings. */
  channel?: string | null;
  /** Rooms booked together with this one, itself included. */
  group?: GroupRow[];
};
export type SkipRow = Pick<BkScheduledMessage, "channel" | "kind">;
export type SkipSettings = Pick<AllSettings["messaging"], "email_enabled" | "whatsapp_enabled">;

export type SkipDecision = { skip: true; reason: string } | { skip: false };

/** Marketing consent of the guest's CRM contact (`contacts.consent`); null when unknown or no contact. */
export interface SkipConsent {
  marketing: boolean | null;
  /** contacts.market — WhatsApp marketing goes to Oman and GCC numbers only. */
  market?: string | null;
}

/** The check-in day guide is never sent later than this, Muscat time. */
export const CHECK_IN_DAY_LATEST = "22:00";

export const INACTIVE_BOOKING_STATUSES = new Set(["cancelled", "no_show"]);

/**
 * Why a scheduled message should NOT go out. Order matters: a cancelled
 * booking beats missing marketing consent beats a disabled channel beats a
 * missing address, so the reason staff read is the most fundamental one.
 */
export function shouldSkip(
  booking: SkipBooking | null | undefined,
  settings: { messaging: SkipSettings },
  row: SkipRow,
  consent: SkipConsent = { marketing: null },
  now: Date = new Date()
): SkipDecision {
  if (!booking) return { skip: true, reason: "booking_not_found" };
  if (INACTIVE_BOOKING_STATUSES.has(booking.status)) return { skip: true, reason: `booking_${booking.status}` };
  // Several rooms in one booking get each message once, from one of them.
  if (booking.group) {
    const speaker = groupSpeaker(booking.group, row.kind);
    if (speaker && speaker.id !== booking.id) return { skip: true, reason: "sent_with_group" };
  }
  // The channel confirmed the booking on its own terms; the hotel's confirmation and emails speak of the website's.
  if (booking.channel) {
    if (row.channel !== "whatsapp" || !CHANNEL_GUEST_KINDS.some((k) => k === row.kind)) return { skip: true, reason: "channel_booking" };
    // The desk may copy a booking after the guest has come.
    if (row.kind === "pre_arrival" && (booking.check_in < muscatToday(now) || booking.status === "checked_in" || booking.status === "checked_out")) {
      return { skip: true, reason: "already_arrived" };
    }
  }
  // "Your stay starts today" is only true on that day (late retry, moved dates).
  if (row.kind === "check_in_day" && (booking.check_in !== muscatToday(now) || now >= muscatDateTime(booking.check_in, CHECK_IN_DAY_LATEST))) {
    return { skip: true, reason: "not_check_in_day" };
  }
  // Marketing content goes out only with marketing consent — the promise made
  // on /terms. Unknown counts as no. On WhatsApp only to Oman and GCC numbers.
  if (isMarketingMessage(row.kind, row.channel)) {
    if (consent.marketing !== true) return { skip: true, reason: "no_marketing_consent" };
    if (row.channel === "whatsapp" && !canReceiveWhatsAppMarketing(consent.market ?? null)) return { skip: true, reason: "market_not_allowed" };
  }
  if (row.channel === "email") {
    if (!settings.messaging.email_enabled) return { skip: true, reason: "email_disabled" };
    if (!booking.guest_email || !booking.guest_email.trim()) return { skip: true, reason: "no_email" };
    return { skip: false };
  }
  if (row.channel === "whatsapp") {
    if (!settings.messaging.whatsapp_enabled) return { skip: true, reason: "whatsapp_disabled" };
    if (!booking.guest_phone || !booking.guest_phone.trim()) return { skip: true, reason: "no_phone" };
    return { skip: false };
  }
  return { skip: true, reason: `unknown_channel_${row.channel}` };
}

export type RetryDecision = { status: "pending"; send_at: Date } | { status: "failed"; send_at: null };

/**
 * After a failed attempt: retry with backoff or give up.
 * `attempts` = attempts made so far INCLUDING the one that just failed.
 * Backoff (nextRetryAt): 1st failure → +5 min, 2nd → +30 min, 3rd → +3 h,
 * 4th → failed. Non-retryable errors fail immediately.
 */
export function decideRetry(attempts: number, retryable: boolean, now: Date = new Date()): RetryDecision {
  if (!retryable) return { status: "failed", send_at: null };
  const at = nextRetryAt(Math.max(0, attempts - 1), now);
  return at ? { status: "pending", send_at: at } : { status: "failed", send_at: null };
}

/** `sending` rows older than this are considered orphaned (crashed worker) and unlocked. */
export const STALE_LOCK_MINUTES = 10;

export function staleLockCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - STALE_LOCK_MINUTES * 60_000);
}
