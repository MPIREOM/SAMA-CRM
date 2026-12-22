import { describe, expect, it } from "vitest";
import { COLOR_TEST_REFERENCE, isColorTest, renderColorTest } from "../templates/color-test";

describe("temporary color test email", () => {
  it("replaces only the confirmation email of the one test booking", () => {
    expect(isColorTest(COLOR_TEST_REFERENCE, "confirmation", "email")).toBe(true);
    expect(isColorTest("SAMA-26-AAAAAA", "confirmation", "email")).toBe(false);
    expect(isColorTest(COLOR_TEST_REFERENCE, "confirmation", "whatsapp")).toBe(false);
    expect(isColorTest(COLOR_TEST_REFERENCE, "pre_arrival", "email")).toBe(false);
    expect(isColorTest(COLOR_TEST_REFERENCE, "post_stay", "email")).toBe(false);
  });

  it("holds every block and no booking details", () => {
    const { html } = renderColorTest();
    for (const l of ["A", "B", "C", "D", "E", "F", "H", "I", "J", "K"]) expect(html).toContain(`>${l}</strong>`);
    expect(html).toContain("color-test-g.png");
    expect(html).toContain("L5</td>");
    expect(html).not.toContain(COLOR_TEST_REFERENCE);
  });
});
