import { describe, expect, it, vi } from "vitest";
import type { AvailabilityRow, QuoteResult } from "@/lib/bk/types";
import { bookingLink, BOT_TOOLS, runTool, type ToolDeps } from "../tools";

const row = (slug: string, over: Partial<AvailabilityRow> = {}): AvailabilityRow => ({
  room_type_id: `id-${slug}`,
  slug,
  available_count: 3,
  nightly: [],
  room_subtotal: 100,
  min_stay: 1,
  min_stay_ok: true,
  fits_capacity: true,
  ...over,
});

const quote = (over: Partial<QuoteResult> = {}) => ({ nights: 2, total: 118, room_subtotal: 100, web_available_count: 2, ...over }) as QuoteResult;

function deps(rows: AvailabilityRow[] | string, quotes: Record<string, QuoteResult | null> = {}): ToolDeps & { handoffs: unknown[] } {
  const handoffs: unknown[] = [];
  return {
    handoffs,
    searchAvailability: vi.fn(async () => (typeof rows === "string" ? { rows: null, error: rows } : { rows, error: null })),
    getQuote: vi.fn(async ({ roomTypeId }: { roomTypeId: string }) => {
      const q = roomTypeId in quotes ? quotes[roomTypeId] : quote();
      return q ? { quote: q, error: null } : { quote: null, error: "sold_out" };
    }),
    roomNames: new Map([
      ["deluxe", { en: "Deluxe Room", ar: "غرفة ديلوكس", maxAdults: 2, maxChildren: 1 }],
      ["suite", { en: "Sama Suite", ar: "جناح سما", maxAdults: 4, maxChildren: 2 }],
    ]),
    maxRooms: 5,
    onGroupRequest: vi.fn(async () => true),
    siteOrigin: "https://www.samahotel.net",
    pictures: [1, 2, 3, 4].map((n) => ({ id: `chalet-${n}`, url: `https://www.samahotel.net/${n}.jpg`, caption: { en: `Chalet ${n}`, ar: `شاليه ${n}` }, page: "rooms/chalet" })),
    pictureReachable: async () => true,
    chosen: { pictures: [], language: "en" },
    onStopOffers: vi.fn(async () => {}),
    onHandoff: (h) => {
      handoffs.push(h);
    },
  };
}

const INPUT = { check_in: "2026-12-10", check_out: "2026-12-12", adults: 2, children: 1, language: "ar" };

describe("tool definitions", () => {
  it("are strict schemas the model cannot stray from", () => {
    expect(BOT_TOOLS.map((t) => t.name)).toEqual(["check_availability", "quote_group", "request_group_booking", "send_pictures", "stop_offers", "hand_off_to_staff"]);
    for (const t of BOT_TOOLS) {
      expect(t.strict).toBe(true);
      expect(t.input_schema.additionalProperties).toBe(false);
    }
  });
});

describe("stop_offers", () => {
  it("records the request, and says so only when it was recorded", async () => {
    const d = deps([]);
    expect(await runTool("stop_offers", {}, d)).toMatchObject({ isError: false, content: expect.stringContaining("no more offers") });
    expect(d.onStopOffers).toHaveBeenCalledTimes(1);
    d.onStopOffers = async () => {
      throw new Error("db down");
    };
    expect(await runTool("stop_offers", {}, d)).toMatchObject({ isError: true, content: expect.not.stringContaining("Done") });
  });
});

