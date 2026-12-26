import {
  describe,
  expect,
  it } from "vitest";
import {
  DEFAULT_TAXES,
  addDays,
  dayOfWeek,
  effectiveRate,
  bookingRounding,
  formatOmr,
  formatTotal,
  lineFormat,
  minStay,
  nightlyPrice,
  nightlyRates,
  nightsBetween,
  overlaps,
  quote,
  quoteFromNightly,
  roundOmr,
  roundTotal,
  roundingOf,
  taxesAndFees,
  type RatePlanLike,
  taxesOfBooking,
} from "../pricing";

const CHALET = "11111111-1111-1111-1111-111111111111";
const DELUXE = "22222222-2222-2222-2222-222222222222";

const weekend: RatePlanLike = {
  room_type_id: null,
  start_date: "2026-01-01",
  end_date: "2027-12-31",
  rate_omr: null,
  adjust_pct: 20,
  min_stay: 1,
  days_of_week: [4, 5], // Thu, Fri
  priority: 10,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

describe("rounding (OMR, 3 dp, half away from zero like Postgres)", () => {
  it("rounds to baisa", () => {
    expect(roundOmr(7.8624)).toBe(7.862);
    expect(roundOmr(7.8625)).toBe(7.863);
    expect(roundOmr(1.0005)).toBe(1.001);
    expect(formatOmr(165.11)).toBe("165.110");
  });

  it("the final price is a whole rial, half up, and older totals keep their baisa", () => {
    expect(roundTotal(180.232)).toBe(180);
    expect(roundTotal(58.8)).toBe(59);
    expect(roundTotal(70.5)).toBe(71);
    expect(roundTotal(70.499)).toBe(70);
    expect(formatTotal(180)).toBe("180");
    expect(formatTotal(49.392)).toBe("49.392");
  });

  it("the rounding line is the gap between the exact sum and the total; none on older bookings", () => {
    const parts = { room_subtotal: 132, discount: 0, addons_total: 25, service_charge: 10.56, tourism_fee: 5.28, municipality_fee: 0, vat: 7.392 };
    expect(roundingOf({ ...parts, total: 180 })).toBe(-0.232);
    expect(roundingOf({ ...parts, total: 180.232 })).toBe(0);
    expect(roundingOf({ ...parts, total: 155.232 })).toBe(0); // not a rounding: something else is off
    expect(bookingRounding({ room_subtotal_omr: 50, discount_omr: 0, addons_omr: 0, service_charge_omr: 4, tourism_fee_omr: 2, municipality_fee_omr: 0, vat_omr: 2.8, total_omr: 59 })).toBe(0.2);
  });

  it("every quote adds up: lines + rounding = total", () => {
    for (let rate = 20; rate < 140; rate += 0.731) {
      for (const pct of [0, 10, 15]) {
        const q = quoteFromNightly([{ date: "2026-09-19", rate: roundOmr(rate) }, { date: "2026-09-20", rate: 65 }], DEFAULT_TAXES, pct, [{ quantity: 1, unit_price: 7, unit: "per_night", taxable: true }]);
        expect(Number.isInteger(q.total)).toBe(true);
        expect(Math.abs(q.rounding)).toBeLessThanOrEqual(0.5);
        expect(roundOmr(q.room_subtotal - q.discount + q.addons_total + q.service_charge + q.tourism_fee + q.vat + q.rounding)).toBe(q.total);
        expect(roundingOf(q)).toBe(q.rounding);
      }
    }
  });
});

describe("dates", () => {
  it("counts nights and weekdays", () => {
    expect(nightsBetween("2026-09-17", "2026-09-20")).toBe(3);
    expect(nightsBetween("2026-09-20", "2026-09-17")).toBe(0);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayOfWeek("2026-09-17")).toBe(4); // Thursday
    expect(dayOfWeek("2026-09-19")).toBe(6); // Saturday
  });

  it("overlap rule is half-open (same-day turnover allowed)", () => {
    expect(overlaps("2026-09-10", "2026-09-12", "2026-09-12", "2026-09-14")).toBe(false);
    expect(overlaps("2026-09-10", "2026-09-13", "2026-09-12", "2026-09-14")).toBe(true);
    expect(overlaps("2026-09-12", "2026-09-14", "2026-09-10", "2026-09-13")).toBe(true);
    expect(overlaps("2026-09-01", "2026-09-30", "2026-09-10", "2026-09-11")).toBe(true);
  });
});

