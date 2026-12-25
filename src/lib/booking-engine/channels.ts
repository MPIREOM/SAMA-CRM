// Booking channels (Booking.com, Expedia, …): the rule each one gets on top of
// the website's price, and the money of a booking that came from one.
//
// The website price stays the only price staff set. A channel adds a percent,
// may be offered fewer rooms than are free, and may show prices with taxes.
// Nothing here talks to a channel: the desk changes it by hand (owner's choice,
// 25 Dec 2026). What was last typed there is remembered per night
// (bk_channel_nights), and channelTasks() lists what is out of date since.

import { addDays, dayOfWeek, roundOmr, type NightlyRate, type TaxSettings } from "./pricing";

export interface BookingChannel {
  /** Stable key for the UI; bookings store the name. */
  id: string;
  name: string;
  /** Added to the website's price: 15 = 15% higher, -10 = 10% lower. */
  percent: number;
  /** Rooms kept back from this channel every night, by room type id. */
  hold_back: Record<string, number>;
  /** Show this channel's prices with service charge, tourism fee and VAT. */
  with_taxes: boolean;
  active: boolean;
}

export const MAX_CHANNELS = 12;
export const MIN_PERCENT = -90;
export const MAX_PERCENT = 300;

const channel = (id: string, name: string, active: boolean): BookingChannel => ({
  id,
  name,
  percent: 0,
  hold_back: {},
  with_taxes: false,
  active,
});

/** Shown until staff save their own list. Only Booking.com is on: the others wait until staff want them. */
export const DEFAULT_CHANNELS: BookingChannel[] = [
  channel("booking-com", "Booking.com", true),
  channel("expedia", "Expedia", false),
  channel("almosafer", "Almosafer", false),
];

/** Read a stored list defensively; anything unusable falls back to the defaults. */
export function cleanChannels(value: unknown): BookingChannel[] {
  const list = value && typeof value === "object" && !Array.isArray(value) ? (value as { list?: unknown }).list : value;
  if (!Array.isArray(list)) return DEFAULT_CHANNELS;
  const seen = new Set<string>();
  const out: BookingChannel[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    const id = typeof c.id === "string" ? c.id : "";
    const name = typeof c.name === "string" ? c.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const percent = Number(c.percent);
    const hold: Record<string, number> = {};
    if (c.hold_back && typeof c.hold_back === "object" && !Array.isArray(c.hold_back)) {
      for (const [type, n] of Object.entries(c.hold_back)) if (Number.isInteger(n) && (n as number) > 0) hold[type] = n as number;
    }
    out.push({
      id,
      name,
      percent: Number.isFinite(percent) ? Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, percent)) : 0,
      hold_back: hold,
      with_taxes: c.with_taxes === true,
      active: c.active !== false,
    });
  }
  return out;
}

/** A room price with service charge, tourism fee and VAT on top, as bk_quote adds them. */
export function withTaxes(room: number, taxes: TaxSettings): number {
  const t = taxLines(room, taxes);
  return roundOmr(room + t.service + t.tourism + t.vat);
}

function taxLines(room: number, taxes: TaxSettings): { service: number; tourism: number; vat: number } {
  const service = taxes.service_charge_enabled ? roundOmr((room * taxes.service_charge_pct) / 100) : 0;
  const tourism = taxes.tourism_fee_enabled ? roundOmr((room * taxes.tourism_fee_pct) / 100) : 0;
  const base = taxes.vat_on_fees ? room + service + tourism : room;
  const vat = taxes.vat_enabled ? roundOmr((base * taxes.vat_pct) / 100) : 0;
  return { service, tourism, vat };
}

/** What to type into the channel for one night. */
export function channelPrice(websiteRate: number, c: Pick<BookingChannel, "percent" | "with_taxes">, taxes: TaxSettings): number {
  const room = roundOmr(websiteRate * (1 + c.percent / 100));
  return c.with_taxes ? withTaxes(room, taxes) : room;
}

