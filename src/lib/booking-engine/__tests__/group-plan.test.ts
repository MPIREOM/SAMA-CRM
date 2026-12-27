import { describe, expect, it } from "vitest";
import { bestRooms, cheapestRooms, countRooms, discountedTotal, groupDiscountPct, priceRooms, seatGuests, type RoomStock } from "../group-plan";
import { DEFAULT_TAXES } from "../pricing";

const type = (slug: string, price: number, maxAdults: number, maxChildren: number, free: number): RoomStock => ({ slug, price, groupPrice: Math.round(price * 0.9), maxAdults, maxChildren, free });
// The hotel on a quiet January night, per room with taxes and fees.
const HOTEL = [
  type("deluxe-city-view", 49, 2, 1, 14),
  type("deluxe-mountain-view", 61, 2, 1, 14),
  type("chalet", 80, 2, 1, 14),
  type("family-deluxe", 86, 2, 2, 4),
  type("sama-suite-city-view", 111, 4, 2, 2),
  type("sama-suite-mountain-view", 117, 4, 2, 2),
];
const limits = (slug: string) => HOTEL.find((t) => t.slug === slug)!;

describe("the group discount", () => {
  it("starts above 5 rooms", () => {
    expect([1, 5, 6, 40].map(groupDiscountPct)).toEqual([0, 0, 10, 10]);
  });

  it("comes off the room price before taxes, not off meals, and rounds like a promo code", () => {
    const q = { nightly: [{ date: "2027-01-10", rate: 40 }, { date: "2027-01-11", rate: 40 }], taxes: { ...DEFAULT_TAXES, municipality_fee_enabled: true }, addons: [] };
    expect(discountedTotal(q, 0)).toBe(98); // 80 × 1.2285 = 98.28
    expect(discountedTotal(q, 10)).toBe(88); // 72 × 1.2285 = 88.452
    const breakfast = { quantity: 1, unit_price: 5, unit: "per_night" as const, taxable: true };
    expect(discountedTotal({ ...q, addons: [breakfast] }, 10)).toBe(101); // (72 + 10) × 1.2285 = 100.737
  });
});

describe("cheapestRooms", () => {
  it("puts 10 adults and 2 children in 5 rooms", () => {
    expect(cheapestRooms({ adults: 10, children: 2 }, HOTEL)).toEqual([{ slug: "deluxe-city-view", count: 5 }]);
  });

  it("gives every family a room when asked", () => {
    expect(cheapestRooms({ adults: 10, children: 2 }, HOTEL, 7)).toEqual([{ slug: "deluxe-city-view", count: 7 }]);
  });

  it("goes on to the next room type when the cheapest runs out", () => {
    expect(cheapestRooms({ adults: 40, children: 0 }, HOTEL)).toEqual([
      { slug: "deluxe-city-view", count: 14 },
      { slug: "sama-suite-city-view", count: 2 },
      { slug: "sama-suite-mountain-view", count: 2 },
    ].map((r) => (r.slug === "sama-suite-mountain-view" ? { ...r, count: 1 } : r)));
  });

  it("finds rooms for the children too", () => {
    const rooms = cheapestRooms({ adults: 4, children: 4 }, HOTEL)!;
    expect(seatGuests({ adults: 4, children: 4 }, rooms, limits)).not.toBeNull();
    expect(rooms).toEqual([{ slug: "family-deluxe", count: 2 }]);
  });

  it("says no when the free rooms do not hold the group, or there are more rooms than adults", () => {
    const few = [type("deluxe-city-view", 49, 2, 1, 2), type("chalet", 80, 2, 1, 3)];
    expect(cheapestRooms({ adults: 10, children: 2 }, few)).not.toBeNull();
    expect(cheapestRooms({ adults: 11, children: 0 }, few)).toBeNull();
    expect(cheapestRooms({ adults: 2, children: 20 }, HOTEL)).toBeNull();
    expect(cheapestRooms({ adults: 2, children: 0 }, HOTEL, 3)).toBeNull();
    expect(cheapestRooms({ adults: 1, children: 0 }, [])).toBeNull();
  });

  it("is quick and always seats everyone, for every size the hotel can take", () => {
    const started = Date.now();
    for (let adults = 1; adults <= 108; adults += 1) {
      for (const children of [0, 3, Math.floor(adults / 3)]) {
        const party = { adults, children };
        const rooms = cheapestRooms(party, HOTEL);
        if (rooms) expect(seatGuests(party, rooms, limits), `${adults} + ${children}`).not.toBeNull();
      }
    }
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("bestRooms", () => {
  it("takes a sixth room when the discount makes it cheaper", () => {
    // 5 rooms: 4 city + 1 family = 282. 6 city rooms with 10% off = 264.
    expect(cheapestRooms({ adults: 10, children: 6 }, HOTEL)).toHaveLength(2);
    expect(bestRooms({ adults: 10, children: 6 }, HOTEL)).toEqual([{ slug: "deluxe-city-view", count: 6 }]);
  });

  it("does not add rooms otherwise", () => {
    expect(countRooms(bestRooms({ adults: 10, children: 2 }, HOTEL)!)).toBe(5);
    expect(countRooms(bestRooms({ adults: 2, children: 0 }, HOTEL)!)).toBe(1);
  });
});

describe("seatGuests and priceRooms", () => {
  it("shares the group out evenly with an adult in every room", () => {
    expect(seatGuests({ adults: 9, children: 2 }, [{ slug: "deluxe-city-view", count: 5 }], limits)).toEqual([
      { slug: "deluxe-city-view", adults: 2, children: 1 },
      { slug: "deluxe-city-view", adults: 2, children: 1 },
      { slug: "deluxe-city-view", adults: 2, children: 0 },
      { slug: "deluxe-city-view", adults: 2, children: 0 },
      { slug: "deluxe-city-view", adults: 1, children: 0 },
    ]);
    expect(seatGuests({ adults: 11, children: 0 }, [{ slug: "deluxe-city-view", count: 5 }], limits)).toBeNull();
    expect(seatGuests({ adults: 3, children: 0 }, [{ slug: "deluxe-city-view", count: 4 }], limits)).toBeNull();
  });

  it("charges 5 rooms the normal price and 6 rooms 10% less, mixed types included", () => {
    expect(priceRooms([{ slug: "deluxe-city-view", count: 5 }], HOTEL)).toEqual({ rooms: 5, discountPct: 0, normalTotal: 245, total: 245 });
    expect(priceRooms([{ slug: "deluxe-city-view", count: 5 }, { slug: "chalet", count: 1 }], HOTEL)).toEqual({ rooms: 6, discountPct: 10, normalTotal: 325, total: 292 });
  });
});
