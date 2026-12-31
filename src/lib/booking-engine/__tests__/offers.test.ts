import { describe, expect, it } from "vitest";
import { DEFAULT_TAXES, quoteFromNightly, roundOmr } from "../pricing";
import { cheapestFirst, cleanOffers, currentOffers, discountName, firstStay, lastArrival, lastDay, offerFor, offerOfBooking, quoteWithOffer, stayWith, type Offer } from "../offers";

const offer: Offer = {
  id: "o1",
  enabled: true,
  title_en: "Two nights",
  title_ar: "ليلتان",
  text_en: "",
  text_ar: "",
  nights: 2,
  prices: { chalet: 99 },
  book_from: "2027-01-10",
  book_until: "2027-02-20",
  stay_from: "2027-02-01",
  stay_until: "2027-02-27",
  with_code: false,
  breakfast: false,
  popup: true,
  popup_repeat: "once",
};
const nightly = [
  { date: "2027-02-08", rate: 65 },
  { date: "2027-02-09", rate: 65 },
];
const stay = { slug: "chalet", checkIn: "2027-02-08", checkOut: "2027-02-10", subtotal: 130, taxes: DEFAULT_TAXES, bookedOn: "2027-01-15" };
const find = (o: Partial<Offer>, s: Partial<typeof stay> = {}) => offerFor({ list: [{ ...offer, ...o }] }, { ...stay, ...s });

describe("the offer a stay gets", () => {
  it("is for exactly its nights, its rooms and its dates", () => {
    expect(find({})?.id).toBe("o1");
    expect(find({}, { checkOut: "2027-02-11", subtotal: 195 })).toBeNull();
    expect(find({}, { slug: "deluxe-city-view" })).toBeNull();
    expect(find({}, { checkIn: "2027-01-31", checkOut: "2027-02-02" })).toBeNull();
    // The last night is inside the offer: leaving on the 28th is fine, on 1 March is not.
    expect(find({}, { checkIn: "2027-02-26", checkOut: "2027-02-28" })?.id).toBe("o1");
    expect(find({}, { checkIn: "2027-02-27", checkOut: "2027-03-01" })).toBeNull();
  });

  it("starts and ends by itself, and staff can switch it off", () => {
    expect(find({}, { bookedOn: "2027-01-09" })).toBeNull();
    expect(find({}, { bookedOn: "2027-02-20" })?.id).toBe("o1");
    expect(find({}, { bookedOn: "2027-02-21" })).toBeNull();
    expect(find({ enabled: false })).toBeNull();
  });

  it("never makes a stay dearer, and the one that takes off most wins", () => {
    expect(find({ prices: { chalet: 500 } })).toBeNull();
    expect(offerFor({ list: [offer, { ...offer, id: "o2", prices: { chalet: 90 } }] }, stay)?.id).toBe("o2");
  });
});

describe("an offer with breakfast", () => {
  it("says so on the stay that has it and on the booking saved with it; one saved before the switch has none", () => {
    expect(find({ breakfast: true })?.breakfast).toBe(true);
    expect(find({})?.breakfast).toBeUndefined();
    const { breakfast: _none, ...older } = offer;
    expect(cleanOffers({ list: [older] }).list[0].breakfast).toBe(false);
    expect(cleanOffers({ list: [{ ...offer, breakfast: true }] }).list[0].breakfast).toBe(true);
    expect(offerOfBooking({ id: "o1", title_en: "Two nights", breakfast: true, discount: 5 })?.breakfast).toBe(true);
  });

  it("costs the guest nothing more", () => {
    expect(quoteWithOffer(nightly, DEFAULT_TAXES, find({ breakfast: true })).total).toBe(99);
  });
});