/** How many rooms to offer on the channel for one night. */
export function channelRooms(free: number, c: Pick<BookingChannel, "hold_back" | "active">, typeId: string): number {
  return c.active ? Math.max(0, free - (c.hold_back[typeId] ?? 0)) : 0;
}

/** Short price for a calendar cell: "50", "57.5", "67.62". Never rounds up to a different rial. */
export function shortOmr(value: number): string {
  return String(roundOmr(value));
}

// ---------------------------------------------------------------------------
// Free rooms per night: mirror of bk_available_count for a single night
// ---------------------------------------------------------------------------

export interface FreeRoomsInput {
  /** Active rooms only. */
  rooms: { id: string; room_type_id: string }[];
  blocks: { room_id: string | null; room_type_id: string | null; start_date: string; end_date: string }[];
  /** Cancelled and no-show bookings left out. */
  bookings: { room_type_id: string; check_in: string; check_out: string }[];
}

/** Free rooms of one type on one night, or 0 when the type is stop-sold. */
export function freeRoomsOnNight(input: FreeRoomsInput, typeId: string, night: string): number {
  const on = (b: { start_date: string; end_date: string }) => b.start_date <= night && b.end_date > night;
  if (input.blocks.some((b) => b.room_id === null && b.room_type_id === typeId && on(b))) return 0;
  const rooms = new Set(input.rooms.filter((r) => r.room_type_id === typeId).map((r) => r.id));
  const blocked = new Set(input.blocks.filter((b) => b.room_id !== null && rooms.has(b.room_id) && on(b)).map((b) => b.room_id));
  const booked = input.bookings.filter((b) => b.room_type_id === typeId && b.check_in <= night && b.check_out > night).length;
  return Math.max(0, rooms.size - blocked.size - booked);
}

// ---------------------------------------------------------------------------
// What the desk still has to change on a channel
// ---------------------------------------------------------------------------

/** How far ahead the list looks. */
export const CHANNEL_HORIZON_NIGHTS = 365;

/** One night as it should be on the channel, and as it was last typed there (null = never). */
export interface ChannelNight {
  type_id: string;
  date: string;
  /** Rooms free in the hotel, before anything is held back. */
  free: number;
  price: number;
  rooms: number;
  typed_price: number | null;
  typed_rooms: number | null;
}

/** One thing to change on the channel: the same new figure for a run of nights. */
export interface ChannelTask {
  kind: "price" | "rooms";
  type_id: string;
  from: number | null;
  to: number;
  start: string;
  /** Last night, inclusive. */
  end: string;
  /** Weekdays covered (0 = Sunday); null = every night from start to end. */
  weekdays: number[] | null;
  nights: number;
  /** The channel can sell more rooms than the hotel has free. */
  urgent: boolean;
}

export interface NightRun {
  start: string;
  end: string;
  weekdays: number[] | null;
  nights: number;
}

/**
 * Turn single nights into the runs a channel's calendar can take in one go: a
 * date range, or a date range on certain weekdays ("Jan 1 to Mar 31, Thu, Fri").
 */
export function nightRuns(dates: string[]): NightRun[] {
  const left = new Set(dates);
  const runs: NightRun[] = [];
  for (const start of Array.from(left).sort()) {
    if (!left.has(start)) continue;
    const days = new Set<number>();
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      if (left.has(d)) days.add(dayOfWeek(d));
    }
    let end = start;
    let nights = 0;
    let gaps = false;
    let skipped = false;
    for (let d = start; ; d = addDays(d, 1)) {
      if (!days.has(dayOfWeek(d))) {
        skipped = true;
        continue;
      }
      if (!left.has(d)) break;
      if (skipped) gaps = true;
      left.delete(d);
      end = d;
      nights++;
    }
    runs.push({ start, end, weekdays: gaps ? Array.from(days).sort((a, b) => a - b) : null, nights });
  }
  return runs;
}

