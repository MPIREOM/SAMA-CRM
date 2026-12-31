import { describe, expect, it } from "vitest";
import {
  ADDON_NOTE_MAX,
  addonSelectionSchema,
  addonSelectionsSchema,
  extrasFromJson,
  fieldErrors,
} from "../schemas";
import {
  addonUnitKey,
  bookingAddonLines,
  hasAddon,
  localizeAddon,
  groupAddonLines,
  groupBookingAddonLines,
  quoteAddonLines,
  type BookingAddonRow,
} from "../lib";
import { quantityIn } from "../addon-picker";
import { extraBedOf } from "@/lib/booking-engine/extra-bed";
import type { BkAddon } from "@/lib/database.types";

const LIMITS = [
  { slug: "apex-zipline", max_quantity: 10 },
  { slug: "transfer-up", max_quantity: 3 },
  { slug: "transfer-down", max_quantity: 3 },
];

describe("addonSelectionSchema", () => {
  it("coerces the quantity, trims and collapses the note", () => {
    const r = addonSelectionSchema.parse({ slug: "apex-zipline", quantity: "2", note: "  Arrival   day\n afternoon " });
    expect(r).toEqual({ slug: "apex-zipline", quantity: 2, note: "Arrival day afternoon" });
  });

  it("defaults the note to an empty string", () => {
    expect(addonSelectionSchema.parse({ slug: "transfer-up", quantity: 1 }).note).toBe("");
  });

  it("rejects fractional, negative and oversized quantities", () => {
    for (const quantity of ["1.5", "-1", "51", "abc"]) {
      const r = addonSelectionSchema.safeParse({ slug: "apex-zipline", quantity });
      expect(r.success, quantity).toBe(false);
      if (!r.success) expect(r.error.issues[0].message).toBe("addon_quantity");
    }
  });

  it("rejects malformed slugs", () => {
    const r = addonSelectionSchema.safeParse({ slug: "APEX Zipline!", quantity: 1 });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("addon_not_found");
  });

  it(`caps the note at ${ADDON_NOTE_MAX} characters`, () => {
    const ok = addonSelectionSchema.safeParse({ slug: "apex-zipline", quantity: 1, note: "x".repeat(ADDON_NOTE_MAX) });
    expect(ok.success).toBe(true);
    const long = addonSelectionSchema.safeParse({ slug: "apex-zipline", quantity: 1, note: "x".repeat(ADDON_NOTE_MAX + 1) });
    expect(long.success).toBe(false);
    if (!long.success) expect(fieldErrors(long.error)).toEqual({ note: "addonNote" });
  });
});

describe("addonSelectionsSchema", () => {
  const schema = addonSelectionsSchema(LIMITS);

  it("keeps known add-ons within their limit and drops zero quantities", () => {
    const r = schema.parse([
      { slug: "apex-zipline", quantity: "2", note: "Arrival day" },
      { slug: "transfer-up", quantity: "1" },
      { slug: "transfer-down", quantity: "0" },
    ]);
    expect(r).toEqual([
      { slug: "apex-zipline", quantity: 2, note: "Arrival day" },
      { slug: "transfer-up", quantity: 1, note: "" },
    ]);
  });

  it("accepts an empty list", () => {
    expect(schema.parse([])).toEqual([]);
  });

  it("rejects an unknown slug", () => {
    const r = schema.safeParse([{ slug: "helicopter", quantity: 1 }]);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("addon_not_found");
  });

  it("rejects a quantity above the catalogue limit", () => {
    const r = schema.safeParse([{ slug: "transfer-up", quantity: 4 }]);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("addon_quantity");
    expect(schema.safeParse([{ slug: "transfer-up", quantity: 3 }]).success).toBe(true);
  });

  it("rejects the same add-on listed twice", () => {
    const r = schema.safeParse([
      { slug: "apex-zipline", quantity: 1 },
      { slug: "apex-zipline", quantity: 1 },
    ]);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("addon_not_found");
  });

  it("ignores a zero-quantity entry for an unknown slug (nothing was actually chosen)", () => {
    expect(schema.parse([{ slug: "helicopter", quantity: 0 }])).toEqual([]);
  });
});

describe("extrasFromJson", () => {
  it("reads a room's hidden field; anything unreadable becomes an extra nobody sells", () => {
    const schema = addonSelectionsSchema(LIMITS);
    const raw = extrasFromJson(JSON.stringify([{ slug: "apex-zipline", quantity: 2, note: "Arrival day" }, { slug: "transfer-up", quantity: "1" }]));
    expect(schema.parse(raw)).toHaveLength(2);
    expect(extrasFromJson("")).toEqual([]);
    for (const bad of ["{", "7", '[{"quantity":1}]']) expect(schema.safeParse(extrasFromJson(bad)).success, bad).toBe(false);
  });
});