describe("rate plans", () => {
  it("applies the weekend +20% on Thu/Fri only", () => {
    const rates = nightlyRates(65, [weekend], CHALET, "2026-09-17", "2026-09-20");
    expect(rates).toEqual([
      { date: "2026-09-17", rate: 78 },
      { date: "2026-09-18", rate: 78 },
      { date: "2026-09-19", rate: 65 },
    ]);
  });

  it("highest priority wins, then room-type-specific over global, then newest", () => {
    const seasonal: RatePlanLike = {
      ...weekend,
      room_type_id: CHALET,
      days_of_week: null,
      rate_omr: 100,
      adjust_pct: null,
      priority: 10,
      created_at: "2026-02-01T00:00:00Z",
    };
    // Same priority as weekend plan; the chalet-specific one must win on Thursday.
    expect(effectiveRate(65, [weekend, seasonal], CHALET, "2026-09-17")).toBe(100);
    // Deluxe is not covered by the seasonal plan → weekend uplift applies.
    expect(effectiveRate(55, [weekend, seasonal], DELUXE, "2026-09-17")).toBe(66);
    // Higher priority beats specificity.
    const promo: RatePlanLike = { ...weekend, days_of_week: null, rate_omr: 40, adjust_pct: null, priority: 99 };
    expect(effectiveRate(65, [weekend, seasonal, promo], CHALET, "2026-09-17")).toBe(40);
  });

  it("inactive and out-of-range plans are ignored", () => {
    const off: RatePlanLike = { ...weekend, is_active: false };
    expect(effectiveRate(65, [off], CHALET, "2026-09-17")).toBe(65);
    const past: RatePlanLike = { ...weekend, start_date: "2020-01-01", end_date: "2020-12-31" };
    expect(effectiveRate(65, [past], CHALET, "2026-09-17")).toBe(65);
  });

  it("min stay comes from the winning plan for the check-in date", () => {
    const eid: RatePlanLike = {
      ...weekend,
      days_of_week: null,
      rate_omr: 120,
      adjust_pct: null,
      min_stay: 2,
      priority: 50,
      start_date: "2026-09-18",
      end_date: "2026-09-20",
    };
    expect(minStay([weekend, eid], CHALET, "2026-09-18")).toBe(2);
    expect(minStay([weekend, eid], CHALET, "2026-09-17")).toBe(1);
  });
});

