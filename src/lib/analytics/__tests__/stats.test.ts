import { describe, expect, it } from "vitest";
import { bookingFunnel, patternStats, revenueStats, sourceResults, trafficStats, type BookingRow, type WebEvent } from "../stats";

function ev(p: Partial<WebEvent>): WebEvent {
  return {
    created_at: "2026-11-01T08:00:00Z",
    kind: "pageview",
    visitor_id: "v1",
    session_id: "s1",
    path: "/en",
    page_type: "home",
    locale: "en",
    source: "direct",
    utm_campaign: null,
    country: "OM",
    device: "mobile",
    browser: "Safari",
    room_slug: null,
    booking_ref: null,
    ...p,
  };
}

function bk(p: Partial<BookingRow>): BookingRow {
  return {
    id: "b1",
    ref: "SAMA-26-AAAAAA",
    group_id: null,
    status: "confirmed",
    source: "website",
    room_type_id: "t1",
    check_in: "2026-11-01",
    check_out: "2026-11-03",
    nights: 2,
    adults: 2,
    children: 0,
    nightly_rates: [
      { date: "2026-11-01", rate: 50 },
      { date: "2026-11-02", rate: 60 },
    ],
    room_subtotal_omr: 110,
    discount_omr: 10,
    addons_omr: 5,
    service_charge_omr: 8,
    tourism_fee_omr: 4,
    municipality_fee_omr: 0,
    vat_omr: 6,
    total_omr: 123,
    promo_code: null,
    nationality: "om",
    created_at: "2026-10-25T10:00:00Z",
    ...p,
  };
}

describe("trafficStats", () => {
  it("counts visitors, sessions, bounces and credits the session's first source", () => {
    const events = [
      ev({ session_id: "s1", source: "google", path: "/en" }),
      ev({ session_id: "s1", source: "google", path: "/en/book", page_type: "results" }),
      ev({ session_id: "s2", visitor_id: "v2", source: "instagram", device: "desktop", created_at: "2026-11-02T08:00:00Z" }),
    ];
    const t = trafficStats(events, "2026-11-01", "2026-11-02");
    expect(t).toMatchObject({ visitors: 2, sessions: 2, pageviews: 3, bounceRate: 0.5 });
    expect(t.sources).toEqual([
      { key: "google", value: 1 },
      { key: "instagram", value: 1 },
    ]);
    expect(t.daily).toEqual([
      { date: "2026-11-01", visitors: 1, pageviews: 2 },
      { date: "2026-11-02", visitors: 1, pageviews: 1 },
    ]);
  });

  it("buckets days in Muscat time", () => {
    // 21:00 UTC on 1 Nov is 01:00 on 2 Nov in Muscat.
    const t = trafficStats([ev({ created_at: "2026-11-01T21:00:00Z" })], "2026-11-01", "2026-11-02");
    expect(t.daily.map((d) => d.pageviews)).toEqual([0, 1]);
  });
});

