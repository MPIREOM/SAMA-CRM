import { describe, expect, it } from "vitest";
import { COUNTRY_CODES, countriesFor, fromWaId, joinPhone, marketFromPhone, normalizePhone } from "../phone";

describe("joinPhone", () => {
  it("puts the picked country code in front of a local number", () => {
    expect(joinPhone("+968", "9123 4567")).toBe("+96891234567");
    expect(joinPhone("+966", "0501234567")).toBe("+966501234567");
  });
  it("takes a whole number as it is, whatever country is picked", () => {
    expect(joinPhone("+968", "+968 9123 4567")).toBe("+96891234567");
    expect(joinPhone("+968", "+34 612 345 678")).toBe("+34612345678");
    expect(joinPhone("+968", "0034 612 345 678")).toBe("+34612345678");
  });
  it("has nothing without a number", () => {
    expect(joinPhone("+968", "  ")).toBe(null);
    expect(joinPhone("+968", "12")).toBe(null);
  });
});

describe("COUNTRY_CODES", () => {
  it("offers every country once, Oman and the GCC first", () => {
    const codes = COUNTRY_CODES.map((c) => c.code);
    expect(codes.length).toBeGreaterThan(200);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.slice(0, 6)).toEqual(["+968", "+966", "+971", "+965", "+974", "+973"]);
    expect(COUNTRY_CODES.find((c) => c.iso === "IQ")).toEqual({ code: "+964", iso: "IQ", en: "Iraq", ar: "العراق", flag: "🇮🇶" });
  });

  it("has no code that is the start of another, so a whole number names one country", () => {
    const codes = COUNTRY_CODES.map((c) => c.code);
    expect(codes.filter((a) => codes.some((b) => a !== b && b.startsWith(a)))).toEqual([]);
  });

  it("lists the same countries in Arabic, by Arabic name without the article", () => {
    const ar = countriesFor("ar");
    expect(ar).toHaveLength(COUNTRY_CODES.length);
    expect(ar[0].iso).toBe("OM");
    const at = (iso: string) => ar.findIndex((c) => c.iso === iso);
    expect(at("JO")).toBeLessThan(at("SY"));
    expect(at("SY")).toBeLessThan(at("IQ"));
    expect(at("IQ")).toBeLessThan(at("LB"));
  });
});

describe("normalizePhone", () => {
  it("drops a trunk 0 after any country's code", () => {
    expect(normalizePhone("+964 0770 123 4567")).toBe("+9647701234567");
    expect(normalizePhone("+962 079 012 3456")).toBe("+962790123456");
  });
  it("keeps a 0 that is part of the number, so a WhatsApp chat finds its guest", () => {
    expect(normalizePhone("+225 07 12 34 56 78")).toBe("+2250712345678");
    expect(fromWaId("2250712345678")).toBe("+2250712345678");
    expect(normalizePhone("+39 06 1234 5678")).toBe("+390612345678");
  });
  it("still reads Omani numbers the usual ways", () => {
    for (const typed of ["91234567", "+968 9123 4567", "0096891234567", "96891234567", "٩١٢٣٤٥٦٧"]) expect(normalizePhone(typed)).toBe("+96891234567");
  });
  it("leaves the markets as they were", () => {
    expect(["+96891234567", "+966501234567", "+9647701234567"].map(marketFromPhone)).toEqual(["Oman", "GCC", "International"]);
  });
});
