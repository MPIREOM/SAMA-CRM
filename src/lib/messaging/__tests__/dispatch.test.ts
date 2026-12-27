import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingWithRelations } from "@/lib/bk/bookings";
import { createFakeAdmin, type FakeAdmin, type FakeTables } from "./fake-admin";
import { sampleBooking, SAMPLE_SETTINGS } from "../templates";

vi.mock("server-only", () => ({}));

// --- Mocks -----------------------------------------------------------------
let admin: FakeAdmin;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));

const bookings = new Map<string, BookingWithRelations | null>();
vi.mock("@/lib/bk/bookings", () => ({
  getBookingById: vi.fn(async (id: string) => bookings.get(id) ?? null),
}));

const settings = { ...SAMPLE_SETTINGS, messaging: { ...SAMPLE_SETTINGS.messaging } };
vi.mock("@/lib/bk/settings", () => ({ getSettings: vi.fn(async () => settings) }));

const sendWhatsApp = vi.fn();
vi.mock("../providers/whatsapp", () => ({ sendWhatsApp: (...args: unknown[]) => sendWhatsApp(...args) }));
const sendGuestEmail = vi.fn();
vi.mock("../providers/email", () => ({ sendGuestEmail: (...args: unknown[]) => sendGuestEmail(...args) }));

import { dispatchDueMessages, dispatchForBooking, sendTest } from "../dispatch";

// --- Fixtures ---------------------------------------------------------------
const B1 = "00000000-0000-4000-8000-000000000001";
const B2 = "00000000-0000-4000-8000-000000000002";
const CONTACT = "00000000-0000-4000-8000-0000000000c1";

function minutesAgo(n: number): string {
  return new Date(Date.now() - n * 60_000).toISOString();
}

function scheduled(
  id: string,
  booking_id: string,
  channel: "email" | "whatsapp",
  kind: string,
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    booking_id,
    channel,
    kind,
    send_at: minutesAgo(1),
    status: "pending",
    attempts: 0,
    last_error: null,
    sent_at: null,
    locked_at: null,
    created_at: minutesAgo(5),
    updated_at: minutesAgo(5),
    ...extra,
  };
}

const okWa = { ok: true, stubbed: false, messageId: "wamid.1", error: null, reason: null, retryable: false, code: null };
const okEmail = { ok: true, stubbed: false, messageId: "em_1", error: null, reason: null, retryable: false, fallback_sender: false };

let tables: FakeTables;

beforeEach(() => {
  // The shared contact has marketing consent, so the post-stay offer may go out.
  tables = { bk_scheduled_messages: [], bk_message_log: [], messages: [], contacts: [{ id: CONTACT, consent: true }] };
  admin = createFakeAdmin(tables);
  bookings.clear();
  const b1 = { ...sampleBooking("en"), id: B1, contact_id: CONTACT };
  const b2 = { ...sampleBooking("ar"), id: B2, ref: "SAMA-26-AR0001", contact_id: CONTACT };
  bookings.set(B1, b1);
  bookings.set(B2, b2);
  settings.messaging.email_enabled = true;
  settings.messaging.whatsapp_enabled = true;
  sendWhatsApp.mockReset().mockResolvedValue(okWa);
  sendGuestEmail.mockReset().mockResolvedValue(okEmail);
});

function row(id: string) {
  const r = tables.bk_scheduled_messages.find((x) => x.id === id);
  if (!r) throw new Error(`row ${id} missing`);
  return r;
}

