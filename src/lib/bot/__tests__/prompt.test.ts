import { describe, expect, it } from "vitest";
import { SAMPLE_SETTINGS } from "@/lib/messaging/templates/sample-settings";
import { buildHistory, buildSystemPrompt, clampReply, dateNote, parseOnlyPhones, phoneAllowed, type BotKnowledge } from "../prompt";

const knowledge = (extra = ""): BotKnowledge => ({
  settings: { ...SAMPLE_SETTINGS, bot: { ...SAMPLE_SETTINGS.bot, extra_knowledge: extra } },
  roomTypes: [
    {
      slug: "deluxe-mountain-view",
      name_en: "Deluxe Mountain View",
      name_ar: "ديلوكس بإطلالة جبلية",
      max_adults: 2,
      max_children: 1,
      bed_config_en: "1 king bed",
      bed_options: ["twin", "king"],
      view_en: "Mountain view",
      size_sqm: 32,
      description_en: "A quiet room\nfacing the canyon.",
      amenities: ["wifi", "heating"],
    },
  ],
  addons: [{ slug: "apex-zipline", kind: "activity", taxable: false, name_en: "APEX Zipline", name_ar: "زيبلاين أبيكس", price_omr: 5, unit: "per_person", description_en: "For hotel guests.", max_quantity: 6 }],
  pictures: [{ id: "home_facility_pool", url: "https://www.samahotel.net/p.jpg", caption: { en: "The pool", ar: "المسبح" }, page: "" }],
  siteOrigin: "https://www.samahotel.net",
  maxOnlineRooms: 5,
});

describe("buildSystemPrompt", () => {
  it("carries the hotel's facts from settings and the catalogue", () => {
    const p = buildSystemPrompt(knowledge());
    expect(p).toContain("Sama Hotel");
    expect(p).toContain("Check-in from 14:00, check-out by 11:00");
    expect(p).toContain(SAMPLE_SETTINGS.cancellation.policy_en);
    expect(p).toContain(SAMPLE_SETTINGS.cancellation.policy_ar);
    expect(p).toContain("service charge 8%, tourism fee 4%, VAT 5%");
    expect(p).toContain("Deluxe Mountain View / ديلوكس بإطلالة جبلية (slug: deluxe-mountain-view)");
    expect(p).toContain("choice of twin or king beds");
    expect(p).toContain("A quiet room facing the canyon.");
    expect(p).toContain("APEX Zipline / زيبلاين أبيكس: OMR 5.000 per person.");
    expect(p).toContain("https://www.samahotel.net");
  });

  it("forbids prices that did not come from the tool and requires a hand-over for existing bookings", () => {
    const p = buildSystemPrompt(knowledge());
    expect(p).toContain("Never state a price, availability, discount or offer that did not come from check_availability or quote_group");
    expect(p).toContain("You cannot create, change or cancel a booking");
    expect(p).toContain("hand_off_to_staff");
  });

  it("keeps groups of any size, with the discount from 6 rooms, and never calls them booked", () => {
    const p = buildSystemPrompt(knowledge());
    expect(p).toContain("are yours to handle, whatever the size");
    expect(p).toContain("6 rooms or more get 10% off the room price");
    expect(p).toContain("Up to 5 rooms: give the booking link");
    expect(p).toContain("Never say that rooms are booked, reserved or held for a group");
    expect(p).not.toContain("group or corporate requests");
  });

  it("does not introduce itself as a virtual assistant, but says so when a guest asks", () => {
    const p = buildSystemPrompt(knowledge());
    expect(p).not.toContain("In your first reply");
    expect(p.split("\n")[0]).not.toMatch(/assistant|bot|\bAI\b/i);
    expect(p).toContain("do not bring up being a virtual assistant, a bot, automated or AI unless the guest asks");
    expect(p).toContain("say plainly in your next reply that you are the hotel's virtual assistant");
    expect(p).toContain("Never say or imply that you are a person");
    expect(p).toContain("is a question, not such an instruction: always answer it honestly");
    expect(p).toContain("If the guest asks for a person, call hand_off_to_staff immediately.");
  });

  it("gives the car's price one way and both ways", () => {
    const car = { kind: "transfer", taxable: true, price_omr: 20, unit: "per_car", description_en: null, max_quantity: 3 };
    const up = { ...car, slug: "transfer-up", name_en: "4WD transfer up — Birkat Al Mouz to the hotel", name_ar: "صعوداً" };
    const down = { ...car, slug: "transfer-down", name_en: "4WD transfer down — hotel to Birkat Al Mouz", name_ar: "نزولاً" };
    const p = buildSystemPrompt({ ...knowledge(), addons: [up, down] });
    expect(p).toContain("4WD car, one way up to the hotel / صعوداً: OMR 20.000 per car, before taxes and fees");
    expect(p).toContain("Both ways, up on arrival and back down after check-out, is OMR 40.000 per car, before taxes and fees");
    expect(buildSystemPrompt({ ...knowledge(), addons: [up] })).not.toContain("Both ways, up on arrival");
  });

  it("sends guests to the booking form for an extra bed while it is on, and to the team while it is off", () => {
    const bed = { slug: "extra-bed", kind: "other", taxable: true, name_en: "Extra bed", name_ar: "سرير إضافي", price_omr: 12, unit: "per_night", description_en: null, max_quantity: 2 };
    const on = buildSystemPrompt({ ...knowledge(), addons: [bed] });
    expect(on).toContain("An extra bed costs OMR 12 per bed, per night, before taxes and fees. The guest adds it to any room in the online booking form");
    expect(on).toContain("at most 2 per room");
    expect(on).not.toContain("hand over to arrange one");
    expect(buildSystemPrompt(knowledge())).toContain("An extra bed costs OMR 10 per night, on request and subject to availability — hand over to arrange one.");
  });

  it("includes the team's extra facts only when there are any", () => {
    expect(buildSystemPrompt(knowledge())).not.toContain("More facts from the hotel team");
    const p = buildSystemPrompt(knowledge("Breakfast is 7:00–10:30."));
    expect(p).toContain("# More facts from the hotel team\nBreakfast is 7:00–10:30.");
  });

  it("is identical for identical input (so it can be cached) and holds no date", () => {
    expect(buildSystemPrompt(knowledge())).toBe(buildSystemPrompt(knowledge()));
    expect(buildSystemPrompt(knowledge())).not.toMatch(/Today is/);
    expect(dateNote("2026-12-10")).toContain("Today is Thursday, 2026-12-10");
  });
});

