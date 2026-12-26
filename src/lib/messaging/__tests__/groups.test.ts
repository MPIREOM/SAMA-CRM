import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingWithRelations } from "@/lib/bk/bookings";
import { createFakeAdmin, type FakeAdmin, type FakeTables } from "./fake-admin";
import { buildContext, buildMessage, sampleBooking, SAMPLE_SETTINGS } from "../templates";
import { buildCancellation } from "../templates/cancellation";
import { buildStaffCancellation } from "../templates/staff-cancellation";
import type { Locale } from "../types";

vi.mock("server-only", () => ({}));

// Several rooms in one booking: three rows in the database, one set of messages.

let admin: FakeAdmin;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));
const bookings = new Map<string, BookingWithRelations | null>();
vi.mock("@/lib/bk/bookings", () => ({ getBookingById: vi.fn(async (id: string) => bookings.get(id) ?? null) }));
const settings = { ...SAMPLE_SETTINGS, messaging: { ...SAMPLE_SETTINGS.messaging } };
vi.mock("@/lib/bk/settings", () => ({ getSettings: async () => settings }));
const sendGuestEmail = vi.fn();
vi.mock("../providers/email", () => ({ sendGuestEmail: (...a: unknown[]) => sendGuestEmail(...a), emailConfigured: () => true }));
const sendWhatsApp = vi.fn();
vi.mock("../providers/whatsapp", () => ({ sendWhatsApp: (...a: unknown[]) => sendWhatsApp(...a) }));

import { notifyCancellation, notifyPendingCancellations } from "../cancellation-notify";
import { dispatchDueMessages } from "../dispatch";
import { notifyStaffNewBooking, notifyStaffPendingBookings } from "../staff-notify";

