import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHANNELS,
  channelPrice,
  channelRooms,
  channelTasks,
  cleanChannels,
  freeRoomsOnNight,
  nightRuns,
  runNights,
  shortOmr,
  splitChannelTotal,
  withTaxes,
  type ChannelNight,
} from "../channels";
import { DEFAULT_TAXES, addDays, dayOfWeek, roundOmr } from "../pricing";

const rule = { percent: 15, with_taxes: false, hold_back: { t: 2 }, active: true };

describe("channelPrice", () => {
  it("adds the channel's percent to the website price", () => {
    expect(channelPrice(50, rule, DEFAULT_TAXES)).toBe(57.5);
    expect(channelPrice(50, { ...rule, percent: 0 }, DEFAULT_TAXES)).toBe(50);
    expect(channelPrice(50, { ...rule, percent: -10 }, DEFAULT_TAXES)).toBe(45);
    expect(shortOmr(57.5)).toBe("57.5");
    expect(shortOmr(50)).toBe("50");
  });
  it("can show the price with taxes", () => {
    expect(withTaxes(50, DEFAULT_TAXES)).toBe(58.8);
    expect(channelPrice(50, { ...rule, with_taxes: true }, DEFAULT_TAXES)).toBe(67.62);
  });
});

describe("channelRooms", () => {
  it("keeps rooms back per type and closes an inactive channel", () => {
    expect(channelRooms(8, rule, "t")).toBe(6);
    expect(channelRooms(1, rule, "t")).toBe(0);
    expect(channelRooms(8, rule, "other")).toBe(8);
    expect(channelRooms(8, { ...rule, active: false }, "other")).toBe(0);
  });
});

const year = Array.from({ length: 365 }, (_, i) => addDays("2027-01-01", i));

describe("nightRuns", () => {
  it("reads a weekend price as one line", () => {
    const weekend = year.filter((d) => [4, 5].includes(dayOfWeek(d)));
    expect(nightRuns(weekend)).toEqual([{ start: "2027-01-01", end: "2027-12-31", weekdays: [4, 5], nights: weekend.length }]);
    expect(nightRuns(year.filter((d) => ![4, 5].includes(dayOfWeek(d))))).toHaveLength(1);
  });
  it("keeps plain ranges plain", () => {
    expect(nightRuns(year)).toEqual([{ start: "2027-01-01", end: "2027-12-31", weekdays: null, nights: 365 }]);
    expect(nightRuns(["2027-01-05", "2027-01-06", "2027-01-20"])).toEqual([
      { start: "2027-01-05", end: "2027-01-06", weekdays: null, nights: 2 },
      { start: "2027-01-20", end: "2027-01-20", weekdays: null, nights: 1 },
    ]);
    expect(nightRuns([])).toEqual([]);
  });
  it("never loses, adds or repeats a night", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      const p = rnd();
      const set = year.slice(0, 90).filter(() => rnd() < p);
      const back = nightRuns(set).flatMap(runNights);
      expect(back.slice().sort()).toEqual(set);
      expect(nightRuns(set).reduce((n, r) => n + r.nights, 0)).toBe(set.length);
    }
  });
});