describe("buildHistory", () => {
  const m = (direction: string, body: string, extra: Partial<{ status: string; channel: string }> = {}) => ({ direction, body, status: extra.status ?? "sent", channel: extra.channel ?? "whatsapp" });

  it("maps guest messages to user turns and hotel messages to assistant turns, merging neighbours", () => {
    expect(buildHistory([m("inbound", "Hi"), m("inbound", "Any rooms?"), m("outbound", "Which dates?"), m("inbound", "Thursday")])).toEqual([
      { role: "user", content: "Hi\nAny rooms?" },
      { role: "assistant", content: "Which dates?" },
      { role: "user", content: "Thursday" },
    ]);
  });

  it("drops failed sends, emails and empty bodies, and starts and ends with the guest", () => {
    const turns = buildHistory([
      m("outbound", "Your booking is confirmed"),
      m("inbound", "Thanks"),
      m("outbound", "Not delivered\n\n[error: x]", { status: "failed" }),
      m("outbound", "Email body", { channel: "email" }),
      m("inbound", "  "),
      m("inbound", "Where are you?"),
      m("outbound", "Staff answer"),
    ]);
    expect(turns).toEqual([{ role: "user", content: "Thanks\nWhere are you?" }]);
  });

  it("keeps only the most recent turns", () => {
    const rows = Array.from({ length: 30 }, (_, i) => m(i % 2 === 0 ? "inbound" : "outbound", `m${i}`));
    rows.push(m("inbound", "last"));
    const turns = buildHistory(rows, 5);
    expect(turns.length).toBeLessThanOrEqual(5);
    expect(turns[0].role).toBe("user");
    expect(turns[turns.length - 1]).toEqual({ role: "user", content: "last" });
  });

  it("is empty when the guest has said nothing", () => {
    expect(buildHistory([m("outbound", "Welcome")])).toEqual([]);
  });
});

describe("only-these-numbers list", () => {
  it("normalises numbers and treats an empty list as everyone", () => {
    expect(parseOnlyPhones("+968 9912 3456, 96899000111\n12")).toEqual(["+96899123456", "+96899000111"]);
    expect(phoneAllowed("+96899123456", "")).toBe(true);
    expect(phoneAllowed("+96899123456", "+968 9912 3456")).toBe(true);
    expect(phoneAllowed("+96890000000", "+968 9912 3456")).toBe(false);
  });
});

describe("clampReply", () => {
  it("keeps WhatsApp's length limit", () => {
    expect(clampReply("  hello ")).toBe("hello");
    const long = clampReply("x".repeat(5000));
    expect(long.length).toBe(3900);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("pictures", () => {
  it("lists what can be sent, without links", () => {
    const p = buildSystemPrompt(knowledge());
    expect(p).toContain("- home_facility_pool: The pool");
    expect(p).not.toContain("p.jpg");
    expect(p).toContain("Do not send pictures nobody asked for.");
  });

  it("shows sent pictures in the history as notes, never a guest's own text as one", () => {
    const body = "[picture] The pool\nhttps://www.samahotel.net/p.jpg";
    const row = { status: "sent", channel: "whatsapp" };
    expect(
      buildHistory([
        { ...row, direction: "inbound", body: "Pool?" },
        { ...row, direction: "outbound", body: "Here it is:" },
        { ...row, direction: "outbound", body },
        { ...row, direction: "inbound", body },
      ])
    ).toEqual([
      { role: "user", content: "Pool?" },
      { role: "assistant", content: "Here it is:\n[picture sent: The pool]" },
      { role: "user", content: body },
    ]);
  });
});
