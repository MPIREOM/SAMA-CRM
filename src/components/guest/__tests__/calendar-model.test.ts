import { describe, expect, it } from "vitest";
import { monthCells, nightPrice, roomsFor, shiftMonth, stayPrice, type CalendarRoom } from "../calendar-model";

const city: CalendarRoom = { slug: "city", maxAdults: 2, maxChildren: 1, rates: { "2027-01-07": 48, "2027-01-08": null, "2027-01-09": 40 } };
const suite: CalendarRoom = { slug: "suite", maxAdults: 4, maxChildren: 2, rates: { "2027-01-07": 108, "2027-01-08": 108, "2027-01-09": null } };
const rooms = [city, suite];

describe("roomsFor", () => {
  it("keeps the room asked for, or the types that take the group", () => {
    expect(roomsFor(rooms, { adults: 2, children: 0 }, "suite")).toEqual([suite]);
    expect(roomsFor(rooms, { adults: 2, children: 0 })).toEqual(rooms);
    expect(roomsFor(rooms, { adults: 3, children: 0 })).toEqual([suite]);
  });
  it("still shows the nights to a group no single room takes", () => {
    expect(roomsFor(rooms, { adults: 4, children: 3 })).toEqual(rooms);
  });
});

describe("prices", () => {
  it("shows the cheapest free room of a night, full, or nothing yet", () => {
    expect(nightPrice(rooms, "2027-01-07")).toBe(48);
    expect(nightPrice(rooms, "2027-01-08")).toBe(108);
    expect(nightPrice([city], "2027-01-08")).toBeNull();
    expect(nightPrice(rooms, "2027-01-10")).toBeUndefined();
  });
  it("prices a stay only in a room that is free all the way", () => {
    expect(stayPrice(rooms, "2027-01-07", "2027-01-08")).toBe(48);
    expect(stayPrice(rooms, "2027-01-07", "2027-01-09")).toBe(216);
    // Each night has a free room, but no room has all three.
    expect(stayPrice(rooms, "2027-01-07", "2027-01-10")).toBeNull();
    expect(stayPrice(rooms, "2027-01-09", "2027-01-11")).toBeUndefined();
  });
});

describe("months", () => {
  it("moves across the year and starts weeks on Sunday", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    const january = monthCells("2027-01"); // the 1st is a Friday
    expect(january.slice(0, 6)).toEqual([null, null, null, null, null, "2027-01-01"]);
    expect(january).toHaveLength(36);
  });
});