describe("extras of several rooms", () => {
  const breakfast = { slug: "breakfast", name_en: "Breakfast", name_ar: "الإفطار", quantity: 1, unit: "per_night", taxable: true, total: 10 } as never;
  const ride = { slug: "transfer-up", name_en: "Transfer", name_ar: "نقل", quantity: 1, unit: "per_car", taxable: true, total: 15 } as never;
  it("one line per extra, with the rooms that have the meal and the sum", () => {
    expect(groupAddonLines([[breakfast, ride], [breakfast], []], "en", 2)).toEqual([
      { key: "breakfast", name: "Breakfast", quantity: 1, nights: 2, rooms: 2, taxable: true, total: 20 },
      { key: "transfer-up", name: "Transfer", quantity: 1, taxable: true, total: 15 },
    ]);
  });
  it("a car up and a car down are one line, both ways", () => {
    const back = { slug: "transfer-down", name_en: "Transfer down", name_ar: "نقل", quantity: 1, unit: "per_car", taxable: true, total: 15 } as never;
    expect(groupAddonLines([[breakfast, ride, back], []], "en", 1)[1]).toEqual({ key: "transfer-up+transfer-down", name: "4WD car, both ways", quantity: 1, taxable: true, total: 30 });
  });
  it("a booking of one room keeps its lines as they were", () => {
    expect(groupAddonLines([[breakfast]], "en", 2)[0]).toEqual({ key: "breakfast", name: "Breakfast", quantity: 1, nights: 2, taxable: true, total: 10 });
    expect(groupBookingAddonLines([{ addons: undefined, nights: 2 }], "en")).toEqual([]);
  });
});

describe("extra bed", () => {
  const bed = { slug: "extra-bed", kind: "other", unit: "per_night" } as const;
  const line = (quantity: number) => ({ slug: "extra-bed", name_en: "Extra bed", name_ar: "سرير إضافي", quantity, unit: "per_night", taxable: true, total: quantity * 20 }) as never;
  it("has its own number in every room; meals and cars keep theirs", () => {
    expect([0, 1, 2].map((i) => quantityIn(bed, { quantity: 3, note: "", counts: [2, 0, 1] }, i, 3))).toEqual([2, 0, 1]);
    expect(quantityIn(bed, undefined, 0, 1)).toBe(0);
    expect([0, 1].map((i) => quantityIn({ slug: "breakfast", kind: "meal", unit: "per_night" }, { quantity: 1, note: "", without: [1] }, i, 2))).toEqual([1, 0]);
    expect([0, 1].map((i) => quantityIn({ slug: "transfer-up", kind: "transfer", unit: "per_car" }, { quantity: 2, note: "" }, i, 2))).toEqual([2, 0]);
  });
  it("adds the beds of all rooms up in one line, also when the rooms differ", () => {
    expect(groupAddonLines([[line(2)], [], [line(1)]], "en", 2)).toEqual([{ key: "extra-bed", name: "Extra bed", quantity: 3, nights: 2, counted: true, taxable: true, total: 60 }]);
  });
  it("is priced per bed", () => {
    expect(addonUnitKey("per_night", "other", "extra-bed")).toBe("per_bed_night");
  });
  it("has its row's price and limit while it is on, and the setting's price, on request, while it is off", () => {
    expect(extraBedOf([{ slug: "extra-bed", price_omr: "12.000", max_quantity: 2 }], 10)).toEqual({ price: 12, bookable: true, max: 2 });
    expect(extraBedOf([{ slug: "breakfast", price_omr: 5 }], 10)).toEqual({ price: 10, bookable: false, max: 1 });
  });
  it("never borrows the zipline's picture", () => {
    expect(localizeAddon({ ...APEX, slug: "extra-bed", kind: "other" }, "en").image).toBe("");
  });
});

const now = "2026-09-08T00:00:00.000Z";
const APEX: BkAddon = {
  id: "a1",
  slug: "apex-zipline",
  kind: "activity",
  name_en: "APEX Zipline",
  name_ar: "أبكس زيبلاين",
  tagline_en: "310 m over the canyon",
  tagline_ar: null,
  description_en: "Fly.",
  description_ar: null,
  price_omr: 5,
  unit: "per_person",
  max_quantity: 10,
  taxable: false,
  requires_note: true,
  note_hint_en: "Preferred day",
  note_hint_ar: null,
  image: null,
  details: { length_m: 310, website: "https://www.apexzipline.com", nested: { x: 1 } },
  is_active: true,
  sort_order: 10,
  created_at: now,
  updated_at: now,
};
const TRANSFER: BkAddon = { ...APEX, id: "a2", slug: "transfer-up", kind: "transfer", name_en: "4WD transfer up", name_ar: "نقل صعوداً", unit: "per_car", max_quantity: 3, price_omr: 15, image: "/images/addons/transfer.jpg" };

