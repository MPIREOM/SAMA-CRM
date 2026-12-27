import { describe, expect, it } from "vitest";
import { guestJourneys, type Journey } from "../journeys";

const both = { email: true, whatsapp: true };
const settings = { email_enabled: true, whatsapp_enabled: true };
const of = (list: Journey[], key: string) => list.find((j) => j.key === key)!;

describe("guestJourneys", () => {
  it("lists every message guests can get, in the order of a stay", () => {
    const list = guestJourneys(settings, both);
    expect(list.map((j) => j.key)).toEqual(["confirmation", "pre_arrival", "check_in_day", "post_stay", "return_offer", "cancellation"]);
    expect(list.every((j) => j.on)).toBe(true);
  });

  it("takes channels and offer rules from the dispatcher", () => {
    const list = guestJourneys(settings, both);
    expect(of(list, "check_in_day").channels).toEqual([{ channel: "whatsapp", state: "on", marketing: true }]);
    expect(of(list, "post_stay").channels).toEqual([
      { channel: "email", state: "on", marketing: true },
      { channel: "whatsapp", state: "on", marketing: false },
    ]);
    expect(of(list, "cancellation").channels).toEqual([{ channel: "email", state: "on", marketing: false }]);
  });

  it("follows the channel switches", () => {
    const list = guestJourneys({ email_enabled: true, whatsapp_enabled: false }, both);
    expect(list.filter((j) => j.on).map((j) => j.key)).toEqual(["confirmation", "pre_arrival", "post_stay", "cancellation"]);
    expect(guestJourneys({ email_enabled: false, whatsapp_enabled: false }, both).some((j) => j.on)).toBe(false);
  });

  it("is not on when the provider has no keys", () => {
    const list = guestJourneys(settings, { email: false, whatsapp: true });
    expect(of(list, "cancellation")).toMatchObject({ on: false, channels: [{ state: "not_connected" }] });
    expect(of(list, "confirmation").on).toBe(true);
  });
});
