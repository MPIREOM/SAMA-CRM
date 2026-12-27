import { describe, expect, it } from "vitest";
import {
  cancelledTogether,
  countedRooms,
  encodeParties,
  encodePicks,
  groupRef,
  groupSpeaker,
  maxRoomsOf,
  parseParties,
  parsePicks,
  splitParty,
  sumMoney,
} from "../groups";

const LIMITS = { adults: 4, children: 3 };
const room = (id: string, no: number, over: Partial<{ status: string; check_in: string; check_out: string; cancelled_at: string | null }> = {}) => ({
  id,
  ref: `REF-${no}`,
  group_no: no,
  status: "confirmed",
  check_in: "2027-01-10",
  check_out: "2027-01-12",
  cancelled_at: null as string | null,
  ...over,
});

describe("rooms per booking", () => {
  it("is five unless Settings says otherwise, and never below one or above twenty", () => {
    expect([{}, { max_rooms: 3 }, { max_rooms: 1 }, { max_rooms: 0 }, { max_rooms: 99 }, { max_rooms: Number.NaN }].map(maxRoomsOf)).toEqual([
      5, 3, 1, 1, 20, 5,
    ]);
  });
});

describe("who speaks for the group", () => {
  it("the first room before the stay; the next one once it is cancelled", () => {
    expect(groupSpeaker([room("b", 2), room("a", 1)], "confirmation")?.id).toBe("a");
    expect(groupSpeaker([room("a", 1, { status: "cancelled" }), room("b", 2)], "pre_arrival")?.id).toBe("b");
    expect(groupSpeaker([room("a", 1, { status: "cancelled" }), room("b", 2, { status: "no_show" })], "pre_arrival")).toBeNull();
  });
  it("the earliest arrival before the stay and the last to leave after it", () => {
    const rooms = [room("a", 1, { check_in: "2027-01-11" }), room("b", 2), room("c", 3, { check_out: "2027-01-14" })];
    expect(groupSpeaker(rooms, "check_in_day")?.id).toBe("b");
    expect(groupSpeaker(rooms, "post_stay")?.id).toBe("c");
    expect(groupSpeaker(rooms, "return_offer")?.id).toBe("c");
  });
});

describe("one booking of several rooms", () => {
  const rooms = [
    room("a", 1, { status: "cancelled", cancelled_at: "t1" }),
    room("b", 2),
    room("c", 3, { status: "cancelled", cancelled_at: "t2" }),
    room("d", 4, { status: "cancelled", cancelled_at: "t2" }),
  ];
  it("keeps the first room's reference and counts the rooms still booked", () => {
    const b = { ...rooms[1], group: rooms };
    expect(groupRef(b)).toBe("REF-1");
    expect(countedRooms(b).map((r) => r.id)).toEqual(["b"]);
    expect(countedRooms({ ...rooms[0], group: [rooms[0]] }).map((r) => r.id)).toEqual(["a"]);
    expect(groupRef(rooms[1])).toBe("REF-2");
  });
  it("finds the rooms cancelled in the same step", () => {
    expect(cancelledTogether({ ...rooms[3], group: rooms }).map((r) => r.id)).toEqual(["c", "d"]);
    expect(cancelledTogether({ ...rooms[0], group: rooms }).map((r) => r.id)).toEqual(["a"]);
    expect(cancelledTogether(rooms[0]).map((r) => r.id)).toEqual(["a"]);
  });
  it("adds the prices, rounding included", () => {
    const one = { room_subtotal: 90.1, discount: 9.01, service_charge: 6.487, tourism_fee: 3.244, municipality_fee: 0, vat: 4.541, rounding: -0.362, total: 95 };
    expect(sumMoney([one, one, one])).toEqual({
      room_subtotal: 270.3,
      discount: 27.03,
      service_charge: 19.461,
      tourism_fee: 9.732,
      municipality_fee: 0,
      vat: 13.623,
      rounding: -1.086,
      total: 285,
    });
  });
});

describe("rooms in the address", () => {
  it("reads back what it wrote", () => {
    const picks = [
      { slug: "chalet", adults: 2, children: 0 },
      { slug: "deluxe-city-view", adults: 1, children: 2 },
    ];
    expect(encodePicks(picks)).toBe("chalet.2.0~deluxe-city-view.1.2");
    expect(parsePicks(encodePicks(picks), LIMITS)).toEqual(picks);
    expect(parseParties(encodeParties([{ adults: 2, children: 1 }]), LIMITS)).toEqual([{ adults: 2, children: 1 }]);
  });
  it("gives nothing rather than half a list", () => {
    expect(parsePicks("", LIMITS)).toEqual([]);
    for (const bad of ["chalet", "chalet.0.0", "chalet.5.0", "chalet.2.4", "chalet.2.0~", "CHALET.2.0", Array(21).fill("chalet.2.0").join("~")])
      expect(parsePicks(bad, LIMITS), bad).toBeNull();
    expect(parseParties("2.1~x", LIMITS)).toEqual([]);
  });
});

describe("splitParty", () => {
  const deluxe = { maxAdults: 2, maxChildren: 1 };
  it("uses as few rooms as it can, an adult in each", () => {
    expect(splitParty({ adults: 4, children: 0 }, [deluxe], 5)).toEqual([
      { adults: 2, children: 0 },
      { adults: 2, children: 0 },
    ]);
    expect(splitParty({ adults: 3, children: 3 }, [deluxe], 5)).toEqual([
      { adults: 1, children: 1 },
      { adults: 1, children: 1 },
      { adults: 1, children: 1 },
    ]);
  });
  it("says so when it cannot be done", () => {
    expect(splitParty({ adults: 1, children: 3 }, [deluxe], 5)).toBeNull();
    expect(splitParty({ adults: 4, children: 0 }, [deluxe], 1)).toBeNull();
    expect(splitParty({ adults: 4, children: 0 }, [], 5)).toBeNull();
  });
});
