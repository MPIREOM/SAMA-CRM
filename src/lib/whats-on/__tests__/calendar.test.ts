import { describe, expect, it } from "vitest";
import { EVENTS, SEASONS, WHATS_ON_TEXT } from "../../../content/whats-on";
import { currentEvents, monthsOf, seasonNow, sortSeasons, weekendIn } from "../calendar";

const keys = (list: { key: string }[]) => list.map((s) => s.key);
const winter = SEASONS.find((s) => s.key === "winter")!;
const roses = SEASONS.find((s) => s.key === "roses")!;

describe("seasons", () => {
  it("knows a season that runs over New Year", () => {
    expect(seasonNow(winter, "2026-12-01")).toEqual({ on: true, start: "2026-12-01" });
    expect(seasonNow(winter, "2027-01-10")).toEqual({ on: true, start: "2026-12-01" });
    expect(seasonNow(winter, "2028-02-29").on).toBe(true);
    expect(seasonNow(winter, "2027-03-01")).toEqual({ on: false, start: "2027-12-01" });
  });

  it("puts what is on first and the rest in the order they come", () => {
    const dec = sortSeasons(SEASONS, "2026-12-29");
    expect(keys(dec.now)).toEqual(["winter"]);
    expect(keys(dec.next)).toEqual(["blossom", "roses", "fruit", "pomegranates", "olives"]);
    const apr = sortSeasons(SEASONS, "2027-04-10");
    expect(keys(apr.now)).toEqual(["blossom", "roses"]);
    expect(keys(apr.next)).toEqual(["fruit", "pomegranates", "olives", "winter"]);
  });

  it("offers a Thursday to Saturday inside the season, only while it can be booked", () => {
    expect(weekendIn(roses, "2026-12-29", 365)).toEqual({ checkin: "2027-04-15", checkout: "2027-04-17" });
    expect(weekendIn(winter, "2027-06-01", 365)).toEqual({ checkin: "2028-01-13", checkout: "2028-01-15" });
    expect(weekendIn(roses, "2026-12-29", 60)).toBeNull();
    for (const s of SEASONS) expect(seasonNow(s, weekendIn(s, "2026-06-01", 700)!.checkin).on).toBe(true);
  });

  it("marks the right months", () => {
    expect(monthsOf(winter)).toEqual([12, 1, 2]);
    expect(monthsOf(roses)).toEqual([3, 4, 5]);
  });
});

describe("events", () => {
  it("drops an event the day after its last day", () => {
    const on = (day: string) => keys(currentEvents(EVENTS, day));
    expect(on("2027-03-24")).toContain("roses");
    expect(on("2027-03-25")).not.toContain("roses");
    expect(on("2028-01-01")).toEqual([]);
  });
});

describe("the words", () => {
  it("fit a search result and only link inside the site", () => {
    for (const locale of ["en", "ar"] as const) {
      expect(WHATS_ON_TEXT[locale].metaTitle.length).toBeLessThanOrEqual(70);
      expect(WHATS_ON_TEXT[locale].metaDescription.length).toBeLessThanOrEqual(165);
      const all = [...WHATS_ON_TEXT[locale].notes, ...SEASONS.map((s) => s.text[locale].body)].join(" ");
      const links = Array.from(all.matchAll(/\]\(([^)]+)\)/g), (m) => m[1]);
      expect(links.filter((l) => !["/the-peak", "/things-to-do", "/when-to-visit", "/getting-here"].includes(l))).toEqual([]);
    }
  });
});
