import { describe, expect, it } from "vitest";
import { decideRetry, shouldSkip, staleLockCutoff } from "../decisions";

const settings = { messaging: { email_enabled: true, whatsapp_enabled: true } };
const booking = { check_in: "2026-09-17", status: "confirmed", guest_email: "g@example.com", guest_phone: "+96899123456" };
const wa = { channel: "whatsapp", kind: "confirmation" };
const em = { channel: "email", kind: "confirmation" };

describe("shouldSkip", () => {
  it("sends when everything is in place", () => {
    expect(shouldSkip(booking, settings, wa)).toEqual({ skip: false });
    expect(shouldSkip(booking, settings, em)).toEqual({ skip: false });
  });

  it("skips cancelled / no-show bookings first", () => {
    expect(shouldSkip({ ...booking, status: "cancelled" }, settings, wa)).toEqual({ skip: true, reason: "booking_cancelled" });
    expect(shouldSkip({ ...booking, status: "no_show", guest_phone: "" }, settings, wa)).toEqual({
      skip: true,
      reason: "booking_no_show",
    });
  });

  it("skips when the channel switch is off", () => {
    expect(shouldSkip(booking, { messaging: { email_enabled: false, whatsapp_enabled: true } }, em)).toEqual({
      skip: true,
      reason: "email_disabled",
    });
    expect(shouldSkip(booking, { messaging: { email_enabled: true, whatsapp_enabled: false } }, wa)).toEqual({
      skip: true,
      reason: "whatsapp_disabled",
    });
  });

  it("skips when there is no address for the channel", () => {
    expect(shouldSkip({ ...booking, guest_email: null }, settings, em)).toEqual({ skip: true, reason: "no_email" });
    expect(shouldSkip({ ...booking, guest_email: "   " }, settings, em)).toEqual({ skip: true, reason: "no_email" });
    expect(shouldSkip({ ...booking, guest_phone: "" }, settings, wa)).toEqual({ skip: true, reason: "no_phone" });
  });

  it("skips a missing booking", () => {
    expect(shouldSkip(null, settings, wa)).toEqual({ skip: true, reason: "booking_not_found" });
  });

  it("the post-stay WhatsApp message is a service message; its email carries the offer and needs consent", () => {
    expect(shouldSkip(booking, settings, { channel: "whatsapp", kind: "post_stay" }, { marketing: false })).toEqual({ skip: false });
    expect(shouldSkip(booking, settings, { channel: "email", kind: "post_stay" }, { marketing: false })).toEqual({ skip: true, reason: "no_marketing_consent" });
    expect(shouldSkip(booking, settings, { channel: "email", kind: "post_stay" }, { marketing: true })).toEqual({ skip: false });
  });

  it("a channel guest gets the hotel's WhatsApp messages, never its confirmation or emails", () => {
    const b = { ...booking, channel: "Booking.com" };
    const before = new Date("2026-09-14T06:00:00Z");
    const no = { skip: true, reason: "channel_booking" };
    expect(shouldSkip(b, settings, wa, undefined, before)).toEqual(no);
    for (const kind of ["confirmation", "pre_arrival", "post_stay"]) expect(shouldSkip(b, settings, { channel: "email", kind }, { marketing: true }, before)).toEqual(no);
    expect(shouldSkip(b, settings, { channel: "whatsapp", kind: "pre_arrival" }, undefined, before)).toEqual({ skip: false });
    expect(shouldSkip(b, settings, { channel: "whatsapp", kind: "post_stay" }, undefined, before)).toEqual({ skip: false });
    expect(shouldSkip(b, settings, { channel: "whatsapp", kind: "return_offer" }, { marketing: null }, before)).toEqual({ skip: true, reason: "no_marketing_consent" });
    expect(shouldSkip({ ...b, guest_phone: "" }, settings, { channel: "whatsapp", kind: "pre_arrival" }, undefined, before)).toEqual({ skip: true, reason: "no_phone" });
  });

  it("a channel guest who has already come gets no arrival guide", () => {
    const b = { ...booking, channel: "Booking.com" };
    const guide = { channel: "whatsapp", kind: "pre_arrival" };
    expect(shouldSkip(b, settings, guide, undefined, new Date("2026-09-17T08:00:00Z"))).toEqual({ skip: false });
    expect(shouldSkip({ ...b, status: "checked_in" }, settings, guide, undefined, new Date("2026-09-17T08:00:00Z"))).toEqual({ skip: true, reason: "already_arrived" });
    expect(shouldSkip(b, settings, guide, undefined, new Date("2026-09-18T08:00:00Z"))).toEqual({ skip: true, reason: "already_arrived" });
  });

  it("WhatsApp marketing goes to Oman and GCC numbers only", () => {
    for (const market of ["International", "Unknown", null]) {
      expect(shouldSkip(booking, settings, { channel: "whatsapp", kind: "return_offer" }, { marketing: true, market })).toEqual({ skip: true, reason: "market_not_allowed" });
    }
    expect(shouldSkip(booking, settings, { channel: "whatsapp", kind: "return_offer" }, { marketing: true, market: "GCC" })).toEqual({ skip: false });
  });

  it("the check-in day guide goes out on that day only, until 22:00 Muscat", () => {
    const day = { channel: "whatsapp", kind: "check_in_day" };
    const yes = { marketing: true, market: "Oman" };
    expect(shouldSkip(booking, settings, day, yes, new Date("2026-09-17T12:00:00Z"))).toEqual({ skip: false });
    expect(shouldSkip(booking, settings, day, { marketing: false, market: "Oman" }, new Date("2026-09-17T12:00:00Z"))).toEqual({ skip: true, reason: "no_marketing_consent" });
    for (const at of ["2026-09-16T12:00:00Z", "2026-09-17T18:00:00Z", "2026-09-18T06:00:00Z"]) {
      expect(shouldSkip(booking, settings, day, yes, new Date(at))).toEqual({ skip: true, reason: "not_check_in_day" });
    }
  });

  it("marketing kinds need marketing consent", () => {
    const post = { channel: "whatsapp", kind: "return_offer" };
    expect(shouldSkip(booking, settings, post)).toEqual({ skip: true, reason: "no_marketing_consent" });
    expect(shouldSkip(booking, settings, post, { marketing: false })).toEqual({ skip: true, reason: "no_marketing_consent" });
    expect(shouldSkip(booking, settings, { kind: "post_stay", channel: "email" }, { marketing: null })).toEqual({
      skip: true,
      reason: "no_marketing_consent",
    });
    expect(shouldSkip(booking, settings, post, { marketing: true, market: "Oman" })).toEqual({ skip: false });
    // Operational kinds ignore marketing consent…
    expect(shouldSkip(booking, settings, wa, { marketing: false })).toEqual({ skip: false });
    expect(shouldSkip(booking, settings, { channel: "email", kind: "pre_arrival" }, { marketing: false })).toEqual({ skip: false });
    // …and a cancelled booking is still the more fundamental reason.
    expect(shouldSkip({ ...booking, status: "cancelled" }, settings, post)).toEqual({ skip: true, reason: "booking_cancelled" });
  });
});

describe("decideRetry", () => {
  const now = new Date("2026-09-07T12:00:00Z");

  it("backs off +5m, +30m, +3h then fails", () => {
    expect(decideRetry(1, true, now)).toEqual({ status: "pending", send_at: new Date("2026-09-07T12:05:00Z") });
    expect(decideRetry(2, true, now)).toEqual({ status: "pending", send_at: new Date("2026-09-07T12:30:00Z") });
    expect(decideRetry(3, true, now)).toEqual({ status: "pending", send_at: new Date("2026-09-07T15:00:00Z") });
    expect(decideRetry(4, true, now)).toEqual({ status: "failed", send_at: null });
  });

  it("never retries a non-retryable error", () => {
    expect(decideRetry(1, false, now)).toEqual({ status: "failed", send_at: null });
  });
});

describe("staleLockCutoff", () => {
  it("is 10 minutes ago", () => {
    expect(staleLockCutoff(new Date("2026-09-07T12:00:00Z")).toISOString()).toBe("2026-09-07T11:50:00.000Z");
  });
});
