// Several rooms in one booking (migration 0021). Every room is a booking row
// of its own; the rows share a group_id and are numbered from 1. Pure helpers,
// safe on the client and in tests.

import { bookingRounding, roundOmr } from "./pricing";

/** Rooms one website booking may hold while Settings says nothing else. */
export const DEFAULT_MAX_ROOMS = 5;
/** The most staff can allow. */
export const MAX_ROOMS_CEILING = 20;

/** 1 = one room per booking: the website then offers no second room. */
export function maxRoomsOf(booking: { max_rooms?: number | null }): number {
  const n = Math.trunc(Number(booking.max_rooms ?? DEFAULT_MAX_ROOMS));
  return Number.isFinite(n) ? Math.min(MAX_ROOMS_CEILING, Math.max(1, n)) : DEFAULT_MAX_ROOMS;
}

export interface GroupRow {
  id: string;
  status: string;
  check_in: string;
  check_out: string;
  group_no?: number | null;
}

/** Cancelled and no-show rooms are out of the group: no message or total counts them. */
export function isLiveRoom(b: { status: string }): boolean {
  return b.status !== "cancelled" && b.status !== "no_show";
}

/** Every room booked together with this one, in order; a booking of one room is its own list. */
export function roomsOf<T extends { group?: T[] }>(booking: T): T[] {
  return booking.group && booking.group.length > 0 ? booking.group : [booking];
}

/** The rooms that still count; when none does (all cancelled), all of them. */
export function countedRooms<T extends { group?: T[]; status: string }>(booking: T): T[] {
  const rooms = roomsOf(booking);
  const live = rooms.filter(isLiveRoom);
  return live.length > 0 ? live : rooms;
}

/** The one reference a guest sees for the whole booking: the first room's, also after that room was cancelled. */
export function groupRef<T extends { ref: string; group?: T[] }>(booking: T): string {
  return roomsOf(booking)[0].ref;
}

export function byRoomNo<T extends { group_no?: number | null }>(rooms: T[]): T[] {
  return [...rooms].sort((a, b) => Number(a.group_no ?? 1) - Number(b.group_no ?? 1));
}

/**
 * The room whose scheduled message goes out for the whole group; the same
 * message of every other room is skipped. Before and during the stay that is
 * the room that arrives first, after it the one that leaves last (staff can
 * move one room's dates); of equal rooms, the one with the lowest number. If
 * that room is cancelled, the next one takes over.
 */
export function groupSpeaker<T extends GroupRow>(rooms: T[], kind: string): T | null {
  const live = byRoomNo(rooms.filter(isLiveRoom));
  if (live.length === 0) return null;
  if (kind !== "post_stay" && kind !== "return_offer") return live.reduce((early, b) => (b.check_in < early.check_in ? b : early), live[0]);
  return live.reduce((last, b) => (b.check_out > last.check_out ? b : last), live[0]);
}

export interface MoneyParts {
  room_subtotal: number;
  discount: number;
  service_charge: number;
  tourism_fee: number;
  municipality_fee: number;
  vat: number;
  rounding?: number;
  total: number;
}

/** The price of a stored booking row. */
export function moneyOf(b: Parameters<typeof bookingRounding>[0]): Required<MoneyParts> {
  return {
    room_subtotal: Number(b.room_subtotal_omr),
    discount: Number(b.discount_omr),
    service_charge: Number(b.service_charge_omr),
    tourism_fee: Number(b.tourism_fee_omr),
    municipality_fee: Number(b.municipality_fee_omr ?? 0),
    vat: Number(b.vat_omr),
    rounding: bookingRounding(b),
    total: Number(b.total_omr),
  };
}

/** The rooms the guest cancelled in the same step as this one, in order. */
export function cancelledTogether<T extends { id: string; status: string; cancelled_at: string | null; group?: T[] }>(booking: T): T[] {
  const same = roomsOf(booking).filter((b) => b.status === "cancelled" && b.cancelled_at === booking.cancelled_at);
  return same.length > 0 ? same : [booking];
}

/** The rooms' prices as one. Every room's total is a whole rial, so the sum is too. */
export function sumMoney(parts: MoneyParts[]): Required<MoneyParts> {
  const add = (key: keyof MoneyParts) => roundOmr(parts.reduce((s, p) => s + Number(p[key] ?? 0), 0));
  return {
    room_subtotal: add("room_subtotal"),
    discount: add("discount"),
    service_charge: add("service_charge"),
    tourism_fee: add("tourism_fee"),
    municipality_fee: add("municipality_fee"),
    vat: add("vat"),
    rounding: add("rounding"),
    total: add("total"),
  };
}

// ---------------------------------------------------------------------------
// The rooms a guest has picked, as they travel in the address
// ---------------------------------------------------------------------------

export interface RoomPick {
  slug: string;
  adults: number;
  children: number;
}

const PICK_RE = /^([a-z0-9-]{1,60})\.(\d{1,2})\.(\d{1,2})$/;
const PARTY_RE = /^(\d{1,2})\.(\d{1,2})$/;

/** "chalet.2.0~deluxe-city-view.2.1" → picks. Anything unreadable gives null, never a half list. */
export function parsePicks(raw: string | null | undefined, limits: { adults: number; children: number }): RoomPick[] | null {
  if (!raw) return [];
  const out: RoomPick[] = [];
  for (const part of raw.split("~")) {
    const m = PICK_RE.exec(part);
    if (!m) return null;
    const pick = { slug: m[1], adults: Number(m[2]), children: Number(m[3]) };
    if (pick.adults < 1 || pick.adults > limits.adults || pick.children > limits.children) return null;
    out.push(pick);
  }
  return out.length <= MAX_ROOMS_CEILING ? out : null;
}

export function encodePicks(picks: RoomPick[]): string {
  return picks.map((p) => `${p.slug}.${p.adults}.${p.children}`).join("~");
}

export interface Party {
  adults: number;
  children: number;
}

/** Guests still waiting for a room of their own: "2.1~2.0". */
export function parseParties(raw: string | null | undefined, limits: Party): Party[] {
  if (!raw) return [];
  const out: Party[] = [];
  for (const part of raw.split("~")) {
    const m = PARTY_RE.exec(part);
    if (!m) return [];
    const p = { adults: Number(m[1]), children: Number(m[2]) };
    if (p.adults < 1 || p.adults > limits.adults || p.children > limits.children) return [];
    out.push(p);
  }
  return out.length < MAX_ROOMS_CEILING ? out : [];
}

export function encodeParties(parties: Party[]): string {
  return parties.map((p) => `${p.adults}.${p.children}`).join("~");
}

/**
 * Share a group that no single room takes over as few rooms as possible, given
 * the largest free room types. Every room has an adult; null when the guests
 * cannot be split (one adult with too many children).
 */
export function splitParty(party: Party, sizes: { maxAdults: number; maxChildren: number }[], maxRooms: number): Party[] | null {
  for (let rooms = 2; rooms <= Math.min(maxRooms, party.adults); rooms++) {
    const share = (total: number, i: number) => Math.floor(total / rooms) + (i < total % rooms ? 1 : 0);
    const parts = Array.from({ length: rooms }, (_, i) => ({ adults: share(party.adults, i), children: share(party.children, i) }));
    if (parts.every((p) => sizes.some((s) => p.adults <= s.maxAdults && p.children <= s.maxChildren))) return parts;
  }
  return null;
}