describe("localizeAddon", () => {
  it("picks the locale copy, falls back to English and keeps scalar details only", () => {
    const en = localizeAddon(APEX, "en");
    const ar = localizeAddon(APEX, "ar");
    expect(en.name).toBe("APEX Zipline");
    expect(ar.name).toBe("أبكس زيبلاين");
    expect(ar.tagline).toBe("310 m over the canyon");
    expect(ar.noteHint).toBe("Preferred day");
    expect(en.details).toEqual({ length_m: 310, website: "https://www.apexzipline.com" });
    expect(en.image).toBe("/images/addons/apex-zipline.jpg");
    expect(en.unit).toBe("per_person");
    expect(en.kind).toBe("activity");
  });

  it("labels per_person activities as per rider, everything else by unit", () => {
    expect(addonUnitKey("per_person", "activity")).toBe("per_rider");
    expect(addonUnitKey("per_person", "other")).toBe("per_person");
    expect(addonUnitKey("per_car", "transfer")).toBe("per_car");
  });
});

describe("price lines", () => {
  it("maps quote add-ons to localized lines, dropping zero quantities", () => {
    const lines = quoteAddonLines(
      [
        { addon_id: "a1", slug: "apex-zipline", kind: "activity", name_en: "APEX Zipline", name_ar: "أبكس زيبلاين", unit: "per_person", quantity: 2, unit_price: 5, total: 10, taxable: false, note: null },
        { addon_id: "a2", slug: "transfer-up", kind: "transfer", name_en: "4WD transfer up", name_ar: "نقل", unit: "per_car", quantity: 0, unit_price: 15, total: 0, taxable: false, note: null },
      ],
      "ar"
    );
    expect(lines).toEqual([{ key: "apex-zipline", name: "أبكس زيبلاين", quantity: 2, total: 10 }]);
  });

  it("maps stored booking add-ons and skips cancelled rows", () => {
    const rows: BookingAddonRow[] = [
      { id: "r1", booking_id: "b", addon_id: "a1", quantity: 2, unit_price_omr: 5, total_omr: 10, taxable: false, note: null, status: "requested", created_at: now, updated_at: now, addon: APEX },
      { id: "r2", booking_id: "b", addon_id: "a2", quantity: 1, unit_price_omr: 15, total_omr: 15, taxable: false, note: "1 PM", status: "cancelled", created_at: now, updated_at: now, addon: TRANSFER },
    ];
    expect(bookingAddonLines(rows, "en")).toEqual([{ key: "r1", name: "APEX Zipline", quantity: 2, total: 10 }]);
    expect(hasAddon(rows, "apex-zipline")).toBe(true);
    expect(hasAddon(rows, "transfer-up")).toBe(false);
    expect(bookingAddonLines(undefined, "en")).toEqual([]);
  });
});

describe("meals (per room, per night, before taxes)", () => {
  const BREAKFAST: BkAddon = { ...APEX, id: "m1", slug: "breakfast", kind: "meal", name_en: "Breakfast", name_ar: "الإفطار", unit: "per_night", max_quantity: 1, taxable: true, requires_note: false };

  it("prices read per room, per night; other nightly add-ons stay per night", () => {
    const meal = localizeAddon(BREAKFAST, "en");
    expect([meal.kind, meal.taxable, meal.maxQuantity]).toEqual(["meal", true, 1]);
    expect(addonUnitKey(meal.unit, meal.kind)).toBe("per_room_night");
    expect(addonUnitKey("per_night", "other")).toBe("per_night");
  });

  it("quote and booking lines carry the nights and the taxable flag", () => {
    const quoted = quoteAddonLines(
      [{ addon_id: "m1", slug: "breakfast", kind: "meal", name_en: "Breakfast", name_ar: "الإفطار", unit: "per_night", quantity: 1, unit_price: 5, total: 10, taxable: true, note: null }],
      "ar",
      2
    );
    expect(quoted).toEqual([{ key: "breakfast", name: "الإفطار", quantity: 1, nights: 2, taxable: true, total: 10 }]);
    const row: BookingAddonRow = { id: "r9", booking_id: "b", addon_id: "m1", quantity: 1, unit_price_omr: 5, total_omr: 15, taxable: true, note: null, status: "requested", created_at: now, updated_at: now, addon: BREAKFAST };
    expect(bookingAddonLines([row], "en", 3)).toEqual([{ key: "r9", name: "Breakfast", quantity: 1, nights: 3, taxable: true, total: 15 }]);
    // In an offer's price: a line at no charge, never mixed with a paid one of another room.
    const free = { ...row, id: "r10", unit_price_omr: 0, total_omr: 0 };
    expect(bookingAddonLines([free], "en", 2)).toEqual([{ key: "r10", name: "Breakfast", quantity: 1, nights: 2, taxable: true, included: true, total: 0 }]);
    expect(groupBookingAddonLines([{ nights: 2, addons: [free] }, { nights: 2, addons: [row] }], "en")).toHaveLength(2);
  });
});
