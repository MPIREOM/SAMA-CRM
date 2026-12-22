import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingWithRelations } from "@/lib/bk/bookings";
import { createFakeAdmin, type FakeAdmin, type FakeTables } from "./fake-admin";
import { buildContext, sampleBooking, SAMPLE_SETTINGS } from "../templates";
import { buildCancellation, cancelledInFreePeriod } from "../templates/cancellation";
import { buildStaffCancellation } from "../templates/staff-cancellation";
import type { Locale } from "../types";

vi.mock("server-only", () => ({}));

let admin: FakeAdmin;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));

const bookings = new Map<string, BookingWithRelations | null>();
vi.mock("@/lib/bk/bookings", () => ({ getBookingById: vi.fn(async (id: string) => bookings.get(id) ?? null) }));

const settings = { ...SAMPLE_SETTINGS, messaging: { ...SAMPLE_SETTINGS.messaging } };
const getSettings = vi.fn(async () => settings);
vi.mock("@/lib/bk/settings", () => ({ getSettings: () => getSettings() }));

const sendGuestEmail = vi.fn();
let configured = true;
vi.mock("../providers/email", () => ({
  sendGuestEmail: (...args: unknown[]) => sendGuestEmail(...args),
  emailConfigured: () => configured,
}));

import { CANCELLATION_LOCK_KEY, GUEST_CANCELLATION_KIND, notifyCancellation, notifyPendingCancellations, STAFF_CANCELLATION_KIND } from "../cancellation-notify";
import { CATCH_UP_LOCK_TTL_MS, MAX_STAFF_ALERT_FAILURES } from "../staff-notify";

const B1 = "00000000-0000-4000-8000-000000000001";
const DESK = "reservations@samahotel.net";
const OPS = "operations@samahotel.net";
const GUEST = "guest@example.com";
const ok = { ok: true, stubbed: false, messageId: "em_1", error: null, reason: null, retryable: false, fallback_sender: false };
const down = { ok: false, stubbed: false, messageId: null, error: "Resend 500", reason: "resend_5xx", retryable: true, fallback_sender: false };

let tables: FakeTables;

/** The sample stay (17–19 Sep 2026) after bk_cancel_booking: status, time, reason, add-ons. */
function cancelled(over: Partial<BookingWithRelations> = {}, locale: Locale = "en"): BookingWithRelations {
  const b = sampleBooking(locale);
  return {
    ...b,
    id: B1,
    status: "cancelled",
    cancelled_at: "2026-09-10T08:30:00Z",
    cancel_reason: "guest",
    addons: b.addons?.map((a) => ({ ...a, status: "cancelled" as const })),
    ...over,
  };
}
const ctx = (over: Partial<BookingWithRelations> = {}, locale: Locale = "en") => buildContext(cancelled(over, locale), settings, locale);
const sentTo = () => (sendGuestEmail.mock.calls as string[][]).map((c) => c[0]).sort();
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
function put(over: Partial<BookingWithRelations> = {}) {
  const b = cancelled(over);
  bookings.set(b.id, b);
  tables.bk_bookings!.push({ id: b.id, status: b.status, guest_email: b.guest_email, cancelled_at: b.cancelled_at });
}

beforeEach(() => {
  tables = { bk_scheduled_messages: [], bk_message_log: [], messages: [], contacts: [], bk_bookings: [], bk_settings: [] };
  admin = createFakeAdmin(tables);
  bookings.clear();
  settings.messaging.notify_new_booking = true;
  settings.messaging.email_enabled = true;
  settings.messaging.notify_email = `${DESK}, ${OPS}`;
  configured = true;
  sendGuestEmail.mockReset().mockResolvedValue(ok);
});

describe("guest cancellation email", () => {
  it("says the booking is cancelled, with the reference, dates and room, in English and Arabic", () => {
    const en = buildCancellation(ctx(), "en");
    expect(en.subject).toBe("Booking cancelled — SAMA-26-K7P3QX · Sama Hotel, Jabal Al Akhdar");
    for (const part of ["Your booking is cancelled", "SAMA-26-K7P3QX", "Thursday 17 September 2026", "Saturday 19 September 2026", "2 nights", "on Thursday 10 September 2026", "APEX Zipline × 2"]) {
      expect(en.html).toContain(part);
      expect(en.text).toContain(part);
    }
    expect(en.html).toContain("/en/rooms");
    const ar = buildCancellation(ctx({}, "ar"), "ar");
    expect(ar.html).toContain('dir="rtl"');
    for (const part of ["تم إلغاء حجزكم", "17 سبتمبر 2026", "SAMA-26-K7P3QX"]) expect(ar.html).toContain(part);
    expect(ar.html).toContain("/ar/rooms");
  });

  it("promises no fee only for a website booking cancelled inside the saved free period", () => {
    const free = "No cancellation fee";
    // Check-in 17 Sep 14:00 Muscat = 10:00 UTC, so the free period ends 15 Sep 10:00 UTC.
    expect(cancelledInFreePeriod(ctx({ cancelled_at: "2026-09-15T10:00:00Z" }))).toBe(true);
    expect(cancelledInFreePeriod(ctx({ cancelled_at: "2026-09-15T10:00:01Z" }))).toBe(false);
    expect(buildCancellation(ctx(), "en").text).toContain(free);
    const late = buildCancellation(ctx({ cancelled_at: "2026-09-16T10:00:00Z" }), "en").text;
    expect(late).not.toContain(free);
    expect(late).toContain(settings.cancellation.policy_en);
    expect(buildCancellation(ctx({ source: "staff" }), "en").text).not.toContain(free);
  });

  it("never mentions a refund, and keeps the guest's own reason out", () => {
    const { html, text } = buildCancellation(ctx({ cancel_reason: "Found a cheaper place" }), "en");
    expect(`${html}${text}`).not.toMatch(/refund|cheaper/i);
  });
});

