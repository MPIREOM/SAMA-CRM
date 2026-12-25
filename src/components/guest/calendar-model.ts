import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";

// The arithmetic behind the stay calendar: which nights are free, what the
// cheapest of them costs and how far a stay can run. Pure, so it is tested on
// its own; the dialog only draws it.

/** One room type and its nights: the rate before taxes, or null when none is left. A night not loaded yet is absent. */
export interface CalendarRoom {
  slug: string;
  maxAdults: number;
  maxChildren: number;
  rates: Record<string, number | null>;
}

export interface CalendarGuests {
  adults: number;
  children: number;
}

/**
 * The room types this calendar speaks for: the one the guest is looking at, or
 * every type that takes the whole group. A group too large for any single room
 * still sees which nights are free; the results page tells it to take two.
 */
export function roomsFor(rooms: CalendarRoom[], guests: CalendarGuests, slug?: string): CalendarRoom[] {
  if (slug) return rooms.filter((r) => r.slug === slug);
  const fitting = rooms.filter((r) => r.maxAdults >= guests.adults && r.maxChildren >= guests.children);
  return fitting.length > 0 ? fitting : rooms;
}

/** Cheapest free room of a night; null = full; undefined = not known yet. */
export function nightPrice(rooms: CalendarRoom[], date: string): number | null | undefined {
  let known = false;
  let best: number | null = null;
  for (const room of rooms) {
    const rate = room.rates[date];
    if (rate === undefined) continue;
    known = true;
    if (rate !== null && (best === null || rate < best)) best = rate;
  }
  return known ? best : undefined;
}

/** Cheapest room that is free for every night of the stay; null = none is; undefined = a night is not known yet. */
export function stayPrice(rooms: CalendarRoom[], checkIn: string, checkOut: string): number | null | undefined {
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1 || rooms.length === 0) return undefined;
  let unknown = false;
  let best: number | null = null;
  for (const room of rooms) {
    let sum = 0;
    let state: "free" | "full" | "unknown" = "free";
    for (let i = 0; i < nights; i++) {
      const rate = room.rates[addDays(checkIn, i)];
      if (rate === null) {
        state = "full";
        break;
      }
      if (rate === undefined) state = "unknown";
      else sum += rate;
    }
    if (state === "unknown") unknown = true;
    else if (state === "free" && (best === null || sum < best)) best = sum;
  }
  return unknown && best === null ? undefined : best;
}

/** `YYYY-MM` arithmetic. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

/** The days of a month with the empty cells before the 1st; weeks start on Sunday, as they do in Oman. */
export function monthCells(month: string): (string | null)[] {
  const first = `${month}-01`;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const length = nightsBetween(first, `${shiftMonth(month, 1)}-01`);
  return [...Array<null>(lead).fill(null), ...Array.from({ length }, (_, i) => addDays(first, i))];
}
