import { addDays, dayOfWeek } from "@/lib/booking-engine/pricing";

// The dates behind /whats-on: which season is on, which comes next, which
// events are over. Everything is worked out from today's date in Muscat, so
// the page turns over by itself. Pure: no server imports.

/** Month and day, "MM-DD": the season comes back every year. */
export type MonthDay = string;

export interface SeasonDates {
  from: MonthDay;
  /** The last day; before `from` when the season runs over New Year. */
  to: MonthDay;
  /** A good day to arrive; the page offers the Thursday on or after it. */
  best: MonthDay;
}

export interface SeasonNow {
  on: boolean;
  /** First day of the season that is on, or of the next one. */
  start: string;
}

export function seasonNow(s: SeasonDates, today: string): SeasonNow {
  const year = Number(today.slice(0, 4));
  const day = today.slice(5);
  const overNewYear = s.to < s.from;
  if (overNewYear && day <= s.to) return { on: true, start: `${year - 1}-${s.from}` };
  if (day < s.from) return { on: false, start: `${year}-${s.from}` };
  if (overNewYear || day <= s.to) return { on: true, start: `${year}-${s.from}` };
  return { on: false, start: `${year + 1}-${s.from}` };
}

/** Seasons that are on now, then the others in the order they come. */
export function sortSeasons<T extends SeasonDates>(seasons: readonly T[], today: string): { now: T[]; next: T[] } {
  const all = seasons.map((season) => ({ season, ...seasonNow(season, today) })).sort((a, b) => a.start.localeCompare(b.start));
  return { now: all.filter((s) => s.on).map((s) => s.season), next: all.filter((s) => !s.on).map((s) => s.season) };
}

const THURSDAY = 4;

/** Two nights from a Thursday in the season's best weeks, or null when bookings aren't open that far ahead. */
export function weekendIn(s: SeasonDates, today: string, maxAdvanceDays: number): { checkin: string; checkout: string } | null {
  const { start } = seasonNow(s, today);
  const year = Number(start.slice(0, 4)) + (s.best < s.from ? 1 : 0);
  const best = `${year}-${s.best}`;
  const checkin = addDays(best, (THURSDAY - dayOfWeek(best) + 7) % 7);
  if (checkin < today || checkin > addDays(today, maxAdvanceDays)) return null;
  return { checkin, checkout: addDays(checkin, 2) };
}

/** An event stays on the page up to and including its `until` day. */
export function currentEvents<T extends { until: string }>(events: readonly T[], today: string): T[] {
  return events.filter((e) => today <= e.until);
}

/** The months a season touches, 1 to 12. */
export function monthsOf(s: SeasonDates): number[] {
  const from = Number(s.from.slice(0, 2));
  const to = Number(s.to.slice(0, 2));
  const count = ((to - from + 12) % 12) + 1;
  return Array.from({ length: count }, (_, i) => ((from - 1 + i) % 12) + 1);
}
