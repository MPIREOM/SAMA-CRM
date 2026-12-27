import { describe, expect, it, vi } from "vitest";
import type { AvailabilityRow, QuoteResult } from "@/lib/bk/types";
import { DEFAULT_TAXES, quoteFromNightly } from "@/lib/booking-engine/pricing";
import type { GroupRequest } from "../tool-shared";
import { runTool, type ToolDeps } from "../tools";

const TAXES = { ...DEFAULT_TAXES, municipality_fee_enabled: true };
const RATES: Record<string, { rate: number; adults: number; children: number }> = {
  "deluxe-city-view": { rate: 40, adults: 2, children: 1 },
  chalet: { rate: 65, adults: 2, children: 1 },
  "family-deluxe": { rate: 70, adults: 2, children: 2 },
};

/** A hotel whose free rooms depend on the night. */
function deps(free: Record<string, number> | ((checkIn: string) => Record<string, number>), over: Partial<ToolDeps> = {}) {
  const requests: GroupRequest[] = [];
  const on = (d: string) => (typeof free === "function" ? free(d) : free);
  const d: ToolDeps = {
    searchAvailability: vi.fn(async (checkIn: string) => ({
      rows: Object.entries(on(checkIn)).map(([slug, n]) => ({ room_type_id: slug, slug, available_count: n, nightly: [], room_subtotal: RATES[slug].rate, min_stay: 1, min_stay_ok: true, fits_capacity: true }) as AvailabilityRow),
      error: null,
    })),
    getQuote: vi.fn(async ({ roomTypeId, checkIn, addons }) => {
      const nightly = [{ date: checkIn, rate: RATES[roomTypeId].rate }];
      const lines = (addons ?? []).map((a: { quantity: number }) => ({ quantity: a.quantity, unit_price: 5, unit: "per_night" as const, taxable: true, total: 5 }));
      const q = quoteFromNightly(nightly, TAXES, 0, lines);
      return { quote: { ...q, taxes: TAXES, addons: lines, web_available_count: on(checkIn)[roomTypeId] } as unknown as QuoteResult, error: null };
    }),
    roomNames: new Map(Object.entries(RATES).map(([slug, r]) => [slug, { en: slug, ar: `ع ${slug}`, maxAdults: r.adults, maxChildren: r.children }])),
    maxRooms: 5,
    onGroupRequest: vi.fn(async (r: GroupRequest) => {
      requests.push(r);
      return true;
    }),
    siteOrigin: "https://www.samahotel.net",
    pictures: [],
    pictureReachable: async () => true,
    chosen: { pictures: [], language: "en" },
    onStopOffers: async () => {},
    onHandoff: () => {},
    ...over,
  };
  return { d, requests };
}

const ASK = { check_in: "2027-01-10", check_out: "2027-01-11", adults: 10, children: 2, min_rooms: 0, rooms: [], meals: [], language: "en" };
const ROOMY = { "deluxe-city-view": 14, chalet: 14, "family-deluxe": 4 };
const quote = async (d: ToolDeps, over: Record<string, unknown> = {}) => {
  const out = await runTool("quote_group", { ...ASK, ...over }, d);
  return { ...out, data: out.isError ? null : JSON.parse(out.content) };
};

