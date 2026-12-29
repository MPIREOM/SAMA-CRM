import { describe, expect, it } from "vitest";
import ar from "../../../../messages/ar.json";
import en from "../../../../messages/en.json";
import { HOTEL_WIDTH, RISE_CLEAR, RISE_CLIP, RISE_END, RISE_START, fittedSize, headlineRises, phoneStill, riseLeft, riseTravel, skyClipPath } from "../headline-rise";

describe("headlineRises", () => {
  it("rises on the clip it was measured on, in both languages", () => {
    expect(headlineRises(RISE_CLIP.src, en.home.heroTitle)).toBe(true);
    expect(headlineRises(RISE_CLIP.src, ar.home.heroTitle)).toBe(true);
  });

  it("stays plain on any other clip, and for a line too long for the sky", () => {
    expect(headlineRises("https://x.supabase.co/a.mp4", en.home.heroTitle)).toBe(false);
    expect(headlineRises("", en.home.heroTitle)).toBe(false);
    expect(headlineRises(RISE_CLIP.src, "A headline that goes on and on for several lines")).toBe(false);
  });

  it("the still belongs to our own clip only", () => {
    expect(phoneStill(RISE_CLIP.src)).toBe(RISE_CLIP.still);
    expect(phoneStill("https://x.supabase.co/a.mp4")).toBe("");
    expect(phoneStill("")).toBe("");
  });
});

describe("fittedSize", () => {
  it("makes a line as wide as the hotel, but never huge", () => {
    expect(fittedSize(0.08, 0.7)).toBeCloseTo((0.08 * HOTEL_WIDTH) / 0.7);
    expect(fittedSize(0.08, 0.05)).toBe(0.16);
    expect(fittedSize(0.08, 0)).toBe(0.08);
  });
});

describe("riseLeft", () => {
  it("starts hidden, only ever climbs, and comes to rest", () => {
    expect(riseLeft(0)).toBe(1);
    expect(riseLeft(RISE_START)).toBe(1);
    expect(riseLeft(RISE_END)).toBe(0);
    expect(riseLeft(14)).toBe(0);
    expect(riseLeft(3)).toBeGreaterThan(0.85); // slow: still mostly hidden after two seconds
    let before = 1;
    for (let t = 0; t <= RISE_END; t += 0.1) {
      expect(riseLeft(t)).toBeLessThanOrEqual(before);
      before = riseLeft(t);
    }
  });
});

/** The corners the words can stand behind (they fill the middle two thirds), as { x, y } in percent. */
function roofBehindWords(seconds: number): { x: number; y: number }[] {
  return skyClipPath(seconds)
    .replace(/^polygon\(|\)$/g, "")
    .split(", ")
    .map((corner) => corner.split(" ").map((v) => parseFloat(v)))
    .map(([x, y]) => ({ x, y }))
    .filter((c) => c.x > 18.7 && c.x < 82 && c.y > 0);
}

describe("skyClipPath", () => {
  it("follows the hotel's roof, which hardly moves while the drone climbs", () => {
    for (const t of [0, 1, 2, 3, 4, 5, 6, RISE_END]) {
      const roof = roofBehindWords(t).map((c) => c.y);
      expect(roof.length).toBeGreaterThan(10);
      expect(Math.min(...roof)).toBeGreaterThan(43);
      expect(Math.max(...roof)).toBeLessThan(47.6);
    }
  });

  // The page's own measures on a 1000 px high clip: line box, resting place, letter size.
  const lines = {
    ltr: { box: 45, size: 44, inkBottom: 49 },
    rtl: { box: 83, size: 64, inkBottom: 71 },
  } as const;

  it("hides the words completely before they start", () => {
    const lowest = Math.max(...roofBehindWords(RISE_START).filter((c) => c.x < 75).map((c) => c.y));
    for (const dir of ["ltr", "rtl"] as const) {
      const tips = 285 - lines[dir].box + riseTravel(1000, 285 - lines[dir].box, lines[dir].size, dir) + (dir === "ltr" ? 0.1 : -0.12) * lines[dir].size;
      expect(tips / 10).toBeGreaterThan(lowest);
    }
  });

  it("stands clear of the roof before the cut-out is lifted, and above the ridge after that", () => {
    const ridge = { 8: 433, 9: 404, 10: 372, 11: 336, 12: 304 }; // measured on the clip
    for (const dir of ["ltr", "rtl"] as const) {
      const { box, size, inkBottom } = lines[dir];
      const top = 285 - box;
      const bottomAt = (t: number) => top + inkBottom + riseTravel(1000, top, size, dir) * riseLeft(t);
      expect(bottomAt(RISE_CLEAR)).toBeLessThan(434);
      for (const [t, y] of Object.entries(ridge)) expect(bottomAt(Number(t))).toBeLessThan(y + 5);
    }
  });
});