const ID = ["", "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
const REF = ["", "SAMA-26-AAAAAA", "SAMA-26-BBBBBB", "SAMA-26-CCCCCC"];
const DESK = "reservations@samahotel.net";

let tables: FakeTables;

function chaletType(b: BookingWithRelations) {
  return { ...b.room_type!, id: "chalet", slug: "chalet", name_en: "Chalet", name_ar: "شاليه", bed_options: [] };
}

/** Rooms 1 and 2 are chalets, room 3 is the sample Deluxe with twin beds and the sample's extras. */
function group(over: Record<number, Partial<BookingWithRelations>> = {}, locale: Locale = "en"): BookingWithRelations[] {
  const s = sampleBooking(locale);
  const meal = {
    ...s.addons![0],
    addon_id: "breakfast",
    quantity: 1,
    unit_price_omr: 5,
    total_omr: 10,
    taxable: true,
    note: null,
    addon: {
      ...s.addons![0].addon!,
      id: "breakfast",
      slug: "breakfast",
      kind: "meal",
      unit: "per_night",
      name_en: "Breakfast",
      name_ar: "الإفطار",
      tagline_en: "7 AM to 10 AM",
      tagline_ar: "من 7 إلى 10 صباحاً",
    },
  };
  const money = { room_subtotal_omr: 100, discount_omr: 0, addons_omr: 10, service_charge_omr: 8.8, tourism_fee_omr: 4.4, municipality_fee_omr: 0, vat_omr: 6.16, total_omr: 129 };
  const rows = [1, 2, 3].map((no) => ({
    ...s,
    ...(no < 3
      ? { room_type: chaletType(s), bed_preference: null, adults: 2, children: 0, ...money, addons: [{ ...meal, id: `meal-${no}`, booking_id: ID[no] }] }
      : {}),
    id: ID[no],
    ref: REF[no],
    group_id: ID[1],
    group_no: no,
    ...over[no],
  })) as BookingWithRelations[];
  return rows.map((r) => ({ ...r, group: rows }));
}

function put(rows: BookingWithRelations[]) {
  bookings.clear();
  tables.bk_bookings = [];
  for (const b of rows) {
    bookings.set(b.id, b);
    tables.bk_bookings.push({
      id: b.id,
      ref: b.ref,
      status: b.status,
      guest_email: b.guest_email,
      cancelled_at: b.cancelled_at,
      created_at: b.created_at,
      group_no: b.group_no,
    });
  }
}
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const ctx = (b: BookingWithRelations, locale: Locale = "en") => buildContext(b, settings, locale);
const due = (id: string, booking_id: string, channel: string, kind: string) => ({
  id,
  booking_id,
  channel,
  kind,
  status: "pending",
  send_at: minutesAgo(1),
  attempts: 0,
  locked_at: null,
});
const status = () => Object.fromEntries(tables.bk_scheduled_messages.map((r) => [r.id, r.status === "skipped" ? r.last_error : r.status]));

beforeEach(() => {
  tables = { bk_scheduled_messages: [], bk_message_log: [], messages: [], contacts: [], bk_bookings: [], bk_settings: [] };
  admin = createFakeAdmin(tables);
  settings.messaging.notify_new_booking = true;
  settings.messaging.email_enabled = true;
  settings.messaging.whatsapp_enabled = true;
  settings.messaging.notify_email = DESK;
  sendGuestEmail
    .mockReset()
    .mockResolvedValue({ ok: true, stubbed: false, messageId: "em", error: null, reason: null, retryable: false, fallback_sender: false });
  sendWhatsApp.mockReset().mockResolvedValue({ ok: true, stubbed: false, messageId: "wa", error: null, reason: null, retryable: false, code: null });
});

describe("the confirmation of several rooms", () => {
  it("fits the approved WhatsApp text: first reference, every room, one total", () => {
    const [first] = group();
    const { whatsapp } = buildMessage("confirmation", ctx(first), "en");
    expect(whatsapp.params).toHaveLength(8);
    expect(whatsapp.params[1]).toBe(REF[1]);
    expect(whatsapp.params[2]).toBe("3 rooms: 2 × Chalet + Deluxe Room, Mountain & Sunset View, Twin beds + 4WD car, one way up to the hotel");
    expect(whatsapp.params[6]).toBe("438"); // 129 + 129 + 180
    const ar = buildMessage("confirmation", ctx(group({}, "ar")[0], "ar"), "ar").whatsapp;
    expect(ar.params[2]).toContain("3 غرف: 2 × شاليه + ");
  });

  it("lists every room, the meals once, and lines that add up to the total", () => {
    const [first] = group();
    const { email } = buildMessage("confirmation", ctx(first), "en");
    expect(email!.subject).toContain(REF[1]);
    for (const part of ["Room 1", "Room 2", "Room 3", "Breakfast · 2 rooms, 2 nights", "OMR 20.000", "6 adults, 1 child", "OMR 438"])
      expect(email!.text, part).toContain(part);
    expect(email!.text).not.toContain(REF[2]);
    // 100 + 100 + 132 rooms, 20 breakfast, 28.16 service, 14.08 tourism, 19.712 VAT, 25 zipline and transfer = 438.952
    expect(email!.text).toContain("− OMR 0.952");
  });

  it("leaves a cancelled room out and keeps the reference the guest knows", () => {
    const rows = group({ 1: { status: "cancelled" } });
    const { whatsapp, email } = buildMessage("confirmation", ctx(rows[1]), "en");
    expect(whatsapp.params[1]).toBe(REF[1]);
    expect(whatsapp.params[2]).toBe("2 rooms: Chalet + Deluxe Room, Mountain & Sunset View, Twin beds + 4WD car, one way up to the hotel");
    expect(whatsapp.params[6]).toBe("309");
    expect(email!.html).toContain(`/booking/${REF[1]}`);
  });
});

describe("every message goes once", () => {
  it("from the first room; the others say why they stay silent", async () => {
    put(group());
    for (const no of [3, 2, 1]) {
      tables.bk_scheduled_messages.push(
        due(`wa${no}`, ID[no], "whatsapp", "confirmation"),
        due(`em${no}`, ID[no], "email", "confirmation"),
        due(`ps${no}`, ID[no], "whatsapp", "post_stay"),
      );
    }
    const summary = await dispatchDueMessages();
    expect(summary).toMatchObject({ picked: 9, sent: 3, skipped: 6, failed: 0 });
    expect(status()).toEqual({
      wa1: "sent",
      em1: "sent",
      ps1: "sent",
      ...Object.fromEntries(["wa2", "em2", "ps2", "wa3", "em3", "ps3"].map((k) => [k, "sent_with_group"])),
    });
  });

  it("from the next room when the first one is cancelled", async () => {
    put(group({ 1: { status: "cancelled" } }));
    for (const no of [1, 2, 3]) tables.bk_scheduled_messages.push(due(`pa${no}`, ID[no], "whatsapp", "pre_arrival"));
    await dispatchDueMessages();
    expect(status()).toEqual({ pa1: "booking_cancelled", pa2: "sent", pa3: "sent_with_group" });
  });
});

describe("the desk", () => {
  it("gets one alert for the whole booking, whichever room it is asked for", async () => {
    put(group());
    expect((await notifyStaffNewBooking(ID[1])).status).toBe("sent");
    expect((await notifyStaffNewBooking(ID[3])).status).toBe("already_sent");
    expect(sendGuestEmail).toHaveBeenCalledTimes(1);
    const [, subject, , text] = sendGuestEmail.mock.calls[0] as string[];
    expect(subject).toBe(`New booking ${REF[1]} · 3 rooms · 17–19 Sep 2026 · OMR 438`);
    for (const part of [REF[1], REF[2], REF[3], "booked 3 rooms together"]) expect(text, part).toContain(part);
  });

  it("the catch-up does not mistake the other rooms for bookings nobody was told about", async () => {
    put(group({ 1: { created_at: minutesAgo(30) }, 2: { created_at: minutesAgo(30) }, 3: { created_at: minutesAgo(30) } }));
    expect(await notifyStaffPendingBookings()).toMatchObject({ checked: 1, sent: 1 });
    expect(sendGuestEmail).toHaveBeenCalledTimes(1);
  });
});

describe("cancelling", () => {
  const gone = (at: string) => ({ status: "cancelled" as const, cancelled_at: at, cancel_reason: "guest" });

  it("one room: the email names it, what stays and the new total", () => {
    const rows = group({ 2: gone("2026-09-10T08:30:00Z") });
    const en = buildCancellation(ctx(rows[1]), "en");
    expect(en.subject).toBe(`1 room cancelled — ${REF[1]} · Sama Hotel, Jabal Al Akhdar`);
    for (const part of [
      "Your room is cancelled",
      "The rest of your booking stays as it is",
      "Still booked for you",
      "Room 1",
      "Room 3",
      "OMR 309",
      "This room was cancelled at least 48 hours",
    ])
      expect(en.text, part).toContain(part);
    const ar = buildCancellation(ctx(group({ 2: gone("2026-09-10T08:30:00Z") }, "ar")[1], "ar"), "ar");
    expect(ar.text).toContain("لا يزال محجوزاً لكم");
    const desk = buildStaffCancellation(ctx(rows[1]));
    expect(desk.subject).toContain("Chalet (2 rooms still booked)");
    expect(desk.text).toContain("OMR 309");
  });

  it("all rooms at once: one email to the guest, one to the desk, and nothing more later", async () => {
    const at = minutesAgo(30);
    put(group({ 1: gone(at), 2: gone(at), 3: gone(at) }));
    expect(await notifyCancellation(ID[3])).toEqual({ guest: "sent", desk: "sent" });
    expect(sendGuestEmail).toHaveBeenCalledTimes(2);
    const text = (sendGuestEmail.mock.calls as string[][]).map((c) => c[3]).join("\n");
    expect(text).toContain("Room 3");
    expect(text).toContain("The guest cancelled 3 rooms");
    expect(tables.bk_message_log.every((l) => l.booking_id === ID[1])).toBe(true);
    expect(await notifyPendingCancellations()).toMatchObject({ retried: 0 });
    expect(await notifyCancellation(ID[2])).toEqual({ guest: "nothing_to_send", desk: "nothing_to_send" });
  });

  it("a second room later gets an email of its own", async () => {
    put(group({ 1: gone(minutesAgo(60)) }));
    await notifyCancellation(ID[1]);
    put(group({ 1: gone(minutesAgo(60)), 2: gone(minutesAgo(20)) }));
    expect(await notifyCancellation(ID[2])).toEqual({ guest: "sent", desk: "sent" });
    expect(sendGuestEmail).toHaveBeenCalledTimes(4);
  });
});
