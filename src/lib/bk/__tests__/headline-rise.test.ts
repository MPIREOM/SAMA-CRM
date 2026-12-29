import { describe, expect, it } from "vitest";
import ar from "../../../../messages/ar.json";
import en from "../../../../messages/en.json";
import { HIDDEN_TOP, RISE_CLIP, RISE_END, RISE_START, headlineRises, phoneStill, riseLeft, skyClipPath } from "../headline-rise";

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

describe("riseLeft", () => {
  it("starts hidden, only ever climbs, and comes to rest", () => {
    expect(riseLeft(0)).toBe(1);
    expect(riseLeft(RISE_START)).toBe(1);
    expect(riseLeft(RISE_END)).toBe(0);
    expect(riseLeft(14)).toBe(0);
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

  it("hides the words completely before they start", () => {
    const lowest = Math.max(...roofBehindWords(RISE_START).filter((c) => c.x < 75).map((c) => c.y));
    expect(HIDDEN_TOP * 100).toBeGreaterThan(lowest);
  });
});
