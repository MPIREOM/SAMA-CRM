import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHANNELS,
  channelPrice,
  cleanChannels,
  freeRoomsOnNight,
  shortOmr,
  splitChannelTotal,
  withTaxes,
} from "../channels";
import { DEFAULT_TAXES, roundOmr } from "../pricing";

const rule = { percent: 15, with_taxes: false, active: true };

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

describe("cleanChannels", () => {
  it("falls back to the defaults when nothing is stored", () => {
    expect(cleanChannels(undefined)).toBe(DEFAULT_CHANNELS);
    expect(cleanChannels({})).toBe(DEFAULT_CHANNELS);
  });
  it("keeps an emptied list empty and drops broken rows", () => {
    expect(cleanChannels({ list: [] })).toEqual([]);
    expect(cleanChannels({ list: [{ id: "a", name: " Agoda ", percent: "12" }, { id: "a", name: "Twice" }, { name: "No id" }, null] })).toEqual([
      { id: "a", name: "Agoda", percent: 12, with_taxes: false, active: true },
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

describe("channel money with the municipality fee", () => {
  const ON = { ...DEFAULT_TAXES, municipality_fee_enabled: true };

  it("splits a total so that the parts add up to exactly what the channel charged", () => {
    for (const total of [49.14, 100, 163.7, 0]) {
      const m = splitChannelTotal(total, ["2027-01-10", "2027-01-11"], ON);
      expect(roundOmr(m.room_subtotal_omr + m.service_charge_omr + m.tourism_fee_omr + m.municipality_fee_omr + m.vat_omr)).toBe(total);
    }
    expect(splitChannelTotal(49.14, ["2027-01-10"], ON)).toMatchObject({ room_subtotal_omr: 40, municipality_fee_omr: 2, vat_omr: 2.34 });
  });
});