describe("channelTasks", () => {
  const night = (date: string, over: Partial<ChannelNight> = {}): ChannelNight => ({ type_id: "t", date, free: 5, price: 50, rooms: 3, typed_price: 50, typed_rooms: 3, ...over });
  it("asks for nothing when the channel matches", () => {
    expect(channelTasks([night("2027-01-01")], true)).toEqual([]);
  });
  it("puts rooms that could be sold twice first, then rooms, then prices", () => {
    const tasks = channelTasks(
      [night("2027-01-01", { price: 60 }), night("2027-01-02", { free: 4, rooms: 2 }), night("2027-01-03", { free: 2, rooms: 0 }), night("2027-01-04", { free: 9, rooms: 7 })],
      true
    );
    expect(tasks.map((t) => [t.kind, t.start, t.from, t.to, t.urgent])).toEqual([
      ["rooms", "2027-01-03", 3, 0, true],
      ["rooms", "2027-01-02", 3, 2, false],
      ["rooms", "2027-01-04", 3, 7, false],
      ["price", "2027-01-01", 50, 60, false],
    ]);
  });
  it("lets the price of a full night wait", () => {
    expect(channelTasks([night("2027-01-01", { price: 60, free: 0, rooms: 0, typed_rooms: 0 })], true)).toEqual([]);
  });
  it("starts with everything, and closes what is open when switched off", () => {
    expect(channelTasks([night("2027-01-01", { typed_price: null, typed_rooms: null })], true)).toHaveLength(2);
    expect(channelTasks([night("2027-01-01", { typed_price: null, typed_rooms: null, rooms: 0 })], false)).toEqual([]);
    expect(channelTasks([night("2027-01-01", { rooms: 0 })], false)).toMatchObject([{ kind: "rooms", from: 3, to: 0 }]);
  });
});

describe("cleanChannels", () => {
  it("falls back to the defaults when nothing is stored", () => {
    expect(cleanChannels(undefined)).toBe(DEFAULT_CHANNELS);
    expect(cleanChannels({})).toBe(DEFAULT_CHANNELS);
  });
  it("keeps an emptied list empty and drops broken rows", () => {
    expect(cleanChannels({ list: [] })).toEqual([]);
    expect(cleanChannels({ list: [{ id: "a", name: " Agoda ", percent: "12", hold_back: { t: 2, u: 0, v: "x" } }, { id: "a", name: "Twice" }, { name: "No id" }, null] })).toEqual([
      { id: "a", name: "Agoda", percent: 12, hold_back: { t: 2 }, with_taxes: false, active: true },
    ]);
  });
});

describe("freeRoomsOnNight", () => {
  const input = {
    rooms: ["1", "2", "3"].map((id) => ({ id, room_type_id: "t" })).concat({ id: "9", room_type_id: "other" }),
    blocks: [
      { room_id: "1", room_type_id: null, start_date: "2027-01-01", end_date: "2027-01-03" },
      { room_id: "1", room_type_id: null, start_date: "2027-01-02", end_date: "2027-01-04" },
      { room_id: null, room_type_id: "t", start_date: "2027-01-10", end_date: "2027-01-11" },
    ],
    bookings: [{ room_type_id: "t", check_in: "2027-01-02", check_out: "2027-01-03" }],
  };
  it("takes off blocked rooms once and booked rooms, and frees the check-out night", () => {
    expect(freeRoomsOnNight(input, "t", "2027-01-01")).toBe(2);
    expect(freeRoomsOnNight(input, "t", "2027-01-02")).toBe(1);
    expect(freeRoomsOnNight(input, "t", "2027-01-03")).toBe(2);
    expect(freeRoomsOnNight(input, "t", "2027-01-04")).toBe(3);
    expect(freeRoomsOnNight(input, "t", "2027-01-10")).toBe(0);
  });
});

describe("splitChannelTotal", () => {
  it("adds up to exactly what the channel charged", () => {
    for (const total of [58.8, 100, 57.5, 123.457, 0, 999.999]) {
      for (const nights of [1, 2, 3, 7]) {
        const dates = Array.from({ length: nights }, (_, i) => `2027-01-0${i + 1}`);
        const m = splitChannelTotal(total, dates, DEFAULT_TAXES);
        expect(roundOmr(m.room_subtotal_omr + m.service_charge_omr + m.tourism_fee_omr + m.vat_omr)).toBe(total);
        expect(roundOmr(m.nightly.reduce((s, n) => s + n.rate, 0))).toBe(m.room_subtotal_omr);
        expect(m.nightly).toHaveLength(nights);
      }
    }
  });
  it("gives back the website's own room price", () => {
    expect(splitChannelTotal(58.8, ["2027-01-01"], DEFAULT_TAXES)).toMatchObject({ room_subtotal_omr: 50, service_charge_omr: 4, tourism_fee_omr: 2, vat_omr: 2.8 });
  });
});