describe("quote_group", () => {
  it("gives 10 adults and 2 children 5 rooms at the normal price, with a link that books all of them", async () => {
    const { data } = await quote(deps(ROOMY).d);
    expect(data.options[0]).toEqual({
      option: "lowest price",
      number_of_rooms: 5,
      rooms: [{ room: "deluxe-city-view", room_ar: "ع deluxe-city-view", slug: "deluxe-city-view", count: 5, price_per_room_whole_stay_omr: "49" }],
      who_sleeps_where: "2 rooms with 2 adults and 1 child; 3 rooms with 2 adults",
      total_omr_including_taxes: "245",
      booking: "online",
      booking_link: "https://www.samahotel.net/en/book/rooms?checkin=2027-01-10&checkout=2027-01-11&rooms=deluxe-city-view.2.1%7Edeluxe-city-view.2.1%7Edeluxe-city-view.2.0%7Edeluxe-city-view.2.0%7Edeluxe-city-view.2.0",
    });
    expect(data.options.map((o: { option: string }) => o.option)).toEqual(["lowest price", "everyone in chalet"]);
  });

  it("takes 10% off from 6 rooms, and then the team books", async () => {
    const { data } = await quote(deps(ROOMY).d, { adults: 12, children: 0 });
    expect(data.options[0]).toMatchObject({ number_of_rooms: 6, total_omr_including_taxes: "264", total_without_discount_omr: "294", booking: "team" });
    expect(data.options[0].group_discount).toContain("10%");
    expect(data.options[0]).not.toHaveProperty("booking_link");
  });

  it("does not take the discount off meals", async () => {
    const { d } = deps(ROOMY);
    const { data } = await quote(d, { adults: 12, children: 0, meals: ["breakfast"] });
    expect(data.meals_included).toEqual(["breakfast"]);
    expect(data.options[0].total_omr_including_taxes).toBe(String(6 * 50)); // (36 + 5) × 1.2285 = 50.37
  });

  it("prices the rooms the guest chose, and refuses rooms that do not fit or are not free", async () => {
    const { d } = deps(ROOMY);
    const mix = await quote(d, { rooms: [{ room: "chalet", count: 3 }, { room: "deluxe-city-view", count: 3 }] });
    expect(mix.data.options).toHaveLength(1);
    expect(mix.data.options[0]).toMatchObject({ number_of_rooms: 6, total_omr_including_taxes: String(3 * 72 + 3 * 44) });
    expect(await quote(d, { rooms: [{ room: "chalet", count: 4 }] })).toMatchObject({ isError: true, content: expect.stringContaining("8 adults and 4 children") });
    expect(await quote(d, { rooms: [{ room: "chalet", count: 15 }] })).toMatchObject({ isError: true, content: expect.stringContaining("14 free, 15 asked") });
    expect(await quote(d, { rooms: [{ room: "tent", count: 5 }] })).toMatchObject({ isError: true, content: expect.stringContaining('no room type "tent"') });
  });

  it("offers nearby dates when the free rooms do not hold the group, and gives no price", async () => {
    const { d } = deps((night) => (night >= "2027-01-12" ? ROOMY : { "deluxe-city-view": 2, chalet: 1, "family-deluxe": 0 }));
    const { data } = await quote(d);
    expect(data.options).toEqual([]);
    expect(data).toMatchObject({ free_rooms_in_total: 3, free_rooms_sleep_in_total: "6 adults and 3 children" });
    expect(data.other_dates_with_enough_rooms).toEqual([
      { check_in: "2027-01-12", check_out: "2027-01-13" },
      { check_in: "2027-01-13", check_out: "2027-01-14" },
      { check_in: "2027-01-14", check_out: "2027-01-15" },
    ]);
    expect(JSON.stringify(data)).not.toContain("total_omr");
  });

  it("sends a small group to the team when the website takes fewer rooms", async () => {
    const { data } = await quote(deps(ROOMY, { maxRooms: 3 }).d);
    expect(data.options[0]).toMatchObject({ number_of_rooms: 5, booking: "team" });
    expect(data.options[0]).not.toHaveProperty("group_discount");
  });

  it("rejects bad input and passes on date problems", async () => {
    const { d } = deps(ROOMY);
    expect((await quote(d, { check_in: "Friday" })).isError).toBe(true);
    expect((await quote(d, { adults: 2, min_rooms: 3 })).content).toContain("at least one adult");
    d.searchAvailability = async () => ({ rows: null, error: "past_date" });
    expect((await quote(d)).content).toContain("in the past");
  });
});

const REQUEST = { check_in: "2027-01-10", check_out: "2027-01-11", adults: 12, children: 0, rooms: [{ room: "deluxe-city-view", count: 6 }], meals: [], guest_name: "Maryam", notes: "" };

describe("request_group_booking", () => {
  it("alerts the team with the price worked out again, and holds nothing", async () => {
    const { d, requests } = deps(ROOMY);
    const out = await runTool("request_group_booking", REQUEST, d);
    expect(out.isError).toBe(false);
    expect(out.content).toContain("OMR 264");
    expect(out.content).toContain("not held until then");
    expect(requests).toEqual([expect.objectContaining({ guestName: "Maryam", roomCount: 6, discountPct: 10, total: "264", normalTotal: "294", rooms: [{ name: "deluxe-city-view", count: 6, price: "44" }] })]);
  });

  it("does not alert when the rooms are gone, the name is missing or the guest can book online", async () => {
    const { d, requests } = deps(ROOMY);
    expect((await runTool("request_group_booking", { ...REQUEST, guest_name: " " }, d)).isError).toBe(true);
    expect((await runTool("request_group_booking", { ...REQUEST, adults: 4, rooms: [{ room: "chalet", count: 2 }] }, d)).content).toContain("can be booked online");
    expect((await runTool("request_group_booking", REQUEST, deps({ "deluxe-city-view": 3 }).d)).content).toContain("Not enough rooms");
    expect(requests).toEqual([]);
  });

  it("asks for a hand-over when nobody could be alerted", async () => {
    const { d } = deps(ROOMY, { onGroupRequest: async () => false });
    expect(await runTool("request_group_booking", REQUEST, d)).toMatchObject({ isError: true, content: expect.stringContaining("hand_off_to_staff") });
  });
});