describe("bookingFunnel", () => {
  it("counts sessions per step and room interest", () => {
    const f = bookingFunnel([
      ev({ session_id: "a" }),
      ev({ session_id: "a", page_type: "results" }),
      ev({ session_id: "a", page_type: "booking", room_slug: "chalet" }),
      ev({ session_id: "a", kind: "booking_review", page_type: "booking", room_slug: "chalet" }),
      ev({ session_id: "a", page_type: "confirmation" }),
      ev({ session_id: "b", page_type: "results" }),
      ev({ session_id: "c" }),
    ]);
    expect(f.steps.map((s) => s.sessions)).toEqual([3, 2, 1, 1, 1]);
    expect(f.roomInterest).toEqual([{ key: "chalet", value: 1 }]);
    // A confirmation without the earlier steps still counts through the funnel.
    expect(bookingFunnel([ev({ session_id: "z", page_type: "confirmation" })]).steps.map((s) => s.sessions)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("revenueStats", () => {
  it("allocates nights, discount and taxes to the range", () => {
    const rooms = new Map([
      ["t1", 2],
      ["t2", 3],
    ]);
    // Only the night of 2 Nov is in range: rate 60 − half the 10 discount = 55.
    const r = revenueStats([bk({}), bk({ id: "x", status: "cancelled" })], rooms, "2026-11-02", "2026-11-02");
    expect(r.roomNightsAvailable).toBe(5);
    expect(r.roomNightsSold).toBe(1);
    expect(r.occupancy).toBeCloseTo(0.2);
    expect(r.roomRevenue).toBe(55);
    expect(r.adr).toBe(55);
    expect(r.revpar).toBe(11);
    expect(r.serviceCharge).toBe(4);
    expect(r.vat).toBe(3);
    expect(r.byCategory.find((c) => c.room_type_id === "t1")).toMatchObject({ sold: 1, available: 2, occupancy: 0.5 });
  });
});

describe("patternStats", () => {
  it("summarises sources, lead time, stay length, cancellations, add-ons and promos", () => {
    const p = patternStats(
      [bk({}), bk({ id: "b2", source: "walk_in", promo_code: "SAMA10", discount_omr: 5, created_at: "2026-11-01T05:00:00Z" }), bk({ id: "b3", status: "cancelled" })],
      [
        { booking_id: "b1", addon_id: "zip", quantity: 2, total_omr: 10, status: "requested" },
        { booking_id: "b3", addon_id: "zip", quantity: 1, total_omr: 5, status: "cancelled" },
      ],
    );
    expect(p).toMatchObject({ bookings: 3, live: 2, cancelled: 1, avgLengthOfStay: 2, avgPartySize: 2 });
    expect(p.cancellationRate).toBeCloseTo(1 / 3);
    expect(p.avgLeadTime).toBe(3.5); // 7 days and same day
    expect(p.leadTime.find((b) => b.key === "Same day")?.value).toBe(1);
    expect(p.bySource[0]).toEqual({ key: "website", bookings: 2, value: 123 });
    expect(p.addons).toEqual([{ addon_id: "zip", quantity: 2, revenue: 10, bookings: 1 }]);
    expect(p.promos).toEqual([{ code: "SAMA10", bookings: 1, discount: 5 }]);
    expect(p.nationalities).toEqual([{ key: "OM", value: 2 }]);
  });
});

describe("sourceResults", () => {
  const ad = { source: "instagram", utm_campaign: "long-weekend-view" };
  const at = (n: number) => `2026-11-01T08:0${n}:00Z`;

  it("credits visits, steps, WhatsApp and bookings to the ad that brought them", () => {
    const events = [
      ev({ ...ad, session_id: "a1", page_type: "results", path: "/ar/book" }),
      ev({ ...ad, session_id: "a1", page_type: "booking", path: "/ar/book/chalet", created_at: at(1) }),
      ev({ ...ad, session_id: "a1", page_type: "confirmation", booking_ref: "SAMA-26-AAAAAA", created_at: at(2) }),
      ev({ ...ad, session_id: "a2", page_type: "results", path: "/ar/book" }),
      ev({ ...ad, session_id: "a2", page_type: "results", kind: "whatsapp_click", created_at: at(3) }),
      ev({ ...ad, session_id: "a2", page_type: "results", kind: "whatsapp_click", created_at: at(4) }),
      ev({ source: "instagram", session_id: "s3" }),
    ];
    const r = sourceResults(events, [bk({})]);
    expect(r).toEqual([
      { key: "instagram|long-weekend-view", source: "instagram", campaign: "long-weekend-view", visits: 2, searched: 2, choseRoom: 1, whatsapp: 1, bookings: 1, value: 123 },
      { key: "instagram|", source: "instagram", campaign: null, visits: 1, searched: 0, choseRoom: 0, whatsapp: 0, bookings: 0, value: 0 },
    ]);
  });

  it("keeps a booking with its first visit when the guest reopens it from an email", () => {
    const r = sourceResults(
      [
        ev({ session_id: "later", source: "direct", page_type: "confirmation", booking_ref: "SAMA-26-AAAAAA", created_at: at(9) }),
        ev({ ...ad, session_id: "a1", page_type: "confirmation", booking_ref: "SAMA-26-AAAAAA", created_at: at(2) }),
      ],
      [bk({})],
    );
    expect(r.find((x) => x.campaign)).toMatchObject({ bookings: 1, value: 123 });
    expect(r.find((x) => !x.campaign)).toMatchObject({ bookings: 0 });
  });

  it("counts several rooms as one booking and leaves out cancelled rooms and desk bookings", () => {
    const seen = (ref: string, n: number) => ev({ ...ad, session_id: `s${n}`, page_type: "confirmation", booking_ref: ref });
    const events = [seen("G1", 1), seen("C1", 2), seen("D1", 3)];
    const r = sourceResults(events, [
      bk({ id: "g", ref: "G1", group_id: "g", total_omr: 100 }),
      bk({ id: "g2", ref: "G2", group_id: "g", total_omr: 60 }),
      bk({ id: "g3", ref: "G3", group_id: "g", total_omr: 40, status: "cancelled" }),
      bk({ id: "c", ref: "C1", status: "cancelled" }),
      bk({ id: "d", ref: "D1", source: "front_desk" }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ visits: 3, bookings: 1, value: 160 });
  });

  it("never cuts an ad off the list, however few visits it has", () => {
    const events = [
      ...Array.from({ length: 20 }, (_, i) => ev({ session_id: `p${i}`, source: `site${i}` })),
      ev({ ...ad, session_id: "a1" }),
    ];
    const r = sourceResults(events, [], 5);
    expect(r).toHaveLength(6);
    expect(r.some((x) => x.campaign === "long-weekend-view")).toBe(true);
  });
});