describe("check_availability", () => {
  it("returns the tax-inclusive total and a booking link in the guest's language", async () => {
    const d = deps([row("deluxe")]);
    const out = await runTool("check_availability", INPUT, d);
    expect(out.isError).toBe(false);
    const data = JSON.parse(out.content);
    expect(data.available_rooms).toEqual([
      {
        room: "Deluxe Room",
        room_ar: "غرفة ديلوكس",
        rooms_left: 2,
        nights: 2,
        total_omr_including_taxes: "118",
        room_rate_omr_before_taxes: "100.000",
        booking_link: "https://www.samahotel.net/ar/book/deluxe?checkin=2026-12-10&checkout=2026-12-12&adults=2&children=1",
      },
    ]);
    expect(d.searchAvailability).toHaveBeenCalledWith("2026-12-10", "2026-12-12", 2, 1);
  });

  it("never offers a room that is full, too small, over the online limit, or has no price", async () => {
    const d = deps([row("deluxe", { available_count: 0 }), row("suite", { fits_capacity: false }), row("online-capped"), row("unpriced")], {
      "id-online-capped": quote({ web_available_count: 0 }),
      "id-unpriced": null,
    });
    const data = JSON.parse((await runTool("check_availability", INPUT, d)).content);
    expect(data.available_rooms).toEqual([]);
    expect(data.note).toContain("Nothing is available online");
    // Full and too-small rooms are not even priced.
    expect(d.getQuote).toHaveBeenCalledTimes(2);
  });

  it("explains a minimum-stay rule instead of offering the room", async () => {
    const data = JSON.parse((await runTool("check_availability", INPUT, deps([row("deluxe", { min_stay: 3, min_stay_ok: false })]))).content);
    expect(data.available_rooms).toEqual([]);
    expect(data.not_bookable).toEqual([{ room: "Deluxe Room", room_ar: "غرفة ديلوكس", reason: "minimum stay is 3 nights for these dates" }]);
  });

  it("says when the party is too large for any room", async () => {
    const data = JSON.parse((await runTool("check_availability", INPUT, deps([row("deluxe", { fits_capacity: false })]))).content);
    expect(data.note).toContain("No single room fits this many guests");
  });

  it("turns engine errors into instructions, not prices", async () => {
    const past = await runTool("check_availability", INPUT, deps("past_date"));
    expect(past).toEqual({ isError: true, content: expect.stringContaining("in the past") });
    const odd = await runTool("check_availability", INPUT, deps("something else"));
    expect(odd.content).toContain("Hand over to staff");
  });

  it("rejects malformed input without touching the booking engine", async () => {
    const d = deps([row("deluxe")]);
    const out = await runTool("check_availability", { ...INPUT, check_in: "next Thursday" }, d);
    expect(out.isError).toBe(true);
    expect(d.searchAvailability).not.toHaveBeenCalled();
  });
});

describe("hand_off_to_staff and failures", () => {
  it("records the hand-over", async () => {
    const d = deps([]);
    const out = await runTool("hand_off_to_staff", { reason: "existing_booking", summary: "Wants to move SAMA-26-ABC123 to Friday." }, d);
    expect(out.isError).toBe(false);
    expect(d.handoffs).toEqual([{ reason: "existing_booking", summary: "Wants to move SAMA-26-ABC123 to Friday." }]);
  });

  it("still hands over when the model's input is malformed", async () => {
    const d = deps([]);
    await runTool("hand_off_to_staff", {}, d);
    expect(d.handoffs).toEqual([{ reason: "other", summary: "" }]);
  });

  it("never throws: unknown tools and crashes come back as errors", async () => {
    expect((await runTool("delete_everything", {}, deps([]))).isError).toBe(true);
    const d = deps([]);
    d.searchAvailability = vi.fn(async () => {
      throw new Error("db down");
    });
    const out = await runTool("check_availability", INPUT, d);
    expect(out).toEqual({ isError: true, content: expect.stringContaining("db down") });
  });
});

describe("bookingLink", () => {
  it("matches the guest site's search parameters", () => {
    expect(bookingLink("https://x.test", "en", "sama-suite", { check_in: "2027-01-01", check_out: "2027-01-03", adults: 2, children: 0 })).toBe(
      "https://x.test/en/book/sama-suite?checkin=2027-01-01&checkout=2027-01-03&adults=2&children=0"
    );
  });
});

describe("send_pictures", () => {
  const ids = (d: ToolDeps) => d.chosen.pictures.map((p) => p.id);

  it("queues at most three, ignoring repeats and unknown ids", async () => {
    const d = deps([]);
    const r = await runTool("send_pictures", { pictures: ["chalet-1", "chalet-1", "https://evil.example/x.jpg", "chalet-2", "chalet-3", "chalet-4"], language: "ar" }, d);
    expect(r.isError).toBe(false);
    expect(ids(d)).toEqual(["chalet-1", "chalet-2", "chalet-3"]);
    expect(d.chosen.language).toBe("ar");
    expect(r.content).toContain("شاليه 1");
    await runTool("send_pictures", { pictures: ["chalet-4"], language: "ar" }, d);
    expect(ids(d)).toHaveLength(3);
  });

  it("says so when nothing can be sent", async () => {
    const d = deps([]);
    expect(await runTool("send_pictures", { pictures: ["bathroom"], language: "en" }, d)).toMatchObject({ isError: true, content: expect.stringContaining("nothing will be sent") });
    expect((await runTool("send_pictures", { pictures: [], language: "en" }, d)).isError).toBe(true);
    const down = { ...d, pictureReachable: async () => false };
    expect(await runTool("send_pictures", { pictures: ["chalet-1"], language: "en" }, down)).toMatchObject({ isError: true, content: expect.stringContaining("https://www.samahotel.net/en/rooms/chalet") });
    expect(ids(d)).toEqual([]);
  });

  it("leaves out a file WhatsApp would refuse and sends the rest", async () => {
    const d = { ...deps([]), pictureReachable: async (url: string) => !url.endsWith("/1.jpg") };
    await runTool("send_pictures", { pictures: ["chalet-1", "chalet-2"], language: "en" }, d);
    expect(ids(d)).toEqual(["chalet-2"]);
  });
});
