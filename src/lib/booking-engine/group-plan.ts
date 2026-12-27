// Which rooms a group needs, who sleeps where and what it costs. Pure, so the
// WhatsApp assistant never has to do the arithmetic itself and every rule is
// unit-tested. Prices come in from bk_quote; the group discount is taken the
// way a promo code is: off the room price, before taxes, never off meals.

import { quoteFromNightly, type TaxSettings } from "./pricing";
import type { Party } from "./groups";

/** Owner, 27 Dec 2026: "anything above 5 rooms" gets 10% off. */
export const GROUP_DISCOUNT_MIN_ROOMS = 6;
export const GROUP_DISCOUNT_PCT = 10;

export function groupDiscountPct(rooms: number): number {
  return rooms >= GROUP_DISCOUNT_MIN_ROOMS ? GROUP_DISCOUNT_PCT : 0;
}

/** One room type as it stands for the dates asked. */
export interface RoomStock {
  slug: string;
  maxAdults: number;
  maxChildren: number;
  /** Rooms the website may still sell. */
  free: number;
  /** One room for the whole stay, taxes and meals included, at the normal price. */
  price: number;
  /** The same room with the group discount. */
  groupPrice: number;
}

export interface RoomCount {
  slug: string;
  count: number;
}

export const countRooms = (rooms: RoomCount[]): number => rooms.reduce((s, r) => s + r.count, 0);

/** Everything a room costs for the stay with a percentage off the room price: the mirror of bk_quote with a promo code. */
export function discountedTotal(
  q: { nightly: { date: string; rate: number }[]; taxes: TaxSettings; addons: { quantity: number; unit_price: number; unit: "per_person" | "per_car" | "per_booking" | "per_night"; taxable: boolean }[] },
  pct: number
): number {
  return quoteFromNightly(q.nightly, q.taxes, pct, q.addons).total;
}

/**
 * The cheapest set of free rooms that sleeps the group: every room has an
 * adult, and nobody goes over a room's limits. `minRooms` is for guests who
 * say how many rooms (or families) they are. Null when the free rooms do not
 * hold them. Of two equal prices the one with fewer rooms wins.
 */
export function cheapestRooms(party: Party, stock: RoomStock[], minRooms = 1): RoomCount[] | null {
  const types = stock.filter((s) => s.free > 0 && s.maxAdults > 0).sort((a, b) => a.price - b.price);
  // What the types from i on can still add, to give up early on a branch that cannot hold the group.
  const rest = types.map((_, i) => {
    const left = types.slice(i);
    return {
      adults: left.reduce((s, t) => s + t.free * t.maxAdults, 0),
      children: left.reduce((s, t) => s + t.free * t.maxChildren, 0),
      rooms: left.reduce((s, t) => s + t.free, 0),
      perAdult: Math.min(...left.map((t) => t.price / t.maxAdults)),
    };
  });

  let best: { counts: number[]; cost: number; rooms: number } | null = null;
  const counts: number[] = types.map(() => 0);
  const visit = (i: number, adults: number, children: number, rooms: number, cost: number) => {
    if (adults <= 0 && children <= 0 && rooms >= minRooms) {
      if (!best || cost < best.cost - 1e-6 || (Math.abs(cost - best.cost) <= 1e-6 && rooms < best.rooms)) best = { counts: [...counts], cost, rooms };
      return; // more rooms only cost more
    }
    if (i === types.length) return;
    const r = rest[i];
    if (r.adults < adults || r.children < children || r.rooms < minRooms - rooms) return;
    if (best && cost + Math.max(0, adults) * r.perAdult > best.cost + 1e-6) return;
    const t = types[i];
    // Never more rooms than adults: every room needs one.
    for (let n = Math.min(t.free, party.adults - rooms); n >= 0; n--) {
      counts[i] = n;
      visit(i + 1, adults - n * t.maxAdults, children - n * t.maxChildren, rooms + n, cost + n * t.price);
    }
    counts[i] = 0;
  };
  visit(0, party.adults, party.children, 0, 0);
  const found = best as { counts: number[] } | null;
  return found ? types.map((t, i) => ({ slug: t.slug, count: found.counts[i] })).filter((r) => r.count > 0) : null;
}

/** Who sleeps in which room, shared out evenly; null when these rooms do not hold the group with an adult in each. */
export function seatGuests(party: Party, rooms: RoomCount[], limits: (slug: string) => { maxAdults: number; maxChildren: number }): (Party & { slug: string })[] | null {
  const seats = rooms.flatMap((r) => Array.from({ length: r.count }, () => ({ slug: r.slug, adults: 1, children: 0, ...limits(r.slug) })));
  let adults = party.adults - seats.length;
  let children = party.children;
  if (seats.length === 0 || adults < 0) return null;
  const share = (left: number, key: "adults" | "children", max: "maxAdults" | "maxChildren") => {
    while (left > 0) {
      const open = seats.filter((s) => s[key] < s[max]);
      if (open.length === 0) return left;
      const least = Math.min(...open.map((s) => s[key]));
      for (const s of open) if (left > 0 && s[key] === least) (s[key]++, left--);
    }
    return 0;
  };
  adults = share(adults, "adults", "maxAdults");
  children = share(children, "children", "maxChildren");
  if (adults > 0 || children > 0) return null;
  return seats.map(({ slug, adults, children }) => ({ slug, adults, children }));
}

export interface GroupPrice {
  rooms: number;
  discountPct: number;
  /** What the guest pays, taxes and fees included. */
  total: number;
  /** The same rooms without the group discount. */
  normalTotal: number;
}

/** Every room is priced, and rounded to a whole rial, on its own, as in a booking of several rooms. */
export function priceRooms(rooms: RoomCount[], stock: RoomStock[]): GroupPrice {
  const count = countRooms(rooms);
  const pct = groupDiscountPct(count);
  const sum = (pick: (s: RoomStock) => number) => rooms.reduce((s, r) => s + r.count * pick(stock.find((t) => t.slug === r.slug)!), 0);
  const normalTotal = sum((s) => s.price);
  return { rooms: count, discountPct: pct, normalTotal, total: pct > 0 ? sum((s) => s.groupPrice) : normalTotal };
}

/**
 * The cheapest rooms once the group discount counts: one more room can bring a
 * group over the line and cost less in all.
 */
export function bestRooms(party: Party, stock: RoomStock[], minRooms = 1): RoomCount[] | null {
  const plain = cheapestRooms(party, stock, minRooms);
  if (!plain || countRooms(plain) >= GROUP_DISCOUNT_MIN_ROOMS) return plain;
  const group = cheapestRooms(party, stock, GROUP_DISCOUNT_MIN_ROOMS);
  return group && priceRooms(group, stock).total < priceRooms(plain, stock).total ? group : plain;
}