describe("quote", () => {
  it("matches the database for the reference booking (2 chalet nights Thu+Fri, SAMA10)", () => {
    // Verified against bk_create_booking on 2026-09-07: subtotal 156, discount 15.6,
    // service 11.232, tourism 5.616, VAT 7.862, exact 165.110 → total 165.
    const q = quote(65, [weekend], CHALET, "2026-09-17", "2026-09-19", DEFAULT_TAXES, 10);
    expect(q.nights).toBe(2);
    expect(q.room_subtotal).toBe(156);
    expect(q.discount).toBe(15.6);
    expect(q.service_charge).toBe(11.232);
    expect(q.tourism_fee).toBe(5.616);
    expect(q.vat).toBe(7.862);
    expect(q.rounding).toBe(-0.11);
    expect(q.total).toBe(165);
  });

  it("taxes can be toggled individually and VAT can exclude fees", () => {
    const nightly = [{ date: "2026-09-19", rate: 100 }];
    const noVatOnFees = quoteFromNightly(nightly, { ...DEFAULT_TAXES, vat_on_fees: false });
    expect(noVatOnFees.vat).toBe(5);
    expect(noVatOnFees.total).toBe(117);
    const all = quoteFromNightly(nightly, DEFAULT_TAXES);
    expect(all.vat).toBe(5.6);
    expect(all.total).toBe(118); // 117.6
    const none = quoteFromNightly(nightly, {
      ...DEFAULT_TAXES,
      service_charge_enabled: false,
      tourism_fee_enabled: false,
      vat_enabled: false,
    });
    expect(none.total).toBe(100);
  });

  it("rounds each line to baisa, sums the rounded lines, then rounds the total", () => {
    const q = quoteFromNightly([{ date: "2026-09-19", rate: 33.333 }], DEFAULT_TAXES);
    expect(q.service_charge).toBe(2.667);
    expect(q.tourism_fee).toBe(1.333);
    expect(q.vat).toBe(1.867); // (33.333+2.667+1.333)=37.333 × 5% = 1.86665 → 1.867
    expect(q.total).toBe(39); // 39.2
  });

  it("empty stay quotes zero", () => {
    const q = quote(65, [weekend], CHALET, "2026-09-19", "2026-09-19");
    expect(q.nights).toBe(0);
    expect(q.total).toBe(0);
  });
});

describe("add-ons (APEX Zipline, 4WD transfers)", () => {
  // Verified against bk_quote on the live DB on 2026-09-08: Fri 18 + Sat 19 Sep chalet
  // (78 + 65 = 143), zipline ×2 (5 each), transfer up + down (15 each):
  // service 11.440, tourism 5.720, VAT 8.008, add-ons 40, exact 208.168 → total 208.
  const nightly = [
    { date: "2026-09-18", rate: 78 },
    { date: "2026-09-19", rate: 65 },
  ];
  it("untaxed add-ons are added after the room taxes", () => {
    const q = quoteFromNightly(nightly, DEFAULT_TAXES, 0, [
      { quantity: 2, unit_price: 5, unit: "per_person", taxable: false },
      { quantity: 1, unit_price: 15, unit: "per_car", taxable: false },
      { quantity: 1, unit_price: 15, unit: "per_car", taxable: false },
    ]);
    expect(q.room_subtotal).toBe(143);
    expect(q.addons_total).toBe(40);
    expect(q.service_charge).toBe(11.44);
    expect(q.tourism_fee).toBe(5.72);
    expect(q.vat).toBe(8.008);
    expect(q.total).toBe(208);
    expect(q.addons.map((a) => a.total)).toEqual([10, 15, 15]);
  });

  it("taxable add-ons join the taxable base; per_night multiplies by nights; zero quantities drop out", () => {
    const q = quoteFromNightly(nightly, DEFAULT_TAXES, 0, [
      { quantity: 1, unit_price: 10, unit: "per_night", taxable: true },
      { quantity: 0, unit_price: 5, unit: "per_person", taxable: false },
    ]);
    expect(q.addons).toHaveLength(1);
    expect(q.addons[0].total).toBe(20);
    expect(q.addons_total).toBe(20);
    // taxable base 163 → 13.04 + 6.52 + VAT on 182.56 = 9.128
    expect(q.service_charge).toBe(13.04);
    expect(q.tourism_fee).toBe(6.52);
    expect(q.vat).toBe(9.128);
    expect(q.total).toBe(192); // 191.688
  });

  it("a stay without add-ons is unchanged", () => {
    const q = quoteFromNightly(nightly, DEFAULT_TAXES);
    expect(q.addons).toEqual([]);
    expect(q.addons_total).toBe(0);
    expect(q.total).toBe(168); // 168.168
  });
});