describe("desk cancellation alert", () => {
  it("has the guest's contact details, room, dates, reason and that the room is open again", () => {
    const { subject, html, text } = buildStaffCancellation(ctx({ cancel_reason: "Road <closed>" }));
    expect(subject).toBe("Cancelled by the guest SAMA-26-K7P3QX · Deluxe Room — Mountain & Sunset View · 17–19 Sep 2026");
    for (const part of ["Ahmed Al Nabhani", "+96899123456", GUEST, "The room is open to book again", "10 Sep 2026, 12:30 (Muscat time)", "17–19 Sep 2026", "APEX Zipline × 2"]) {
      expect(html).toContain(part);
      expect(text).toContain(part);
    }
    expect(html).toContain("Road &lt;closed&gt;");
    expect(html).toContain(`/reservations/${B1}`);
  });

  it("shows no reason when the guest left it empty, and says so when the guest gets no email", () => {
    expect(buildStaffCancellation(ctx()).text).toContain("Reason given: none.");
    expect(buildStaffCancellation(ctx({ guest_email: null })).text).toContain("The guest is not getting an email about it.");
  });
});

describe("notifyCancellation", () => {
  it("writes once to the guest and once to each desk address, and logs it", async () => {
    put();
    expect(await notifyCancellation(B1)).toEqual({ guest: "sent", desk: "sent" });
    expect(sentTo()).toEqual([GUEST, OPS, DESK].sort());
    expect(tables.bk_message_log.map((l) => `${l.kind} ${l.recipient} ${l.status}`).sort()).toEqual([
      `${GUEST_CANCELLATION_KIND} ${GUEST} sent`,
      `${STAFF_CANCELLATION_KIND} ${OPS} sent`,
      `${STAFF_CANCELLATION_KIND} ${DESK} sent`,
    ]);
    expect(tables.messages).toHaveLength(1);
    const keys = sendGuestEmail.mock.calls.map((c) => (c[4] as { idempotencyKey: string }).idempotencyKey);
    expect(new Set(keys).size).toBe(3);

    sendGuestEmail.mockClear();
    expect(await notifyCancellation(B1)).toEqual({ guest: "nothing_to_send", desk: "nothing_to_send" });
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("uses the booking's saved language", async () => {
    put({ preferred_lang: "ar" });
    await notifyCancellation(B1);
    const guest = (sendGuestEmail.mock.calls as string[][]).find((c) => c[0] === GUEST)!;
    expect(guest[1]).toContain("تم إلغاء حجزكم");
  });

  it("sends nothing for a booking that is not cancelled", async () => {
    put({ status: "confirmed" });
    await notifyCancellation(B1);
    await notifyCancellation("missing");
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("respects the switches and a missing guest address", async () => {
    put({ guest_email: null });
    settings.messaging.notify_new_booking = false;
    expect(await notifyCancellation(B1)).toEqual({ guest: "nothing_to_send", desk: "nothing_to_send" });
  });

  it("never throws, and one failing email does not hold back the other", async () => {
    put();
    sendGuestEmail.mockImplementation(async (to: string) => {
      if (to === GUEST) throw new Error("boom");
      return ok;
    });
    expect(await notifyCancellation(B1)).toEqual({ guest: "error", desk: "sent" });
    getSettings.mockRejectedValueOnce(new Error("db down"));
    expect(await notifyCancellation(B1)).toEqual({ guest: "error", desk: "error" });
  });
});

describe("notifyPendingCancellations (cron)", () => {
  it("retries only the send that failed, then stops", async () => {
    put({ cancelled_at: minutesAgo(30) });
    sendGuestEmail.mockImplementation(async (to: string) => (to === GUEST ? down : ok));
    expect(await notifyCancellation(B1)).toEqual({ guest: "failed", desk: "sent" });

    sendGuestEmail.mockReset().mockResolvedValue(ok);
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 1, retried: 1, failed: 0 });
    expect(sentTo()).toEqual([GUEST]);

    sendGuestEmail.mockClear();
    tables.bk_settings![0].updated_at = new Date(Date.now() - CATCH_UP_LOCK_TTL_MS - 1000).toISOString();
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 1, retried: 0 });
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("gives up on an address after the maximum number of failures", async () => {
    put({ cancelled_at: minutesAgo(30), guest_email: null });
    for (let i = 0; i < MAX_STAFF_ALERT_FAILURES; i++) {
      for (const r of [DESK, OPS]) tables.bk_message_log.push({ booking_id: B1, recipient: r, status: "failed", kind: STAFF_CANCELLATION_KIND, payload: { recipients: [DESK, OPS] } });
    }
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 1, retried: 0 });
  });

  it("never writes about a cancellation with no earlier attempt: made by staff, or from before these emails", async () => {
    put({ cancelled_at: minutesAgo(30) });
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 1, retried: 0 });
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("leaves old cancellations alone, steps aside for a parallel run, and stays quiet without a provider", async () => {
    const failedRow = { booking_id: B1, recipient: GUEST, status: "failed", kind: GUEST_CANCELLATION_KIND, payload: { recipients: [GUEST] } };
    put({ cancelled_at: minutesAgo(3 * 24 * 60) });
    tables.bk_message_log.push(failedRow);
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 0 });

    tables.bk_bookings![0].cancelled_at = minutesAgo(30);
    tables.bk_settings!.push({ key: CANCELLATION_LOCK_KEY, value: {}, updated_at: new Date().toISOString() });
    expect(await notifyPendingCancellations()).toMatchObject({ locked: true, retried: 0 });
    configured = false;
    expect(await notifyPendingCancellations()).toMatchObject({ checked: 0 });
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });
});
