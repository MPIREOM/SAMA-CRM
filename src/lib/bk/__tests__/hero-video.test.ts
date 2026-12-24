import { describe, expect, it } from "vitest";
import { MAX_VIDEO_BYTES, heroVideoButton, mayPlayHeroVideo, pickHeroVideo, videoProblem } from "../hero-video";

describe("pickHeroVideo", () => {
  it("gives each screen its own clip", () => {
    const both = { wide: "wide.mp4", phone: "phone.mp4" };
    expect(pickHeroVideo(both, true)).toBe("phone.mp4");
    expect(pickHeroVideo(both, false)).toBe("wide.mp4");
  });

  it("phones fall back to the wide clip; computers keep the photo rather than crop an upright one", () => {
    expect(pickHeroVideo({ wide: "wide.mp4", phone: "" }, true)).toBe("wide.mp4");
    expect(pickHeroVideo({ wide: "", phone: "phone.mp4" }, false)).toBe("");
    expect(pickHeroVideo({ wide: "", phone: "" }, true)).toBe("");
  });
});

describe("mayPlayHeroVideo", () => {
  it("plays on a normal connection, also where the browser reports none", () => {
    expect(mayPlayHeroVideo({ reducedMotion: false })).toBe(true);
    expect(mayPlayHeroVideo({ reducedMotion: false, saveData: false, effectiveType: "4g" })).toBe(true);
  });

  it("keeps the photo for less motion, less data or a slow line", () => {
    expect(mayPlayHeroVideo({ reducedMotion: true, effectiveType: "4g" })).toBe(false);
    expect(mayPlayHeroVideo({ reducedMotion: false, saveData: true, effectiveType: "4g" })).toBe(false);
    expect(mayPlayHeroVideo({ reducedMotion: false, effectiveType: "3g" })).toBe(false);
  });
});

describe("heroVideoButton", () => {
  it("shows nothing while the clip is still on its way", () => {
    expect(heroVideoButton({ playing: false, shown: false, offered: false })).toBeNull();
  });

  it("offers Play when the phone refused to start the clip (Low Power Mode)", () => {
    expect(heroVideoButton({ playing: false, shown: false, offered: true })).toBe("play");
  });

  it("follows what the clip is doing once it has started", () => {
    expect(heroVideoButton({ playing: true, shown: true, offered: true })).toBe("pause");
    expect(heroVideoButton({ playing: true, shown: true, offered: false })).toBe("pause");
    expect(heroVideoButton({ playing: false, shown: true, offered: false })).toBe("play");
  });
});

describe("videoProblem", () => {
  const file = { type: "video/mp4", size: 3_000_000 };
  const wide = { width: 1920, height: 1080, seconds: 17 };
  const upright = { width: 1080, height: 1920, seconds: 17 };

  it("accepts a small MP4 that fits its slot", () => {
    expect(videoProblem(file, wide, "home_hero")).toBeNull();
    expect(videoProblem(file, upright, "home_hero_phone")).toBeNull();
    expect(videoProblem(file, wide, "home_hero_phone")).toBeNull();
  });

  it("names what is wrong", () => {
    expect(videoProblem({ ...file, type: "video/quicktime" }, wide, "home_hero")).toBe("type");
    expect(videoProblem({ ...file, size: MAX_VIDEO_BYTES + 1 }, wide, "home_hero")).toBe("size");
    expect(videoProblem(file, { ...wide, seconds: 61 }, "home_hero")).toBe("length");
    expect(videoProblem(file, upright, "home_hero")).toBe("upright");
    expect(videoProblem(file, null, "home_hero")).toBe("unreadable");
  });
});
