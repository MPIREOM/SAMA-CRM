import { describe, expect, it } from "vitest";
import { joinPhone } from "../phone";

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
