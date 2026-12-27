// Booking channels (Booking.com, Expedia, …): the rule each one gets on top of
// the website's price, and the money of a booking that came from one.
//
// The website price stays the only price staff set. A channel adds a percent and
// may show prices with taxes. Nothing here talks to a channel or counts rooms
// for one (owner's choice, 26 Dec 2026).

import { roundOmr, type NightlyRate, type TaxSettings } from "./pricing";

export interface BookingChannel {
  /** Stable key for the UI; bookings store the name. */
  id: string;
  name: string;
  /** Added to the website's price: 15 = 15% higher, -10 = 10% lower. */
  percent: number;
  /** Show this channel's prices with service charge, tourism fee, municipality fee and VAT. */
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
    out.push({
      id,
      name,
      percent: Number.isFinite(percent) ? Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, percent)) : 0,
      with_taxes: c.with_taxes === true,
      active: c.active !== false,
    });
  }
  return out;
}

/** A room price with service charge, tourism fee, municipality fee and VAT on top, as bk_quote adds them. */
export function withTaxes(room: number, taxes: TaxSettings): number {
  const t = taxLines(room, taxes);
  return roundOmr(room + t.service + t.tourism + t.municipality + t.vat);
}

function taxLines(room: number, taxes: TaxSettings): { service: number; tourism: number; municipality: number; vat: number } {
  const service = taxes.service_charge_enabled ? roundOmr((room * taxes.service_charge_pct) / 100) : 0;
  const tourism = taxes.tourism_fee_enabled ? roundOmr((room * taxes.tourism_fee_pct) / 100) : 0;
  const municipality = taxes.municipality_fee_enabled ? roundOmr((room * taxes.municipality_fee_pct) / 100) : 0;
  const base = taxes.vat_on_fees ? room + service + tourism + municipality : room;
  const vat = taxes.vat_enabled ? roundOmr((base * taxes.vat_pct) / 100) : 0;
  return { service, tourism, municipality, vat };
}

/** What to type into the channel for one night. */
export function channelPrice(websiteRate: number, c: Pick<BookingChannel, "percent" | "with_taxes">, taxes: TaxSettings): number {
  const room = roundOmr(websiteRate * (1 + c.percent / 100));
  return c.with_taxes ? withTaxes(room, taxes) : room;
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
// Money of a channel booking
// ---------------------------------------------------------------------------

export interface ChannelMoney {
  nightly: NightlyRate[];
  room_subtotal_omr: number;
  service_charge_omr: number;
  tourism_fee_omr: number;
  municipality_fee_omr: number;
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
    (taxes.service_charge_enabled ? taxes.service_charge_pct / 100 : 0) +
    (taxes.tourism_fee_enabled ? taxes.tourism_fee_pct / 100 : 0) +
    (taxes.municipality_fee_enabled ? taxes.municipality_fee_pct / 100 : 0);
  const vatPct = taxes.vat_enabled ? taxes.vat_pct / 100 : 0;
  const factor = 1 + fees + vatPct * (taxes.vat_on_fees ? 1 + fees : 1);
  const t = taxLines(roundOmr(gross / factor), taxes);
  const room = roundOmr(gross - t.service - t.tourism - t.municipality - t.vat);

  const each = nights.length > 0 ? roundOmr(room / nights.length) : 0;
  let left = room;
  const nightly = nights.map((date, i) => {
    const rate = i === nights.length - 1 ? roundOmr(left) : each;
    left = roundOmr(left - rate);
    return { date, rate };
  });
  return { nightly, room_subtotal_omr: room, service_charge_omr: t.service, tourism_fee_omr: t.tourism, municipality_fee_omr: t.municipality, vat_omr: t.vat, total_omr: gross };
}