describe("meals (OMR 5 / 7 / 7 per room, per night, before taxes)", () => {
  const meal = (unit_price: number) => ({ quantity: 1, unit_price, unit: "per_night" as const, taxable: true });

  it.each([
    [1, 19, 22.344],
    [3, 57, 67.032],
  ])("all three meals for %i night(s) add OMR %d before and %d after taxes", (nights, before, after) => {
    const nightly = Array.from({ length: nights }, (_, i) => ({ date: addDays("2027-01-10", i), rate: 50 }));
    const without = quoteFromNightly(nightly, DEFAULT_TAXES);
    const q = quoteFromNightly(nightly, DEFAULT_TAXES, 0, [meal(5), meal(7), meal(7)]);
    expect(q.addons_total).toBe(before);
    // Compared before the whole-rial rounding of each total.
    expect(roundOmr(q.total - q.rounding - (without.total - without.rounding))).toBeCloseTo(after, 3);
  });
});

describe("what guests read: a night, one taxes line, the total", () => {
  const stay = (rates: number[]) => rates.map((rate, i) => ({ date: addDays("2027-01-10", i), rate }));

  it("room + taxes and fees = total, in whole rials whenever the room is whole", () => {
    for (const rates of [[40], [65, 65], [65, 78], [90, 108, 108], [47.5]]) {
      const q = quoteFromNightly(stay(rates), DEFAULT_TAXES);
      expect(roundOmr(q.room_subtotal + taxesAndFees(q))).toBe(q.total);
      expect(Number.isInteger(taxesAndFees(q))).toBe(Number.isInteger(q.room_subtotal));
    }
  });

  it("still adds up with a discount and meals", () => {
    const q = quoteFromNightly(stay([65, 65]), DEFAULT_TAXES, 10, [{ quantity: 1, unit_price: 5, unit: "per_night", taxable: true }]);
    expect(roundOmr(q.room_subtotal - q.discount + q.addons_total + taxesAndFees(q))).toBe(q.total);
  });

  it("one format for lines read together", () => {
    expect([130, 23].map(lineFormat([130, 23]))).toEqual(["130", "23"]);
    expect([130, 23.688].map(lineFormat([130, 23.688]))).toEqual(["130.000", "23.688"]);
  });

  it("a price per night, an average only when the nights differ", () => {
    expect(nightlyPrice(stay([65, 65]))).toEqual({ amount: 65, varies: false });
    expect(nightlyPrice(stay([65, 78]))).toEqual({ amount: 72, varies: true }); // 71.5
    expect(nightlyPrice([])).toBe(null);
  });
});

describe("municipality fee (0024)", () => {
  const ON = { ...DEFAULT_TAXES, municipality_fee_enabled: true };
  const night = (rate: number) => [{ date: "2027-01-10", rate }];

  it("is off until the setting switches it on", () => {
    const q = quoteFromNightly(night(40), DEFAULT_TAXES);
    expect(q.municipality_fee).toBe(0);
    expect(q.total).toBe(47);
  });

  it("sits on the same base as the tourism fee and inside the VAT base", () => {
    const q = quoteFromNightly(night(40), ON);
    expect(q.municipality_fee).toBe(2);
    expect(q.vat).toBe(2.34); // (40 + 3.2 + 1.6 + 2) × 5 %
    expect(q.total).toBe(49); // 49.140 exact
    expect(q.rounding).toBe(-0.14);
    expect(taxesAndFees(q)).toBe(9);
  });

  it("the lines still add up to the total with a promo code and a meal", () => {
    const q = quoteFromNightly(night(65), ON, 10, [{ quantity: 1, unit_price: 5, unit: "per_night", taxable: true }]);
    expect(roundOmr(q.room_subtotal - q.discount + q.addons_total + taxesAndFees(q))).toBe(q.total);
  });

  it("a booking made before the fee keeps a price without it, a new one keeps the fee", () => {
    const old = { service_charge_omr: 3.2, tourism_fee_omr: 1.6, municipality_fee_omr: 0, vat_omr: 2.24 };
    expect(taxesOfBooking(ON, old).municipality_fee_enabled).toBe(false);
    expect(taxesOfBooking(ON, { ...old, municipality_fee_omr: 2 }).municipality_fee_enabled).toBe(true);
    expect(taxesOfBooking(DEFAULT_TAXES, old)).toEqual(DEFAULT_TAXES);
  });
});