describe("the price with an offer", () => {
  it("is the price staff typed, taxes included, and its lines add up to it", () => {
    for (const price of [70, 89, 99, 120, 137]) {
      const q = quoteWithOffer(nightly, DEFAULT_TAXES, find({ prices: { chalet: price } }));
      expect(q.total).toBe(price);
      const lines = q.room_subtotal - q.discount + q.service_charge + q.tourism_fee + q.municipality_fee + q.vat;
      expect(Math.abs(roundOmr(lines - price)) <= 0.004).toBe(true);
    }
  });

  it("a promo code goes on top only where the offer says so; otherwise the lower price counts", () => {
    const code = { valid: true, percent: 10 };
    const alone = quoteWithOffer(nightly, DEFAULT_TAXES, find({}), code);
    expect([alone.total, alone.promo_applied, alone.offer?.id]).toEqual([99, false, "o1"]);
    const both = quoteWithOffer(nightly, DEFAULT_TAXES, find({ with_code: true }), code);
    expect([both.total < 99, both.promo_applied]).toEqual([true, true]);
    const small = quoteWithOffer(nightly, DEFAULT_TAXES, find({ prices: { chalet: 159 } }), code);
    expect([small.total, small.promo_applied, small.offer]).toEqual([quoteFromNightly(nightly, DEFAULT_TAXES, 10).total, true, null]);
  });

  it("names the discount line", () => {
    const hit = find({});
    expect(discountName([hit, hit, null], null, "en")).toBe("Two nights");
    expect(discountName([hit], "SAMA10", "ar")).toBe("ليلتان + SAMA10");
    expect(discountName([null], null, "en")).toBe("");
  });
});

describe("what guests see", () => {
  it("shows an offer from its first day to its last useful one", () => {
    expect(lastArrival(offer)).toBe("2027-02-26");
    expect(lastDay(offer)).toBe("2027-02-20");
    expect(lastDay({ ...offer, book_until: "2027-03-30" })).toBe("2027-02-26");
    expect(currentOffers([offer], "2027-01-09")).toEqual([]);
    expect(currentOffers([offer], "2027-02-20").length).toBe(1);
    expect(currentOffers([offer], "2027-02-21")).toEqual([]);
  });

  it("opens the rooms on the first stay that has it", () => {
    expect(firstStay(offer, "2027-01-15")).toEqual({ checkin: "2027-02-01", checkout: "2027-02-03" });
    expect(firstStay(offer, "2027-02-12")).toEqual({ checkin: "2027-02-12", checkout: "2027-02-14" });
  });

  it("keeps the guest's own arrival where the offer takes it", () => {
    expect(stayWith(offer, "2027-01-15", "2027-02-10")).toEqual({ checkin: "2027-02-10", checkout: "2027-02-12" });
    expect(stayWith(offer, "2027-01-15", "2027-02-27")).toEqual({ checkin: "2027-02-01", checkout: "2027-02-03" });
    expect(stayWith(offer, "2027-01-15", null)).toEqual({ checkin: "2027-02-01", checkout: "2027-02-03" });
  });

  it("leaves out a record that is not a whole offer", () => {
    expect(cleanOffers(null).list).toEqual([]);
    expect(cleanOffers({ list: [{ ...offer, prices: {} }, { ...offer, book_from: "soon" }, null, offer] }).list).toEqual([offer]);
  });
});

describe("the order of the rooms", () => {
  const rates: Record<string, number> = { "deluxe-mountain-view": 50, "deluxe-city-view": 40, "family-deluxe": 70, chalet: 65, "suite-city-view": 90, "suite-mountain-view": 95 };
  const list = (o: Partial<Offer> | null, change: Record<string, number> = {}) =>
    cheapestFirst(
      Object.entries({ ...rates, ...change }).map(([slug, rate]) => {
        const nights = nightly.map((night) => ({ ...night, rate }));
        const hit = o ? find(o, { slug, subtotal: rate * 2 }) : null;
        return { slug, quote: quoteWithOffer(nights, DEFAULT_TAXES, hit) };
      })
    ).map((r) => r.slug);

  it("starts with the lowest price", () => {
    expect(list(null)).toEqual(["deluxe-city-view", "deluxe-mountain-view", "chalet", "family-deluxe", "suite-city-view", "suite-mountain-view"]);
  });

  it("counts the offer in a room's price", () => {
    expect(list({ prices: { "suite-mountain-view": 80, "family-deluxe": 90 } })).toEqual(["suite-mountain-view", "family-deluxe", "deluxe-city-view", "deluxe-mountain-view", "chalet", "suite-city-view"]);
  });

  it("keeps the hotel's order where prices are equal, also with one offer price for all", () => {
    expect(list(null, { chalet: 50, "deluxe-city-view": 50 }).slice(0, 3)).toEqual(["deluxe-mountain-view", "deluxe-city-view", "chalet"]);
    expect(list({ prices: Object.fromEntries(Object.keys(rates).map((slug) => [slug, 79])) })).toEqual(Object.keys(rates));
  });
});