/** The nights of a run, for saving a ticked task. */
export function runNights(run: Pick<NightRun, "start" | "end" | "weekdays">): string[] {
  const out: string[] = [];
  for (let d = run.start; d <= run.end; d = addDays(d, 1)) if (!run.weekdays || run.weekdays.includes(dayOfWeek(d))) out.push(d);
  return out;
}

/**
 * Everything that is out of date on the channel, most pressing first: rooms
 * that could be sold twice, then other room counts, then prices.
 * A channel that is off only asks for what is still open on it to be closed.
 */
export function channelTasks(nights: ChannelNight[], active: boolean): ChannelTask[] {
  const groups = new Map<string, { head: Omit<ChannelTask, keyof NightRun>; dates: string[] }>();
  const add = (n: ChannelNight, head: Omit<ChannelTask, keyof NightRun | "type_id">) => {
    const key = [head.kind, n.type_id, head.from, head.to, head.urgent].join("|");
    const g = groups.get(key) ?? { head: { ...head, type_id: n.type_id }, dates: [] };
    g.dates.push(n.date);
    groups.set(key, g);
  };
  for (const n of nights) {
    if (!active) {
      if (n.typed_rooms) add(n, { kind: "rooms", from: n.typed_rooms, to: 0, urgent: false });
      continue;
    }
    if (n.typed_rooms !== n.rooms) add(n, { kind: "rooms", from: n.typed_rooms, to: n.rooms, urgent: n.typed_rooms !== null && n.typed_rooms > n.free });
    // A closed night's price can wait until rooms open again.
    if (n.typed_price !== n.price && n.rooms > 0) add(n, { kind: "price", from: n.typed_price, to: n.price, urgent: false });
  }
  const tasks = Array.from(groups.values()).flatMap(({ head, dates }) => nightRuns(dates).map((run) => ({ ...head, ...run })));
  const rank = (t: ChannelTask) => (t.urgent ? 0 : t.kind === "rooms" ? (t.from !== null && t.to < t.from ? 1 : 2) : 3);
  return tasks.sort((a, b) => rank(a) - rank(b) || a.start.localeCompare(b.start) || a.type_id.localeCompare(b.type_id));
}

// ---------------------------------------------------------------------------
// Money of a channel booking
// ---------------------------------------------------------------------------

export interface ChannelMoney {
  nightly: NightlyRate[];
  room_subtotal_omr: number;
  service_charge_omr: number;
  tourism_fee_omr: number;
  vat_omr: number;
  total_omr: number;
}

/**
 * Split the total a channel reports (taxes included) into the room, the fees
 * and VAT, so reports and the booking page read like any other booking. The
 * parts always add up to exactly the total received.
 */
export function splitChannelTotal(total: number, nights: string[], taxes: TaxSettings): ChannelMoney {
  const gross = roundOmr(total);
  const fees =
    (taxes.service_charge_enabled ? taxes.service_charge_pct / 100 : 0) + (taxes.tourism_fee_enabled ? taxes.tourism_fee_pct / 100 : 0);
  const vatPct = taxes.vat_enabled ? taxes.vat_pct / 100 : 0;
  const factor = 1 + fees + vatPct * (taxes.vat_on_fees ? 1 + fees : 1);
  const t = taxLines(roundOmr(gross / factor), taxes);
  const room = roundOmr(gross - t.service - t.tourism - t.vat);

  const each = nights.length > 0 ? roundOmr(room / nights.length) : 0;
  let left = room;
  const nightly = nights.map((date, i) => {
    const rate = i === nights.length - 1 ? roundOmr(left) : each;
    left = roundOmr(left - rate);
    return { date, rate };
  });
  return { nightly, room_subtotal_omr: room, service_charge_omr: t.service, tourism_fee_omr: t.tourism, vat_omr: t.vat, total_omr: gross };
}