// --- Tests ------------------------------------------------------------------
describe("dispatchDueMessages", () => {
  it("locks due rows, sends both channels, logs, mirrors to CRM messages", async () => {
    tables.bk_scheduled_messages.push(
      scheduled("s1", B1, "whatsapp", "confirmation"),
      scheduled("s2", B1, "email", "confirmation"),
      scheduled("s3", B1, "whatsapp", "pre_arrival", { send_at: new Date(Date.now() + 3600_000).toISOString() }) // future
    );

    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 2, sent: 2, failed: 0, stubbed: 0, skipped: 0, errors: [] });

    expect(row("s1")).toMatchObject({ status: "sent", attempts: 1, locked_at: null });
    expect(row("s1").sent_at).toBeTruthy();
    expect(row("s2")).toMatchObject({ status: "sent", attempts: 1 });
    expect(row("s3")).toMatchObject({ status: "pending", attempts: 0 });

    // WhatsApp call shape: phone, template, lang, 7 params
    const [phone, template, lang, params] = sendWhatsApp.mock.calls[0] as [string, string, string, string[]];
    expect(phone).toBe("+96899123456");
    expect(template).toBe("sama_booking_confirmation_v2");
    expect(lang).toBe("en");
    expect(params).toHaveLength(8);
    expect(params[1]).toBe("SAMA-26-K7P3QX");

    // Email call shape
    const [to, subject, html, text] = sendGuestEmail.mock.calls[0] as [string, string, string, string];
    expect(to).toBe("guest@example.com");
    expect(subject).toContain("SAMA-26-K7P3QX");
    expect(html).toContain("Pay at the hotel");
    expect(text).toContain("Pay at the hotel");

    // Logs: one per attempt
    expect(tables.bk_message_log).toHaveLength(2);
    const waLog = tables.bk_message_log.find((l) => l.channel === "whatsapp");
    expect(waLog).toMatchObject({
      booking_id: B1,
      scheduled_id: "s1",
      kind: "confirmation",
      recipient: "+96899123456",
      provider_message_id: "wamid.1",
      status: "sent",
    });
    expect((waLog?.payload as { template: string; params: string[] }).params).toHaveLength(8);
    const emLog = tables.bk_message_log.find((l) => l.channel === "email");
    expect((emLog?.payload as { subject: string; fallback_sender: boolean }).fallback_sender).toBe(false);

    // CRM inbox rows
    expect(tables.messages).toHaveLength(2);
    expect(tables.messages[0]).toMatchObject({ contact_id: CONTACT, booking_id: B1, direction: "outbound", status: "sent" });
    const waMsg = tables.messages.find((m) => m.channel === "whatsapp");
    expect(String(waMsg?.body)).toContain("Booking reference: *SAMA-26-K7P3QX*");
    expect(waMsg?.provider_msg_id).toBe("wamid.1");
  });

  it("never processes a row another worker locked first (atomic lock)", async () => {
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "confirmation"), scheduled("s2", B1, "email", "confirmation"));
    // Simulate a concurrent dispatcher winning s1 between our SELECT and UPDATE.
    admin = createFakeAdmin(tables, {
      beforeUpdate: (table, rows, patch) =>
        table === "bk_scheduled_messages" && patch.status === "sending" ? rows.filter((r) => r.id === "s1") : undefined,
    });

    const summary = await dispatchDueMessages(50);
    expect(summary.picked).toBe(1);
    expect(summary.sent).toBe(1);
    expect(sendWhatsApp).not.toHaveBeenCalled();
    expect(sendGuestEmail).toHaveBeenCalledTimes(1);
    expect(row("s1").status).toBe("pending"); // untouched by us
  });

  it("recovers stale `sending` rows (>10 min) and leaves fresh locks alone", async () => {
    tables.bk_scheduled_messages.push(
      scheduled("stale", B1, "whatsapp", "confirmation", { status: "sending", locked_at: minutesAgo(11) }),
      scheduled("fresh", B1, "email", "confirmation", { status: "sending", locked_at: minutesAgo(2) })
    );
    const summary = await dispatchDueMessages(50);
    expect(summary.picked).toBe(1);
    expect(row("stale").status).toBe("sent");
    expect(row("fresh").status).toBe("sending");
  });

  it("skips cancelled bookings, disabled channels and missing addresses with a reason", async () => {
    const cancelled = { ...sampleBooking("en"), id: B1, status: "cancelled" };
    bookings.set(B1, cancelled);
    settings.messaging.email_enabled = false;
    const noPhone = { ...sampleBooking("en"), id: B2, guest_phone: "", guest_email: "x@example.com" };
    bookings.set(B2, noPhone);
    tables.bk_scheduled_messages.push(
      scheduled("s1", B1, "whatsapp", "confirmation"),
      scheduled("s2", B2, "email", "confirmation"),
      scheduled("s3", B2, "whatsapp", "confirmation")
    );

    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 3, skipped: 3, sent: 0 });
    expect(row("s1")).toMatchObject({ status: "skipped", last_error: "booking_cancelled" });
    expect(row("s2")).toMatchObject({ status: "skipped", last_error: "email_disabled" });
    expect(row("s3")).toMatchObject({ status: "skipped", last_error: "no_phone" });
    expect(tables.bk_message_log).toHaveLength(0);
    expect(sendWhatsApp).not.toHaveBeenCalled();
  });

  it("marks stubbed sends as `stubbed` with a log row and no CRM message", async () => {
    sendWhatsApp.mockResolvedValue({ ...okWa, ok: false, stubbed: true, messageId: null, reason: "stubbed: WhatsApp credentials not configured" });
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "confirmation"));
    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 1, stubbed: 1, sent: 0, failed: 0 });
    expect(row("s1")).toMatchObject({ status: "stubbed", attempts: 1 });
    expect(tables.bk_message_log[0]).toMatchObject({ status: "stubbed", scheduled_id: "s1" });
    expect(tables.messages).toHaveLength(0);
  });

  it("schedules a retry (+5 min) on a retryable failure and fails hard on a non-retryable one", async () => {
    sendWhatsApp
      .mockResolvedValueOnce({ ...okWa, ok: false, messageId: null, error: "(#130429) Rate limit hit", reason: "Rate limited by Meta", retryable: true, code: 130429 })
      .mockResolvedValueOnce({ ...okWa, ok: false, messageId: null, error: "(#132001) nope", reason: "Template sama_pre_arrival_guide (en) is not approved in Meta", retryable: false, code: 132001 });
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "confirmation"), scheduled("s2", B1, "whatsapp", "pre_arrival"));

    const before = Date.now();
    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 2, failed: 2, sent: 0 });
    expect(summary.errors).toHaveLength(2);

    const retry = row("s1");
    expect(retry).toMatchObject({ status: "pending", attempts: 1, last_error: "Rate limited by Meta", locked_at: null });
    const sendAt = Date.parse(String(retry.send_at));
    expect(sendAt).toBeGreaterThanOrEqual(before + 5 * 60_000 - 1000);
    expect(sendAt).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 1000);

    expect(row("s2")).toMatchObject({ status: "failed", attempts: 1 });
    expect(String(row("s2").last_error)).toContain("not approved in Meta");

    // Both attempts logged as failed, both mirrored to the CRM as failed.
    expect(tables.bk_message_log.map((l) => l.status)).toEqual(["failed", "failed"]);
    expect(tables.messages.map((m) => m.status)).toEqual(["failed", "failed"]);
    expect(String(tables.messages[0].body)).toContain("[error:");
  });

  it("gives up after the backoff ladder is exhausted", async () => {
    sendGuestEmail.mockResolvedValue({ ...okEmail, ok: false, messageId: null, error: "503", reason: "Temporary Resend error", retryable: true });
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "email", "confirmation", { attempts: 3 }));
    await dispatchDueMessages(50);
    expect(row("s1")).toMatchObject({ status: "failed", attempts: 4 });
  });

  it("never throws when a provider or the booking read blows up; row is retried later", async () => {
    sendWhatsApp.mockRejectedValue(new Error("boom"));
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "confirmation"));
    const summary = await dispatchDueMessages(50);
    expect(summary.failed).toBe(1);
    expect(summary.errors[0]).toContain("internal: boom");
    expect(row("s1")).toMatchObject({ status: "pending", attempts: 1 });
    expect(String(row("s1").last_error)).toContain("internal: boom");
  });

  it("uses the guest's preferred language", async () => {
    tables.bk_scheduled_messages.push(scheduled("s1", B2, "whatsapp", "post_stay"));
    await dispatchDueMessages(50);
    const [, template, lang, params] = sendWhatsApp.mock.calls[0] as [string, string, string, string[]];
    expect(template).toBe("sama_post_stay_review");
    expect(lang).toBe("ar");
    expect(params).toEqual(["أحمد النبهاني", expect.stringContaining("سبتمبر"), expect.stringContaining("سبتمبر"), SAMPLE_SETTINGS.contact.website]);
  });

  it("sends the thank-you WhatsApp to every guest, its email (with the offer) only with consent", async () => {
    tables.contacts = [{ id: CONTACT, consent: false, market: "Oman" }];
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "post_stay"), scheduled("s2", B1, "email", "post_stay"));
    expect(await dispatchDueMessages(50)).toMatchObject({ picked: 2, sent: 1, skipped: 1 });
    expect(row("s1")).toMatchObject({ status: "sent" });
    expect(row("s2")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
  });

  it("sends the one-month offer on WhatsApp with consent and an Oman or GCC number", async () => {
    tables.contacts = [{ id: CONTACT, consent: true, market: "Oman" }];
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "return_offer"));
    await dispatchDueMessages(50);
    expect(row("s1")).toMatchObject({ status: "sent" });
    expect((sendWhatsApp.mock.calls[0] as string[])[1]).toBe("sama_return_offer_v2");
    tables.contacts = [{ id: CONTACT, consent: true, market: "International" }];
    tables.bk_scheduled_messages.push(scheduled("s3", B2, "whatsapp", "return_offer"));
    await dispatchDueMessages(50);
    expect(row("s3")).toMatchObject({ status: "skipped", last_error: "market_not_allowed" });
  });

  it.each([
    "(#132001) Template name does not exist in the translation — template name (sama_return_offer_v2) does not exist in en",
    "YCloud WHATSAPP_TEMPLATE_UNAVAILABLE: The template is not approved (HTTP 403)",
  ])("sends the approved version while Meta has not approved the new one: %s", async (error) => {
    tables.contacts = [{ id: CONTACT, consent: true, market: "Oman" }];
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "return_offer"));
    sendWhatsApp.mockResolvedValueOnce({ ...okWa, ok: false, messageId: null, error, reason: "not approved" });
    await dispatchDueMessages(50);
    expect(sendWhatsApp.mock.calls.map((c) => (c as string[])[1])).toEqual(["sama_return_offer_v2", "sama_return_offer"]);
    expect(row("s1")).toMatchObject({ status: "sent", attempts: 1 });
    // The log and the inbox name what the guest really got.
    expect(tables.bk_message_log).toEqual([expect.objectContaining({ status: "sent", payload: expect.objectContaining({ template: "sama_return_offer" }) })]);
    expect(tables.messages[0].body).toContain("Reply STOP");
  });

  it.each(["(#131026) Message undeliverable", "YCloud gave no answer in time — the message may have gone out", "(#132000) Number of parameters does not match"])(
    "never sends a second message after any other failure: %s",
    async (error) => {
      tables.contacts = [{ id: CONTACT, consent: true, market: "Oman" }];
      tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "return_offer"));
      sendWhatsApp.mockResolvedValue({ ...okWa, ok: false, messageId: null, error, reason: error });
      await dispatchDueMessages(50);
      expect(sendWhatsApp).toHaveBeenCalledTimes(1);
    }
  );

  it("a test email of a WhatsApp-only message fails with the reason", async () => {
    const s = await sendTest("return_offer", "email", "me@example.com");
    expect(s).toMatchObject({ sent: 0, failed: 1 });
    expect(s.errors[0]).toContain("WhatsApp only");
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("sends marketing messages only with the contact's marketing consent", async () => {
    tables.contacts = [{ id: CONTACT, consent: false }];
    tables.bk_scheduled_messages.push(scheduled("s1", B2, "whatsapp", "return_offer"), scheduled("s2", B2, "email", "post_stay"));
    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 2, sent: 0, skipped: 2 });
    expect(row("s1")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
    expect(row("s2")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
    expect(sendWhatsApp).not.toHaveBeenCalled();
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("treats a missing contact as no consent, but operational kinds ignore consent", async () => {
    tables.contacts = [];
    tables.bk_scheduled_messages.push(scheduled("s1", B1, "whatsapp", "return_offer"), scheduled("s2", B1, "whatsapp", "pre_arrival"));
    const summary = await dispatchDueMessages(50);
    expect(summary).toMatchObject({ picked: 2, sent: 1, skipped: 1 });
    expect(row("s1")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
    expect(row("s2")).toMatchObject({ status: "sent" });
  });
});

describe("guests of a booking channel", () => {
  const channelBooking = (id: string, over: Record<string, unknown> = {}) => ({
    ...sampleBooking("en"),
    id,
    contact_id: CONTACT,
    channel: "Booking.com",
    channel_ref: "4401",
    check_in: "2099-01-10",
    check_out: "2099-01-12",
    ...over,
  });

  it("sends the arrival guide, once for two rooms under one number", async () => {
    const one = channelBooking(B1, { created_at: "2026-12-26T08:00:00Z" });
    const two = channelBooking(B2, { created_at: "2026-12-26T08:05:00Z" });
    bookings.set(B1, one);
    bookings.set(B2, two);
    tables.bk_bookings = [two, one];
    tables.bk_scheduled_messages.push(scheduled("c1", B1, "whatsapp", "pre_arrival"), scheduled("c2", B2, "whatsapp", "pre_arrival"));
    await dispatchDueMessages(50);
    expect(row("c1").status).toBe("sent");
    expect(row("c2")).toMatchObject({ status: "skipped", last_error: "sent_with_group" });
    expect(sendWhatsApp).toHaveBeenCalledTimes(1);
  });

  it("does not take the mark of an old import as the guest's yes", async () => {
    bookings.set(B1, channelBooking(B1, { channel_ref: null }));
    tables.contacts = [{ id: CONTACT, consent: true, consent_source: "import", market: "Oman" }];
    tables.bk_scheduled_messages.push(scheduled("c3", B1, "whatsapp", "return_offer"));
    await dispatchDueMessages(50);
    expect(row("c3")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
    tables.contacts = [{ id: CONTACT, consent: true, consent_source: "registration", market: "Oman" }];
    tables.bk_scheduled_messages.push(scheduled("c4", B1, "whatsapp", "return_offer"));
    await dispatchDueMessages(50);
    expect(row("c4").status).toBe("sent");
  });
});

describe("guests from the front-desk report", () => {
  const S1 = "00000000-0000-4000-8000-0000000000a1";
  const S2 = "00000000-0000-4000-8000-0000000000a2";
  const stay = (id: string, extra: Record<string, unknown> = {}) => ({
    id, guest_name: "Salim Test", phone: "+96891234567", preferred_lang: "ar", nationality: "OM", contact_id: CONTACT,
    check_in: "2026-12-24", check_out: "2026-12-26", removed_at: null, created_by: null, created_at: minutesAgo(9), updated_at: minutesAgo(9), ...extra,
  });
  const queued = (id: string, stay_id: string, kind = "post_stay") => ({ ...scheduled(id, B1, "whatsapp", kind), booking_id: null, stay_id });

  it("sends the thank-you in the guest's language, logged without a booking", async () => {
    tables.bk_guest_stays = [stay(S1)];
    tables.bk_scheduled_messages.push(queued("u1", S1));
    expect(await dispatchDueMessages(50)).toMatchObject({ sent: 1, skipped: 0, errors: [] });
    const [phone, template, lang, params] = sendWhatsApp.mock.calls[0] as [string, string, string, string[]];
    expect([phone, template, lang, params[0]]).toEqual(["+96891234567", "sama_post_stay_review", "ar", "Salim Test"]);
    expect(params).toHaveLength(4);
    expect(tables.bk_message_log[0]).toMatchObject({ booking_id: null, scheduled_id: "u1", kind: "post_stay", status: "sent" });
    expect(tables.messages[0]).toMatchObject({ booking_id: null, contact_id: CONTACT, status: "sent" });
  });

  it("sends one for two rooms on one number, from the room that leaves last", async () => {
    tables.bk_guest_stays = [stay(S1), stay(S2, { check_out: "2026-12-27" })];
    tables.bk_scheduled_messages.push(queued("u1", S1), queued("u2", S2));
    expect(await dispatchDueMessages(50)).toMatchObject({ sent: 1, skipped: 1 });
    expect(row("u1")).toMatchObject({ status: "skipped", last_error: "sent_with_group" });
    expect(row("u2")).toMatchObject({ status: "sent" });
  });

  it("leaves a guest who also booked on the website to that booking", async () => {
    tables.bk_guest_stays = [stay(S1)];
    tables.bk_bookings = [{ id: B1, guest_phone: "+96891234567", status: "checked_out", check_in: "2026-12-24", check_out: "2026-12-26" }];
    tables.bk_scheduled_messages.push(queued("u1", S1));
    await dispatchDueMessages(50);
    expect(row("u1")).toMatchObject({ status: "skipped", last_error: "website_booking" });
    expect(sendWhatsApp).not.toHaveBeenCalled();
  });

  it("does not thank one number twice in a month", async () => {
    tables.bk_guest_stays = [stay(S1)];
    tables.bk_message_log.push({ id: "l1", recipient: "+96891234567", channel: "whatsapp", kind: "post_stay", status: "sent", created_at: minutesAgo(60 * 24 * 10) });
    tables.bk_scheduled_messages.push(queued("u1", S1));
    await dispatchDueMessages(50);
    expect(row("u1")).toMatchObject({ status: "skipped", last_error: "sent_recently" });
  });

  it("sends nothing to a guest taken off the list or without a number", async () => {
    tables.bk_guest_stays = [stay(S1, { removed_at: minutesAgo(1) }), stay(S2, { phone: null })];
    tables.bk_scheduled_messages.push(queued("u1", S1), queued("u2", S2));
    await dispatchDueMessages(50);
    expect(row("u1")).toMatchObject({ status: "skipped", last_error: "booking_cancelled" });
    expect(row("u2")).toMatchObject({ status: "skipped", last_error: "no_phone" });
  });

  it("sends offers only on the guest's own yes, never on the mark of an old import", async () => {
    tables.bk_guest_stays = [stay(S1)];
    tables.contacts = [{ id: CONTACT, consent: true, consent_source: "import", market: "Oman" }];
    tables.bk_scheduled_messages.push(queued("u1", S1, "return_offer"));
    await dispatchDueMessages(50);
    expect(row("u1")).toMatchObject({ status: "skipped", last_error: "no_marketing_consent" });
    tables.contacts = [{ id: CONTACT, consent: true, consent_source: "front_desk", market: "Oman" }];
    Object.assign(row("u1"), { status: "pending" });
    await dispatchDueMessages(50);
    expect(row("u1")).toMatchObject({ status: "sent" });
  });
});

describe("dispatchForBooking", () => {
  it("processes only this booking's rows of the given kinds that are due within a minute", async () => {
    tables.bk_scheduled_messages.push(
      scheduled("c-wa", B1, "whatsapp", "confirmation", { send_at: new Date().toISOString() }),
      scheduled("c-em", B1, "email", "confirmation", { send_at: new Date().toISOString() }),
      scheduled("pre", B1, "whatsapp", "pre_arrival", { send_at: new Date(Date.now() + 3 * 60_000).toISOString() }),
      scheduled("other", B2, "whatsapp", "confirmation")
    );
    const summary = await dispatchForBooking(B1, ["confirmation"]);
    expect(summary).toMatchObject({ picked: 2, sent: 2 });
    expect(row("c-wa").status).toBe("sent");
    expect(row("c-em").status).toBe("sent");
    expect(row("pre").status).toBe("pending");
    expect(row("other").status).toBe("pending");
  });

  it("returns an empty summary for no kinds / nothing due", async () => {
    expect(await dispatchForBooking(B1, [])).toEqual({ picked: 0, sent: 0, failed: 0, stubbed: 0, skipped: 0, errors: [] });
    expect((await dispatchForBooking(B1)).picked).toBe(0);
  });
});

describe("sendTest", () => {
  it("sends the approved confirmation while Meta still reviews the new layout", async () => {
    const error = "(#132001) Template name does not exist in the translation — template name (sama_booking_confirmation_v2) does not exist in en";
    sendWhatsApp.mockResolvedValueOnce({ ...okWa, ok: false, messageId: null, error, reason: "not approved", retryable: false, code: 132001 });
    expect(await sendTest("confirmation", "whatsapp", "+96899475688", "en")).toMatchObject({ picked: 1, sent: 1 });
    const calls = sendWhatsApp.mock.calls as unknown as [string, string, string, string[]][];
    expect(calls.map((c) => c[1])).toEqual(["sama_booking_confirmation_v2", "sama_booking_confirmation"]);
    expect(calls[1][3]).toEqual(calls[0][3]);
  });

  it("sends sample data to the given recipient and logs a `test` row without a booking", async () => {
    const summary = await sendTest("confirmation", "whatsapp", "+96899475688", "ar");
    expect(summary).toMatchObject({ picked: 1, sent: 1 });
    const [phone, template, lang, params] = sendWhatsApp.mock.calls[0] as [string, string, string, string[]];
    expect(phone).toBe("+96899475688");
    expect(template).toBe("sama_booking_confirmation_v2");
    expect(lang).toBe("ar");
    expect(params).toHaveLength(8);
    expect(tables.bk_message_log[0]).toMatchObject({ booking_id: null, scheduled_id: null, status: "test", channel: "whatsapp" });
    expect((tables.bk_message_log[0].payload as { test: boolean }).test).toBe(true);
    expect(tables.messages).toHaveLength(0);
  });

  it("reports stubbed / failed test sends in the summary", async () => {
    sendGuestEmail.mockResolvedValue({ ...okEmail, ok: false, stubbed: true, messageId: null, reason: "stubbed: RESEND_API_KEY not configured" });
    const s = await sendTest("post_stay", "email", "me@example.com");
    expect(s).toMatchObject({ picked: 1, stubbed: 1, sent: 0 });
    expect(s.errors[0]).toContain("stubbed");
    expect(tables.bk_message_log[0]).toMatchObject({ status: "test", error: "stubbed: RESEND_API_KEY not configured" });
  });
});
