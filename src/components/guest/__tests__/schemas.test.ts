import { describe, expect, it } from "vitest";
import {
  createBookingSchema,
  fieldErrors,
  guestDetailsSchema,
  parseSearchQuery,
  splitPhone,
  toE164,
} from "../schemas";

const LIMITS = { maxNights: 30, maxAdvanceDays: 365 };
const TODAY = "2026-09-07";

describe("parseSearchQuery", () => {
  it("keeps a valid query untouched", () => {
    const { query, fallback } = parseSearchQuery(
      { checkin: "2026-10-01", checkout: "2026-10-03", adults: "2", children: "1" },
      LIMITS,
      TODAY
    );
    expect(fallback).toBe(false);
    expect(query).toEqual({ checkin: "2026-10-01", checkout: "2026-10-03", adults: 2, children: 1 });
  });

  it("falls back to tonight for missing or garbage dates and flags it", () => {
    const { query, fallback } = parseSearchQuery({ checkin: "not-a-date", adults: "3" }, LIMITS, TODAY);
    expect(fallback).toBe(true);
    expect(query.checkin).toBe(TODAY);
    expect(query.checkout).toBe("2026-09-08");
    expect(query.adults).toBe(3); // usable values survive
    expect(query.children).toBe(0);
  });

  it("moves past check-ins to today, clamps guests and caps the stay length", () => {
    const { query, fallback } = parseSearchQuery(
      { checkin: "2026-09-01", checkout: "2026-12-01", adults: "9", children: "-2" },
      LIMITS,
      TODAY
    );
    expect(fallback).toBe(true);
    expect(query.checkin).toBe(TODAY);
    expect(query.checkout).toBe("2026-10-07"); // today + maxNights
    expect(query.adults).toBe(4);
    expect(query.children).toBe(0);
  });

  it("rejects an invalid calendar date such as 31 February", () => {
    const { query, fallback } = parseSearchQuery({ checkin: "2026-02-31", checkout: "2026-03-02" }, LIMITS, TODAY);
    expect(fallback).toBe(true);
    expect(query.checkin).toBe(TODAY);
  });
});

describe("toE164", () => {
  it("normalises Omani numbers with spaces, trunk zeros and Arabic-Indic digits", () => {
    expect(toE164("+968", "99 475 688")).toBe("+96899475688");
    expect(toE164("+968", "099475688")).toBe("+96899475688");
    expect(toE164("+968", "٩٩٤٧٥٦٨٨")).toBe("+96899475688");
  });

  it("returns null for numbers that are not valid for the country", () => {
    expect(toE164("+968", "123")).toBeNull();
    expect(toE164("+44", "99475688")).toBeNull();
    expect(toE164("+968", "7701234567")).toBeNull(); // Iraqi, with Oman still picked
  });

  it("takes numbers from abroad, however they are typed", () => {
    for (const typed of ["770 123 4567", "0770 123 4567", "٠٧٧٠١٢٣٤٥٦٧", "9647701234567"]) expect(toE164("+964", typed)).toBe("+9647701234567");
    for (const typed of ["+964 770 123 4567", "00964 770 123 4567", "٠٠٩٦٤٧٧٠١٢٣٤٥٦٧", "+964 0770 123 4567"]) expect(toE164("+968", typed)).toBe("+9647701234567");
    expect(toE164("+962", "0790123456")).toBe("+962790123456");
    expect(toE164("+31", "06 12345678")).toBe("+31612345678");
    expect(toE164("+7", "8 916 123-45-67")).toBe("+79161234567");
  });

  it("keeps a first 0 that belongs to the number", () => {
    expect(toE164("+39", "06 1234 5678")).toBe("+390612345678");
    expect(toE164("+225", "07 12 34 56 78")).toBe("+2250712345678");
  });
});

describe("splitPhone", () => {
  it("moves the country out of a whole number", () => {
    expect(splitPhone("+966 50 123 4567", "+968")).toEqual({ countryCode: "+966", phone: "501234567" });
    expect(splitPhone("0096899475688", "+971")).toEqual({ countryCode: "+968", phone: "99475688" });
    expect(splitPhone("+1 212 555 0100", "+968")).toEqual({ countryCode: "+1", phone: "2125550100" });
    expect(splitPhone("+964 770 123 4567", "+968")).toEqual({ countryCode: "+964", phone: "7701234567" });
    expect(splitPhone("٠٠٩٦٤٧٧٠١٢٣٤٥٦٧", "+968")).toEqual({ countryCode: "+964", phone: "7701234567" });
  });
  it("leaves a local number, and a code no country has, as typed", () => {
    expect(splitPhone("9947 5688", "+968")).toEqual({ countryCode: "+968", phone: "9947 5688" });
    expect(splitPhone("+999 1234", "+968")).toEqual({ countryCode: "+968", phone: "+999 1234" });
  });
});

describe("guestDetailsSchema", () => {
  const valid = {
    fullName: "Ahmed Al Nabhani",
    email: "Ahmed@Example.com",
    countryCode: "+968",
    phone: "99475688",
    preferredLang: "ar",
    specialRequests: "Late arrival",
    promoCode: "sama10",
  };

  it("accepts a valid guest and normalises email + promo code", () => {
    const parsed = guestDetailsSchema.parse(valid);
    expect(parsed.email).toBe("ahmed@example.com");
    expect(parsed.promoCode).toBe("SAMA10");
  });

  it("allows an empty email but rejects a malformed one", () => {
    expect(guestDetailsSchema.safeParse({ ...valid, email: "" }).success).toBe(true);
    const bad = guestDetailsSchema.safeParse({ ...valid, email: "nope" });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(fieldErrors(bad.error)).toEqual({ email: "email" });
  });

  it("asks for a name and a valid phone, and nothing about nationality", () => {
    const res = guestDetailsSchema.safeParse({ ...valid, fullName: "A", phone: "12" });
    expect(res.success).toBe(false);
    if (!res.success) expect(fieldErrors(res.error)).toEqual({ fullName: "name", phone: "phone" });
  });

  it("createBookingSchema insists on consent and a locale", () => {
    const base = { ...valid, rooms: "chalet.2.0", checkin: "2026-10-01", checkout: "2026-10-03", locale: "en" };
    const noConsent = createBookingSchema.safeParse({ ...base, consent: "" });
    expect(noConsent.success).toBe(false);
    if (!noConsent.success) expect(fieldErrors(noConsent.error).consent).toBe("consent");
    const ok = createBookingSchema.safeParse({ ...base, consent: "on" });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.rooms).toEqual([{ slug: "chalet", adults: 2, children: 0 }]);
  });

  it("createBookingSchema takes several rooms and refuses a list it cannot read", () => {
    const base = { ...valid, checkin: "2026-10-01", checkout: "2026-10-03", locale: "en", consent: "on" };
    const two = createBookingSchema.safeParse({ ...base, rooms: "chalet.2.0~deluxe-city-view.1.1" });
    expect(two.success && two.data.rooms).toHaveLength(2);
    for (const rooms of ["", "chalet", "chalet.0.0", "chalet.9.0", "chalet.2.0~", "../x.2.0"]) {
      expect(createBookingSchema.safeParse({ ...base, rooms }).success, rooms).toBe(false);
    }
  });
});
