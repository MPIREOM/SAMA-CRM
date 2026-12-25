import { describe, expect, it } from "vitest";
import { TRANSFER_WAY_NAMES, addonNameOf, joinTransfers } from "../transfers";

const line = (slug: string, qty = 1, total = 20) => ({ slug, qty, total });
const join = (lines: ReturnType<typeof line>[]) =>
  joinTransfers(
    lines,
    (l) => l.slug,
    (up, down) => up.qty === down.qty,
    (up, down) => ({ slug: "both", qty: up.qty, total: up.total + down.total })
  );

describe("the 4WD car", () => {
  it("calls the first catalogue names one way, and keeps a name staff wrote", () => {
    const up = { slug: "transfer-up", name_en: "4WD transfer up — Birkat Al Mouz to the hotel", name_ar: "نقل بسيارة دفع رباعي صعوداً — من بركة الموز إلى الفندق" };
    expect(addonNameOf(up, "en")).toBe(TRANSFER_WAY_NAMES.up.en);
    expect(addonNameOf(up, "ar")).toBe(TRANSFER_WAY_NAMES.up.ar);
    expect(addonNameOf({ ...up, name_en: "Jeep to the top" }, "en")).toBe("Jeep to the top");
    expect(addonNameOf({ slug: "breakfast", name_en: "Breakfast", name_ar: "" }, "ar")).toBe("Breakfast");
  });

  it("joins a car up and a car down into both ways, in the place of the first", () => {
    expect(join([line("breakfast", 1, 5), line("transfer-up"), line("lunch", 1, 7), line("transfer-down")])).toEqual([
      line("breakfast", 1, 5),
      { slug: "both", qty: 1, total: 40 },
      line("lunch", 1, 7),
    ]);
    expect(join([line("transfer-down", 2, 40), line("transfer-up", 2, 40)])).toEqual([{ slug: "both", qty: 2, total: 80 }]);
  });

  it("leaves one way, and different numbers of cars, as they are", () => {
    expect(join([line("transfer-up")])).toEqual([line("transfer-up")]);
    expect(join([line("transfer-up", 2, 40), line("transfer-down", 1)])).toEqual([line("transfer-up", 2, 40), line("transfer-down", 1)]);
  });
});
